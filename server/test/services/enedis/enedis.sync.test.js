const sinon = require('sinon').createSandbox();

const { fake, assert, useFakeTimers } = sinon;
const { expect } = require('chai');
const Enedis = require('../../../services/enedis/lib');
const { getSyncWindows, BATCH_TYPES } = require('../../../services/enedis/lib/enedis.sync');

const PRM = '16401220101758';
const NOW = new Date('2026-04-10T10:00:00.000Z');

const buildUsagePoint = ({ daily = true, loadCurve = false, params = [] } = {}) => ({
  id: '865f0fd8-970c-4670-9e1d-f6926a0abed6',
  external_id: `enedis:${PRM}`,
  params,
  features: [
    daily && { external_id: `enedis:${PRM}:daily-consumption`, category: 'energy-sensor', type: 'daily-consumption' },
    loadCurve && {
      external_id: `enedis:${PRM}:consumption-load-curve`,
      category: 'energy-sensor',
      type: 'thirty-minutes-consumption',
    },
  ].filter(Boolean),
});

const buildGladys = (usagePoints, energyMonitoring = null) => ({
  device: {
    get: fake.resolves(usagePoints),
    setParam: fake.resolves(null),
    saveHistoricalState: fake.resolves(null),
  },
  job: {
    wrapper: (type, func) => func,
    updateProgress: fake.resolves(null),
  },
  service: {
    getService: fake.returns(energyMonitoring),
  },
});

const buildEnedis = (gladys) => {
  const enedis = new Enedis(gladys);
  enedis.syncDelayBetweenCallsInMs = 0;
  enedis.consoApi = {
    token: 'token',
    getDailyConsumption: fake(async (prm, start) => [
      { created_at: start, value: 1000 },
      { created_at: '2026-04-09', value: 2000 },
    ]),
    getLoadCurve: fake(async () => [{ created_at: '2026-04-09T21:30:00.000Z', value: 0.5 }]),
  };
  return enedis;
};

describe('enedis.sync', () => {
  let clock;
  beforeEach(() => {
    clock = useFakeTimers({ now: NOW, toFake: ['Date'] });
  });
  afterEach(() => {
    clock.restore();
  });

  it('should split the history in windows Enedis accepts', () => {
    const dailyWindows = getSyncWindows(BATCH_TYPES.DAILY_CONSUMPTION);
    expect(dailyWindows).to.have.lengthOf(3);
    expect(dailyWindows[0].start).to.equal('2023-04-11');
    expect(dailyWindows[2].end).to.equal('2026-04-10');
    const loadCurveWindows = getSyncWindows(BATCH_TYPES.CONSUMPTION_LOAD_CURVE);
    expect(loadCurveWindows).to.have.lengthOf(104);
    loadCurveWindows.forEach(({ start, end }) => expect(start < end).to.equal(true));
    expect(getSyncWindows(BATCH_TYPES.DAILY_CONSUMPTION, '2026-04-01')).to.deep.equal([
      { start: '2026-04-01', end: '2026-04-10' },
    ]);
    // nothing to ask before tomorrow morning
    expect(getSyncWindows(BATCH_TYPES.DAILY_CONSUMPTION, '2026-04-10')).to.deep.equal([]);
  });

  it('should sync the whole daily history the first time', async () => {
    const gladys = buildGladys([buildUsagePoint()]);
    const enedis = buildEnedis(gladys);
    const [result] = await enedis.sync(false, 'job-id');
    assert.callCount(enedis.consoApi.getDailyConsumption, 3);
    assert.callCount(gladys.device.saveHistoricalState, 6);
    expect(gladys.device.saveHistoricalState.firstCall.args[1]).to.equal(1000);
    assert.calledOnceWithExactly(gladys.device.setParam, sinon.match.object, 'LAST_DATE_SYNCED', '2026-04-09');
    expect(result.dailyConsumptionSync.firstDateSync).to.equal('2023-04-11');
    expect(result.consumptionLoadCurveSync).to.equal(null);
    expect(gladys.job.updateProgress.lastCall.args).to.deep.equal(['job-id', 100]);
  });

  it('should resume one week before the last synced day, unless asked from start', async () => {
    const usagePoint = buildUsagePoint({ params: [{ name: 'LAST_DATE_SYNCED', value: '2026-04-08' }] });
    const gladys = buildGladys([usagePoint]);
    const enedis = buildEnedis(gladys);
    await enedis.sync(false);
    assert.calledOnceWithExactly(enedis.consoApi.getDailyConsumption, PRM, '2026-04-01', '2026-04-10');
    await enedis.sync(true);
    assert.callCount(enedis.consoApi.getDailyConsumption, 4);
  });

  it('should sync the load curve and recalculate the costs of the impacted usage points', async () => {
    const energyMonitoring = { device: { calculateCostFromDate: fake.resolves(null) } };
    const usagePoint = buildUsagePoint({
      daily: false,
      loadCurve: true,
      params: [{ name: 'LAST_DATE_SYNCED_CONSUMPTION_LOAD_CURVE', value: '2026-04-08' }],
    });
    const gladys = buildGladys([usagePoint], energyMonitoring);
    const enedis = buildEnedis(gladys);
    const [result] = await enedis.sync(false);
    assert.calledWithExactly(enedis.consoApi.getLoadCurve, PRM, '2026-04-01', '2026-04-08');
    assert.calledWithExactly(enedis.consoApi.getLoadCurve, PRM, '2026-04-08', '2026-04-10');
    assert.calledWith(gladys.device.saveHistoricalState, sinon.match.object, 0.5, new Date('2026-04-09T21:30:00.000Z'));
    // the last day is the French day of the last step
    assert.calledOnceWithExactly(
      gladys.device.setParam,
      usagePoint,
      'LAST_DATE_SYNCED_CONSUMPTION_LOAD_CURVE',
      '2026-04-09',
    );
    expect(result.consumptionLoadCurveSync.firstDateSync).to.equal('2026-04-09T21:30:00.000Z');
    assert.calledOnceWithExactly(energyMonitoring.device.calculateCostFromDate, '2026-04-09T21:30:00.000Z', {
      deviceIds: [usagePoint.id],
    });
  });

  it('should skip a window Enedis refuses, but stop on a refused token', async () => {
    const gladys = buildGladys([buildUsagePoint()]);
    const enedis = buildEnedis(gladys);
    enedis.consoApi.getDailyConsumption = sinon.stub();
    enedis.consoApi.getDailyConsumption.onCall(0).rejects(new Error('ENEDIS_API_ERROR_400'));
    enedis.consoApi.getDailyConsumption.resolves([]);
    const [result] = await enedis.sync(false);
    assert.callCount(enedis.consoApi.getDailyConsumption, 3);
    assert.notCalled(gladys.device.setParam);
    expect(result.dailyConsumptionSync.firstDateSync).to.equal(null);
    enedis.consoApi.getDailyConsumption = fake.rejects(new Error('ENEDIS_TOKEN_REFUSED'));
    await expect(enedis.sync(false)).to.be.rejectedWith('ENEDIS_TOKEN_REFUSED');
  });

  it('should not do anything without enedis features, nor recalculate costs', async () => {
    const gladys = buildGladys([buildUsagePoint({ daily: false })]);
    const enedis = buildEnedis(gladys);
    const result = await enedis.sync(false);
    expect(result).to.deep.equal([{ dailyConsumptionSync: null, consumptionLoadCurveSync: null }]);
    assert.notCalled(gladys.service.getService);
  });

  it('should warn when the energy monitoring service is not available', async () => {
    const gladys = buildGladys([buildUsagePoint()]);
    const enedis = buildEnedis(gladys);
    await enedis.sync(false);
    assert.calledWith(gladys.service.getService, 'energy-monitoring');
  });
});
