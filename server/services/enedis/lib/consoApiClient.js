const dayjs = require('dayjs');
const utc = require('dayjs/plugin/utc');
const timezone = require('dayjs/plugin/timezone');
const customParseFormat = require('dayjs/plugin/customParseFormat');

const { Error400 } = require('../../../utils/httpErrors');
const { ServiceNotConfiguredError } = require('../../../utils/coreErrors');

dayjs.extend(utc);
dayjs.extend(timezone);
dayjs.extend(customParseFormat);

const DEFAULT_BASE_URL = 'https://conso.boris.sh/api';
const REQUEST_TIMEOUT_MS = 60 * 1000;
const ENEDIS_TIMEZONE = 'Europe/Paris';
const USAGE_POINT_ID_REGEX = /^[0-9]{14}$/;

const DATA_TYPES = {
  DAILY_CONSUMPTION: 'consommation_quotidienne',
  CONSUMPTION_LOAD_CURVE: 'courbe_de_charge_consommation',
};

/**
 * @description Read the usage points (PRM) a Conso API token gives access
 * to: the token is a JWT whose `sub` claim is the list of PRMs. The
 * signature is checked by Conso API itself, the payload is only read here.
 * @param {string} token - The Conso API token.
 * @returns {Array<string>} The usage point ids.
 * @example
 * const usagePoints = getUsagePointsFromToken('xxx.yyy.zzz');
 */
function getUsagePointsFromToken(token) {
  if (typeof token !== 'string') {
    throw new Error400('ENEDIS_INVALID_TOKEN');
  }
  const parts = token.trim().split('.');
  if (parts.length !== 3) {
    throw new Error400('ENEDIS_INVALID_TOKEN');
  }
  let payload;
  try {
    payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
  } catch (e) {
    throw new Error400('ENEDIS_INVALID_TOKEN');
  }
  const usagePoints = Array.isArray(payload.sub) ? payload.sub : [payload.sub];
  if (usagePoints.length === 0 || !usagePoints.every((id) => typeof id === 'string' && USAGE_POINT_ID_REGEX.test(id))) {
    throw new Error400('ENEDIS_INVALID_TOKEN');
  }
  return usagePoints;
}

/**
 * @description Duration of a load curve step in hours ("PT30M" -> 0.5).
 * @param {string} [step] - ISO 8601 duration of the step.
 * @returns {number} The duration in hours.
 * @example
 * getStepInHours('PT30M'); // 0.5
 */
function getStepInHours(step) {
  const match = /^PT(?:(\d+)H)?(?:(\d+)M)?$/.exec(step || '');
  if (!match || (!match[1] && !match[2])) {
    return 0.5;
  }
  return parseInt(match[1] || '0', 10) + parseInt(match[2] || '0', 10) / 60;
}

/**
 * @description Client of Conso API (conso.boris.sh), the open-source
 * gateway to the Enedis "mesure synchrone" data of a Linky meter. The user
 * gets a token by consenting in their Enedis account on conso.boris.sh.
 * @param {object} options - Options.
 * @param {string} options.token - The Conso API token.
 * @param {string} [options.baseUrl] - API base URL.
 * @param {Function} [options.fetchImpl] - Fetch implementation (tests).
 * @example
 * const client = new ConsoApiClient({ token });
 */
function ConsoApiClient({ token, baseUrl = DEFAULT_BASE_URL, fetchImpl }) {
  this.token = token;
  this.baseUrl = baseUrl;
  this.fetchImpl = fetchImpl;
}

ConsoApiClient.prototype.request = async function request(type, usagePointId, start, end) {
  if (!this.token) {
    throw new ServiceNotConfiguredError('ENEDIS_TOKEN_NOT_CONFIGURED');
  }
  const fetchImpl = this.fetchImpl || global.fetch;
  const params = new URLSearchParams({ pointId: usagePointId, dateDebut: start, dateFin: end });
  const response = await fetchImpl(`${this.baseUrl}/${type}?${params}`, {
    headers: {
      Authorization: `Bearer ${this.token}`,
      Accept: 'application/json',
      'User-Agent': 'github.com/GladysAssistant/Gladys',
    },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (response.status === 401) {
    throw new Error400('ENEDIS_TOKEN_REFUSED');
  }
  if (!response.ok) {
    let message = '';
    try {
      const body = await response.json();
      message = (body && body.error && body.error.error_description) || (body && body.message) || '';
    } catch (e) {
      message = '';
    }
    const error = new Error(`ENEDIS_API_ERROR_${response.status}${message ? `: ${message}` : ''}`);
    // @ts-ignore
    error.status = response.status;
    throw error;
  }
  const body = await response.json();
  return (body && Array.isArray(body.grandeur) ? body.grandeur : []).flatMap((grandeur) =>
    (grandeur.points || []).map((point) => ({ ...point, unite: grandeur.unite })),
  );
};

/**
 * @description Daily consumption in Wh, one value per day.
 * @param {string} usagePointId - The PRM.
 * @param {string} start - First day (YYYY-MM-DD).
 * @param {string} end - Day after the last one (YYYY-MM-DD, exclusive).
 * @returns {Promise<Array<object>>} Resolve with [{ created_at: 'YYYY-MM-DD', value }] in Wh.
 * @example
 * await client.getDailyConsumption('16401220101758', '2026-01-01', '2026-02-01');
 */
ConsoApiClient.prototype.getDailyConsumption = async function getDailyConsumption(usagePointId, start, end) {
  const points = await this.request(DATA_TYPES.DAILY_CONSUMPTION, usagePointId, start, end);
  return points
    .filter((point) => point.v !== null && Number.isFinite(Number(point.v)))
    .map((point) => {
      const factor = point.unite === 'kWh' ? 1000 : 1;
      return { created_at: point.d, value: Number(point.v) * factor };
    });
};

/**
 * @description Consumption load curve as energy per step, in kWh. Enedis
 * gives the average power (W) of each step, timestamped at its END in
 * French local time: the value is stored at the start of the step.
 * @param {string} usagePointId - The PRM.
 * @param {string} start - First day (YYYY-MM-DD).
 * @param {string} end - Day after the last one (YYYY-MM-DD, exclusive).
 * @returns {Promise<Array<object>>} Resolve with [{ created_at: ISO date, value }] in kWh.
 * @example
 * await client.getLoadCurve('16401220101758', '2026-01-01', '2026-01-08');
 */
ConsoApiClient.prototype.getLoadCurve = async function getLoadCurve(usagePointId, start, end) {
  const points = await this.request(DATA_TYPES.CONSUMPTION_LOAD_CURVE, usagePointId, start, end);
  return points
    .filter((point) => point.v !== null && Number.isFinite(Number(point.v)))
    .map((point) => {
      const stepInHours = getStepInHours(point.p);
      const endOfStep = dayjs.tz(point.d, 'YYYY-MM-DD HH:mm:ss', ENEDIS_TIMEZONE);
      const watts = point.unite === 'kW' ? Number(point.v) * 1000 : Number(point.v);
      return {
        created_at: endOfStep.subtract(Math.round(stepInHours * 60), 'minute').toISOString(),
        value: (watts / 1000) * stepInHours,
      };
    });
};

module.exports = {
  ConsoApiClient,
  getUsagePointsFromToken,
  getStepInHours,
  DATA_TYPES,
  ENEDIS_TIMEZONE,
};
