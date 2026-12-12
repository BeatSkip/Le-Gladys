const { expect } = require('chai');
const sinon = require('sinon').createSandbox();

const { fake, assert } = sinon;

const EnedisController = require('../../../services/enedis/api/enedis.controller');

describe('EnedisController', () => {
  it('should sync enedis', async () => {
    const res = { json: fake.returns(null) };
    const enedisHandler = { sync: fake.resolves({}) };
    const controller = EnedisController(enedisHandler);
    await controller['post /api/v1/service/enedis/sync'].controller({}, res);
    assert.calledOnceWithExactly(enedisHandler.sync, true);
    expect(res.json.firstCall.lastArg).to.deep.equal({ success: true });
  });
  it('should get and save the configuration (admin only)', async () => {
    const res = { json: fake.returns(null) };
    const enedisHandler = {
      getConfiguration: fake.resolves({ configured: false, usage_points: [] }),
      saveToken: fake.resolves({ configured: true, usage_points: ['16401220101758'] }),
    };
    const controller = EnedisController(enedisHandler);
    expect(controller['get /api/v1/service/enedis/config'].admin).to.equal(true);
    expect(controller['post /api/v1/service/enedis/config'].admin).to.equal(true);
    await controller['get /api/v1/service/enedis/config'].controller({}, res);
    expect(res.json.firstCall.lastArg).to.deep.equal({ configured: false, usage_points: [] });
    await controller['post /api/v1/service/enedis/config'].controller({ body: { token: 'a.b.c' } }, res);
    assert.calledOnceWithExactly(enedisHandler.saveToken, 'a.b.c');
    expect(res.json.secondCall.lastArg).to.deep.equal({ configured: true, usage_points: ['16401220101758'] });
  });
});
