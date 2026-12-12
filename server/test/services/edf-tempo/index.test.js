const { expect } = require('chai');
const sinon = require('sinon').createSandbox();

const { fake, useFakeTimers } = sinon;
const EdfTempoService = require('../../../services/edf-tempo');
const { getSeason, getSeasonsBetween, toColour } = require('../../../services/edf-tempo/lib/tempoClient');
const { TEMPO_CALENDAR } = require('../../../lib/energy-contract/templates/internal');

const SERVICE_ID = '35deac79-f295-4adf-8512-f2f48e1ea0f8';

const jsonResponse = (body, status = 200) => ({ ok: status < 400, status, json: async () => body });

/**
 * @description Fake of the public Tempo API.
 * @param {object} [overrides] - Answers by path prefix.
 * @returns {Function} The fetch fake.
 * @example
 * global.fetch = fakeTempoFetch();
 */
function fakeTempoFetch(overrides = {}) {
  const answers = {
    '/jourTempo/today': { dateJour: '2022-12-09', codeJour: 1, periode: '2022-2023' },
    '/jourTempo/tomorrow': { dateJour: '2022-12-10', codeJour: 0, periode: '2022-2023' },
    '/joursTempo': [
      { dateJour: '2019-11-30', codeJour: 1 },
      { dateJour: '2022-12-08', codeJour: 1 },
      { dateJour: '2022-12-09', codeJour: 3 },
      { dateJour: '2022-12-10', codeJour: 0 },
    ],
    ...overrides,
  };
  return fake(async (url) => {
    const path = new URL(url).pathname.replace(/^\/api/, '');
    const answer = answers[path];
    if (answer instanceof Error) {
      throw answer;
    }
    return jsonResponse(answer);
  });
}

const buildGladys = () => ({
  energyContract: {
    declareCalendar: fake.resolves({ calendar: { key: 'tempo', last_at: null }, accepted: true }),
    publishCalendarEntries: fake.resolves({ count: 2, changed_from: new Date('2022-12-08T05:00:00Z') }),
  },
  scheduler: {
    scheduleJob: fake.returns('tempo-job'),
    cancelJob: fake.returns(null),
  },
});

describe('EdfTempoService', () => {
  let clock;
  const originalFetch = global.fetch;
  beforeEach(() => {
    clock = useFakeTimers({ now: 1670563437931, toFake: ['Date'] });
    global.fetch = fakeTempoFetch();
  });
  afterEach(() => {
    clock.restore();
    global.fetch = originalFetch;
  });
  it('should start the service, publish the tempo calendar and schedule its refresh once', async () => {
    const gladys = buildGladys();
    const edfTempoService = EdfTempoService(gladys, SERVICE_ID);
    await edfTempoService.start();
    expect(gladys.energyContract.declareCalendar.firstCall.args).to.deep.equal([TEMPO_CALENDAR, SERVICE_ID]);
    // first run: three years of history, every season of the period
    const url = new URL(global.fetch.firstCall.args[0]);
    expect(url.searchParams.getAll('periode[]')).to.deep.equal(['2019-2020', '2020-2021', '2021-2022', '2022-2023']);
    expect(gladys.energyContract.publishCalendarEntries.firstCall.args).to.deep.equal([
      'tempo',
      [
        { date: '2022-12-08', value: 'blue' },
        { date: '2022-12-09', value: 'red' },
      ],
      { provider_service_id: SERVICE_ID },
    ]);
    expect(gladys.scheduler.scheduleJob.callCount).to.equal(1);
    await edfTempoService.start();
    expect(gladys.scheduler.scheduleJob.callCount).to.equal(1);
    expect(gladys.energyContract.publishCalendarEntries.callCount).to.equal(2);
    // the scheduled refresh publishes again, and survives an API error
    const refresh = gladys.scheduler.scheduleJob.firstCall.args[1];
    await refresh();
    expect(gladys.energyContract.publishCalendarEntries.callCount).to.equal(3);
    global.fetch = fakeTempoFetch({ '/joursTempo': new Error('offline') });
    await refresh();
    expect(gladys.energyContract.publishCalendarEntries.callCount).to.equal(3);
    await edfTempoService.stop();
    expect(gladys.scheduler.cancelJob.firstCall.args[0]).to.equal('tempo-job');
    await edfTempoService.stop();
    expect(gladys.scheduler.cancelJob.callCount).to.equal(1);
  });
  it('should resume from the last known day and skip an empty answer', async () => {
    const gladys = buildGladys();
    gladys.energyContract.declareCalendar = fake.resolves({
      calendar: { key: 'tempo', last_at: new Date('2022-12-09T05:00:00Z') },
      accepted: true,
    });
    global.fetch = fakeTempoFetch({ '/joursTempo': [{ dateJour: '2022-12-01', codeJour: 2 }] });
    const edfTempoService = EdfTempoService(gladys, SERVICE_ID);
    expect(await edfTempoService.publishTempoCalendar()).to.equal(null);
    const url = new URL(global.fetch.firstCall.args[0]);
    expect(url.searchParams.getAll('periode[]')).to.deep.equal(['2022-2023']);
    expect(gladys.energyContract.publishCalendarEntries.callCount).to.equal(0);
  });
  it('should start even when the calendar cannot be published', async () => {
    const gladys = buildGladys();
    gladys.energyContract.declareCalendar = fake.rejects(new Error('db down'));
    const edfTempoService = EdfTempoService(gladys, SERVICE_ID);
    await edfTempoService.start();
    expect(gladys.scheduler.scheduleJob.callCount).to.equal(1);
    expect(edfTempoService.energyContracts.templates[0].key).to.equal('edf-tempo');
    expect(edfTempoService.energyContracts.calendars[0].key).to.equal('tempo');
  });
  it('should get data, cached between two calls', async () => {
    const edfTempoService = EdfTempoService(buildGladys(), SERVICE_ID);
    const data = await edfTempoService.getEdfTempoStates();
    expect(data).to.deep.equal({
      today_peak_state: 'blue',
      tomorrow_peak_state: 'not-defined',
      current_hour_peak_state: 'peak-hour',
    });
    await edfTempoService.getEdfTempoStates();
    expect(global.fetch.callCount).to.equal(2);
  });
  it('should fail on an HTTP error of the API', async () => {
    global.fetch = fake.resolves(jsonResponse({}, 503));
    const edfTempoService = EdfTempoService(buildGladys(), SERVICE_ID);
    await expect(edfTempoService.getEdfTempoStates()).to.be.rejectedWith('TEMPO_API_ERROR_503');
  });
});

describe('tempoClient helpers', () => {
  it('should compute the season of a date', () => {
    expect(getSeason('2026-01-15')).to.equal('2025-2026');
    expect(getSeason('2025-09-01')).to.equal('2025-2026');
    expect(getSeason('2025-08-31')).to.equal('2024-2025');
  });
  it('should list the seasons of a period', () => {
    expect(getSeasonsBetween('2024-12-01', '2026-01-15')).to.deep.equal(['2024-2025', '2025-2026']);
  });
  it('should map the colour codes', () => {
    expect(toColour({ codeJour: 1 })).to.equal('blue');
    expect(toColour({ codeJour: 2 })).to.equal('white');
    expect(toColour({ codeJour: 3 })).to.equal('red');
    expect(toColour({ codeJour: 0 })).to.equal('unknown');
    expect(toColour(null)).to.equal('unknown');
  });
});
