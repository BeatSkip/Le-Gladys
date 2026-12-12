const { expect } = require('chai');
const sinon = require('sinon').createSandbox();

const { fake, useFakeTimers } = sinon;
const EcowattService = require('../../../services/ecowatt');
const EcowattController = require('../../../services/ecowatt/controllers/ecowatt.controller');
const ecowattData = require('./ecowatt.data');

const gladys = {
  variable: {
    getValue: fake.resolves('credential'),
  },
};

/**
 * @description Fake RTE API: OAuth token, then the signals.
 * @returns {Function} Fetch stub.
 * @example
 * global.fetch = fakeRteFetch();
 */
function fakeRteFetch() {
  return sinon.stub().callsFake(async (url) => ({
    ok: true,
    status: 200,
    json: async () => (String(url).includes('oauth') ? { access_token: 'token', expires_in: 7200 } : ecowattData),
  }));
}

describe('EcowattController', () => {
  let clock;
  const originalFetch = global.fetch;
  beforeEach(async () => {
    clock = useFakeTimers({ now: 1670563437931, toFake: ['Date'] });
    global.fetch = fakeRteFetch();
  });
  afterEach(() => {
    clock.restore();
    global.fetch = originalFetch;
  });
  it('should getSignals', async () => {
    const req = {};
    const res = {
      json: fake.returns(null),
    };
    const ecowattService = EcowattService(gladys, '35deac79-f295-4adf-8512-f2f48e1ea0f8');
    const ecowattController = EcowattController(ecowattService.getSignals);
    await ecowattController['get /api/v1/service/ecowatt/signals'].controller(req, res);
    expect(res.json.firstCall.lastArg).to.have.property('today');
    expect(res.json.firstCall.lastArg).to.have.property('tomorrow');
    expect(res.json.firstCall.lastArg).to.have.property('days');
  });
});
