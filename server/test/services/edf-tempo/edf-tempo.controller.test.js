const { expect } = require('chai');
const sinon = require('sinon').createSandbox();

const { fake, useFakeTimers } = sinon;
const EdfTempoService = require('../../../services/edf-tempo');
const EdfTempoController = require('../../../services/edf-tempo/controllers/edf-tempo.controller');

const gladys = {};
const originalFetch = global.fetch;

describe('EdfTempoController', () => {
  let clock;
  beforeEach(async () => {
    clock = useFakeTimers({ now: 1670563437931, toFake: ['Date'] });
    global.fetch = fake(async (url) => ({
      ok: true,
      status: 200,
      json: async () => ({ codeJour: String(url).endsWith('/today') ? 1 : 0 }),
    }));
  });
  afterEach(() => {
    clock.restore();
    global.fetch = originalFetch;
  });
  it('should get edf tempo data', async () => {
    const req = {};
    const res = {
      json: fake.returns(null),
    };
    const edfTempoService = EdfTempoService(gladys, '35deac79-f295-4adf-8512-f2f48e1ea0f8');
    const edfTempoController = EdfTempoController(edfTempoService.getEdfTempoStates);
    await edfTempoController['get /api/v1/service/edf-tempo/state'].controller(req, res);
    expect(res.json.firstCall.lastArg).to.deep.equal({
      today_peak_state: 'blue',
      tomorrow_peak_state: 'not-defined',
      current_hour_peak_state: 'peak-hour',
    });
  });
});
