const sinon = require('sinon').createSandbox();

const { fake, assert } = sinon;
const { expect } = require('chai');
const EnedisService = require('../../../services/enedis');

const SERVICE_ID = '35deac79-f295-4adf-8512-f2f48e1ea0f8';

const buildGladys = (token = null) => ({
  scheduler: {
    scheduleJob: fake.returns('enedis-job'),
    cancelJob: fake.returns(null),
  },
  job: {
    wrapper: (type, func) => func,
  },
  variable: {
    getValue: fake.resolves(token),
  },
});

describe('EnedisService', () => {
  it('should start service and schedule one daily sync in the morning', async () => {
    const gladys = buildGladys();
    const enedisService = EnedisService(gladys, SERVICE_ID);
    await enedisService.start();
    assert.calledOnce(gladys.scheduler.scheduleJob);
    const [second, minute, hours] = gladys.scheduler.scheduleJob.firstCall.args[0].split(' ');
    expect(Number(second)).to.be.within(0, 59);
    expect(Number(minute)).to.be.within(1, 58);
    expect(['8,19', '9,19']).to.include(hours);
  });
  it('should skip the scheduled sync without a Conso API token', async () => {
    const gladys = buildGladys();
    const enedisService = EnedisService(gladys, SERVICE_ID);
    enedisService.device.sync = fake.resolves(null);
    await enedisService.start();
    const scheduledCallback = gladys.scheduler.scheduleJob.firstCall.args[1];
    await scheduledCallback();
    assert.notCalled(enedisService.device.sync);
    enedisService.device.consoApi.token = 'token';
    await scheduledCallback();
    assert.calledOnceWithExactly(enedisService.device.sync, false);
  });
  it('should stop service and cancel the scheduled sync', async () => {
    const gladys = buildGladys('token');
    const enedisService = EnedisService(gladys, SERVICE_ID);
    await enedisService.start();
    await enedisService.stop();
    assert.calledOnceWithExactly(gladys.scheduler.cancelJob, 'enedis-job');
    await enedisService.stop();
    assert.calledOnce(gladys.scheduler.cancelJob);
  });
});
