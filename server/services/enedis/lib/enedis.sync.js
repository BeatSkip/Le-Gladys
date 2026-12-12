const Promise = require('bluebird');
const dayjs = require('dayjs');
const utc = require('dayjs/plugin/utc');
const timezone = require('dayjs/plugin/timezone');
const customParseFormat = require('dayjs/plugin/customParseFormat');

const logger = require('../../../utils/logger');
const { getDeviceFeature, getDeviceParam } = require('../../../utils/device');
const { getUsagePointIdFromExternalId } = require('../utils/parser');
const { DEVICE_FEATURE_CATEGORIES, DEVICE_FEATURE_TYPES } = require('../../../utils/constants');
const { queueWrapper } = require('../utils/queueWrapper');
const { ENEDIS_TIMEZONE } = require('./consoApiClient');

dayjs.extend(utc);
dayjs.extend(timezone);
dayjs.extend(customParseFormat);

const LAST_DATE_SYNCED = 'LAST_DATE_SYNCED';
const LAST_DATE_SYNCED_CONSUMPTION_LOAD_CURVE = 'LAST_DATE_SYNCED_CONSUMPTION_LOAD_CURVE';

const BATCH_TYPES = {
  CONSUMPTION_LOAD_CURVE: 'ConsumptionLoadCurve',
  DAILY_CONSUMPTION: 'DailyConsumption',
};

// Enedis "mesure synchrone" limits: the history goes back 3 years for the
// daily consumption and 2 years for the load curve, and one request covers at
// most a year of days or a week of load curve
const MAX_HISTORY_DAYS = {
  [BATCH_TYPES.DAILY_CONSUMPTION]: 3 * 365,
  [BATCH_TYPES.CONSUMPTION_LOAD_CURVE]: 2 * 365 - 7,
};
const WINDOW_DAYS = {
  [BATCH_TYPES.DAILY_CONSUMPTION]: 365,
  [BATCH_TYPES.CONSUMPTION_LOAD_CURVE]: 7,
};

const getEarliestDate = (dates) =>
  dates.reduce((earliest, date) => (earliest && earliest < date ? earliest : date), null);

/**
 * @description The day windows [start, end[ to request from a date to today
 * (Enedis publishes the data of a day the next morning: today is excluded).
 * @param {string} batchType - Batch type.
 * @param {string} [after] - Sync from this day (YYYY-MM-DD), else the whole history.
 * @returns {Array<object>} The windows [{ start, end }] as YYYY-MM-DD, end exclusive.
 * @example
 * getSyncWindows(BATCH_TYPES.DAILY_CONSUMPTION, '2026-01-01');
 */
function getSyncWindows(batchType, after) {
  const today = dayjs().format('YYYY-MM-DD');
  const oldest = dayjs()
    .subtract(MAX_HISTORY_DAYS[batchType], 'day')
    .format('YYYY-MM-DD');
  let start = after && after > oldest ? after : oldest;
  const windows = [];
  while (start < today) {
    const windowEnd = dayjs(start, 'YYYY-MM-DD')
      .add(WINDOW_DAYS[batchType], 'day')
      .format('YYYY-MM-DD');
    const end = windowEnd < today ? windowEnd : today;
    windows.push({ start, end });
    start = end;
  }
  return windows;
}

/**
 * @description Get the enedis data of a feature window by window, and save it.
 * @param {object} enedisHandler - The Enedis handler (gladys, consoApi, delays).
 * @param {string} batchType - Batch type ConsumptionLoadCurve or DailyConsumption.
 * @param {object} deviceFeature - Enedis device feature to update.
 * @param {string} after - Get data from this day.
 * @param {Function} onProgress - Callback function to report progress.
 * @returns {Promise<object>} - Resolve with synced date range.
 * @example await syncFeature(handler, BATCH_TYPES.DAILY_CONSUMPTION, feature, '2026-01-01');
 */
async function syncFeature(enedisHandler, batchType, deviceFeature, after, onProgress = null) {
  const { gladys, consoApi, syncDelayBetweenCallsInMs } = enedisHandler;
  const usagePointId = getUsagePointIdFromExternalId(deviceFeature.external_id);
  const windows = getSyncWindows(batchType, after);
  logger.info(`Enedis: Syncing ${batchType} of ${usagePointId} in ${windows.length} request(s)`);
  let firstDateSync = null;
  let lastDateSync = after || null;

  await Promise.each(windows, async ({ start, end }) => {
    let data = [];
    try {
      data =
        batchType === BATCH_TYPES.DAILY_CONSUMPTION
          ? await consoApi.getDailyConsumption(usagePointId, start, end)
          : await consoApi.getLoadCurve(usagePointId, start, end);
    } catch (e) {
      // a refused token stops the whole sync; a window Enedis has no data for
      // (meter installed later, consent more recent) is skipped
      if (e.message === 'ENEDIS_TOKEN_REFUSED' || e.message === 'ENEDIS_TOKEN_NOT_CONFIGURED') {
        throw e;
      }
      logger.warn(`Enedis: unable to get ${batchType} of ${usagePointId} from ${start} to ${end}: ${e.message}`);
    }
    // Foreach value returned in the window, we save it slowly in DB
    await Promise.each(data, async (value) => {
      await gladys.device.saveHistoricalState(deviceFeature, value.value, new Date(value.created_at));
      await Promise.delay(syncDelayBetweenCallsInMs / 10);
    });
    if (data.length > 0) {
      firstDateSync = firstDateSync || data[0].created_at;
      const lastCreatedAt = data[data.length - 1].created_at;
      lastDateSync = /^\d{4}-\d{2}-\d{2}$/.test(lastCreatedAt)
        ? lastCreatedAt
        : dayjs(lastCreatedAt)
            .tz(ENEDIS_TIMEZONE)
            .format('YYYY-MM-DD');
    }
    await Promise.delay(syncDelayBetweenCallsInMs);
    if (onProgress) {
      await onProgress();
    }
  });

  return { firstDateSync, lastDateSync };
}

/**
 * @description Sync Enedis account.
 * @param {boolean} fromStart - Sync from start.
 * @param {string} jobId - Job ID for progress tracking.
 * @returns {Promise} Resolving when finished.
 * @example
 * sync();
 */
async function sync(fromStart = false, jobId = null) {
  return queueWrapper(this.queue, async () => {
    logger.debug('Enedis: Syncing account');
    const usagePoints = await this.gladys.device.get({
      service: 'enedis',
    });
    logger.debug(`Enedis: Found ${usagePoints.length} usage points to sync`);

    // Helper to get syncFromDate for a usage point and param
    const getSyncFromDate = (usagePoint, paramName) => {
      const lastDateSynced = getDeviceParam(usagePoint, paramName);
      if (lastDateSynced && !fromStart) {
        return dayjs(lastDateSynced, 'YYYY-MM-DD')
          .subtract(7, 'days')
          .format('YYYY-MM-DD');
      }
      return undefined;
    };

    // First pass: count the requests, to report the progress
    let totalEstimatedBatches = 0;
    usagePoints.forEach((usagePoint) => {
      if (
        getDeviceFeature(
          usagePoint,
          DEVICE_FEATURE_CATEGORIES.ENERGY_SENSOR,
          DEVICE_FEATURE_TYPES.ENERGY_SENSOR.DAILY_CONSUMPTION,
        )
      ) {
        totalEstimatedBatches += getSyncWindows(
          BATCH_TYPES.DAILY_CONSUMPTION,
          getSyncFromDate(usagePoint, LAST_DATE_SYNCED),
        ).length;
      }
      if (
        getDeviceFeature(
          usagePoint,
          DEVICE_FEATURE_CATEGORIES.ENERGY_SENSOR,
          DEVICE_FEATURE_TYPES.ENERGY_SENSOR.THIRTY_MINUTES_CONSUMPTION,
        )
      ) {
        totalEstimatedBatches += getSyncWindows(
          BATCH_TYPES.CONSUMPTION_LOAD_CURVE,
          getSyncFromDate(usagePoint, LAST_DATE_SYNCED_CONSUMPTION_LOAD_CURVE),
        ).length;
      }
    });

    // Ensure we have at least 1 batch to avoid division by zero
    totalEstimatedBatches = Math.max(1, totalEstimatedBatches);

    // Progress increment per batch
    const progressPerBatch = 100 / totalEstimatedBatches;

    // Track overall progress across all batch calls
    let currentProgress = 0;

    // Helper to update progress
    const updateProgress = async (increment) => {
      if (jobId) {
        currentProgress = Math.min(100, currentProgress + increment);
        await this.gladys.job.updateProgress(jobId, Math.round(currentProgress));
      }
    };

    // Foreach usage point
    const syncResponses = await Promise.mapSeries(usagePoints, async (usagePoint) => {
      const response = {
        dailyConsumptionSync: null,
        consumptionLoadCurveSync: null,
      };

      // First, sync daily consumption
      const usagePointFeatureDailyConsumption = getDeviceFeature(
        usagePoint,
        DEVICE_FEATURE_CATEGORIES.ENERGY_SENSOR,
        DEVICE_FEATURE_TYPES.ENERGY_SENSOR.DAILY_CONSUMPTION,
      );

      if (usagePointFeatureDailyConsumption) {
        const lastDateSynced = getDeviceParam(usagePoint, LAST_DATE_SYNCED);
        const syncFromDate = getSyncFromDate(usagePoint, LAST_DATE_SYNCED);

        logger.debug(`Enedis: Usage point last sync was ${lastDateSynced}, syncing from ${syncFromDate}`);

        // syncing all batches
        const syncRange = await syncFeature(
          this,
          BATCH_TYPES.DAILY_CONSUMPTION,
          usagePointFeatureDailyConsumption,
          syncFromDate,
          () => updateProgress(progressPerBatch),
        );

        const { firstDateSync, lastDateSync } = syncRange;
        logger.debug(`Enedis: Saving new last data sync = ${lastDateSync}`);

        // save last date synced in DB
        if (lastDateSync) {
          await this.gladys.device.setParam(usagePoint, LAST_DATE_SYNCED, lastDateSync);
        }

        response.dailyConsumptionSync = {
          syncFromDate,
          lastDateSynced,
          firstDateSync,
          lastDateSync,
          usagePointExternalId: usagePointFeatureDailyConsumption.external_id,
        };
      }

      // Then, sync 30 minutes consumption
      const usagePointFeatureConsumptionLoadCurve = getDeviceFeature(
        usagePoint,
        DEVICE_FEATURE_CATEGORIES.ENERGY_SENSOR,
        DEVICE_FEATURE_TYPES.ENERGY_SENSOR.THIRTY_MINUTES_CONSUMPTION,
      );

      if (usagePointFeatureConsumptionLoadCurve) {
        const lastDateSynced = getDeviceParam(usagePoint, LAST_DATE_SYNCED_CONSUMPTION_LOAD_CURVE);
        const syncFromDate = getSyncFromDate(usagePoint, LAST_DATE_SYNCED_CONSUMPTION_LOAD_CURVE);

        logger.debug(
          `Enedis: Usage point last consumption load curve sync was ${lastDateSynced}, syncing from ${syncFromDate}`,
        );

        // syncing all batches
        const syncRange = await syncFeature(
          this,
          BATCH_TYPES.CONSUMPTION_LOAD_CURVE,
          usagePointFeatureConsumptionLoadCurve,
          syncFromDate,
          () => updateProgress(progressPerBatch),
        );

        const { firstDateSync, lastDateSync } = syncRange;
        logger.debug(`Enedis: Saving new last data sync = ${lastDateSync}`);

        // save last date synced in DB
        if (lastDateSync) {
          await this.gladys.device.setParam(usagePoint, LAST_DATE_SYNCED_CONSUMPTION_LOAD_CURVE, lastDateSync);
        }

        response.consumptionLoadCurveSync = {
          syncFromDate,
          lastDateSynced,
          firstDateSync,
          lastDateSync,
          usagePointExternalId: usagePointFeatureConsumptionLoadCurve.external_id,
        };
      }

      return response;
    });

    const syncedDates = syncResponses
      .flatMap((response) => [
        response.dailyConsumptionSync && response.dailyConsumptionSync.firstDateSync,
        response.consumptionLoadCurveSync && response.consumptionLoadCurveSync.firstDateSync,
      ])
      .filter(Boolean);

    if (syncedDates.length > 0) {
      const energyMonitoringService = this.gladys.service && this.gladys.service.getService('energy-monitoring');
      if (energyMonitoringService && energyMonitoringService.device) {
        const earliestSyncDate = getEarliestDate(syncedDates);
        // Only the usage points that received new data need a cost recalculation:
        // the consumption states of every other energy device are untouched.
        const impactedDeviceIds = usagePoints
          .filter((usagePoint, index) => {
            const response = syncResponses[index];
            return (
              (response.dailyConsumptionSync && response.dailyConsumptionSync.firstDateSync) ||
              (response.consumptionLoadCurveSync && response.consumptionLoadCurveSync.firstDateSync)
            );
          })
          .map((usagePoint) => usagePoint.id);
        logger.debug(
          `Enedis: Recalculating cost from ${earliestSyncDate} after sync for ${impactedDeviceIds.length} usage points`,
        );
        await energyMonitoringService.device.calculateCostFromDate(earliestSyncDate, {
          deviceIds: impactedDeviceIds,
        });
      } else {
        logger.warn('Enedis: energy-monitoring service unavailable, skipping cost recalculation after sync');
      }
    }

    return syncResponses;
  });
}

module.exports = {
  sync,
  getSyncWindows,
  BATCH_TYPES,
};
