const { expect } = require('chai');
const sinon = require('sinon').createSandbox();

const { fake, useFakeTimers } = sinon;
const EcowattService = require('../../../services/ecowatt');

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

describe('EcowattService', () => {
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
  it('should start service', async () => {
    const ecowattService = EcowattService(gladys, '35deac79-f295-4adf-8512-f2f48e1ea0f8');
    await ecowattService.start();
  });
  it('should stop service', async () => {
    const ecowattService = EcowattService(gladys, '35deac79-f295-4adf-8512-f2f48e1ea0f8');
    await ecowattService.stop();
  });
  it('should getSignals', async () => {
    const ecowattService = EcowattService(gladys, '35deac79-f295-4adf-8512-f2f48e1ea0f8');
    const data = await ecowattService.getSignals();
    expect(data).to.have.property('today');
    expect(data).to.have.property('tomorrow');
    expect(data).to.have.property('days');
  });
});
