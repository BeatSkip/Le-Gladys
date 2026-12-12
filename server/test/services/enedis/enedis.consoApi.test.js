const { expect } = require('chai');
const sinon = require('sinon').createSandbox();

const { fake } = sinon;
const {
  ConsoApiClient,
  getUsagePointsFromToken,
  getStepInHours,
} = require('../../../services/enedis/lib/consoApiClient');
const EnedisHandler = require('../../../services/enedis/lib');
const { Error400 } = require('../../../utils/httpErrors');
const { ServiceNotConfiguredError } = require('../../../utils/coreErrors');

const PRM = '16401220101758';
const buildToken = (sub) =>
  `${Buffer.from('{"alg":"HS256"}').toString('base64url')}.${Buffer.from(JSON.stringify({ sub })).toString(
    'base64url',
  )}.signature`;

const jsonResponse = (body, status = 200) => ({ ok: status < 400, status, json: async () => body });

describe('enedis Conso API client', () => {
  it('should read the usage points of a token', () => {
    expect(getUsagePointsFromToken(buildToken([PRM, '12345678901234']))).to.deep.equal([PRM, '12345678901234']);
    expect(getUsagePointsFromToken(buildToken(PRM))).to.deep.equal([PRM]);
  });
  it('should refuse a malformed token', () => {
    expect(() => getUsagePointsFromToken(null)).to.throw(Error400);
    expect(() => getUsagePointsFromToken('not-a-jwt')).to.throw(Error400);
    expect(() => getUsagePointsFromToken('a.%%%.c')).to.throw(Error400);
    expect(() => getUsagePointsFromToken(buildToken(['123']))).to.throw(Error400);
    expect(() => getUsagePointsFromToken(buildToken([]))).to.throw(Error400);
  });
  it('should compute the step duration', () => {
    expect(getStepInHours('PT30M')).to.equal(0.5);
    expect(getStepInHours('PT10M')).to.be.closeTo(1 / 6, 0.0001);
    expect(getStepInHours('PT1H')).to.equal(1);
    expect(getStepInHours(undefined)).to.equal(0.5);
  });
  it('should get the daily consumption in Wh', async () => {
    const fetchImpl = fake.resolves(
      jsonResponse({
        grandeur: [
          {
            unite: 'Wh',
            points: [
              { v: '9271', d: '2026-04-01' },
              { v: null, d: '2026-04-02' },
              { v: '14054', d: '2026-04-03' },
            ],
          },
        ],
      }),
    );
    const client = new ConsoApiClient({ token: 'token', fetchImpl });
    const data = await client.getDailyConsumption(PRM, '2026-04-01', '2026-04-04');
    expect(data).to.deep.equal([
      { created_at: '2026-04-01', value: 9271 },
      { created_at: '2026-04-03', value: 14054 },
    ]);
    const [url, options] = fetchImpl.firstCall.args;
    expect(url).to.equal(
      `https://conso.boris.sh/api/consommation_quotidienne?pointId=${PRM}&dateDebut=2026-04-01&dateFin=2026-04-04`,
    );
    expect(options.headers.Authorization).to.equal('Bearer token');
  });
  it('should get the load curve in kWh, stored at the start of each step', async () => {
    const fetchImpl = fake.resolves(
      jsonResponse({
        grandeur: [
          {
            unite: 'W',
            points: [
              { v: '110', d: '2026-04-01 00:30:00', p: 'PT30M' },
              { v: '2000', d: '2026-04-01 01:00:00', p: 'PT30M' },
            ],
          },
        ],
      }),
    );
    const client = new ConsoApiClient({ token: 'token', fetchImpl });
    const data = await client.getLoadCurve(PRM, '2026-04-01', '2026-04-02');
    expect(data).to.deep.equal([
      // Paris is UTC+2 in April
      { created_at: '2026-03-31T22:00:00.000Z', value: 0.055 },
      { created_at: '2026-03-31T22:30:00.000Z', value: 1 },
    ]);
  });
  it('should fail clearly on errors', async () => {
    const notConfigured = new ConsoApiClient({ token: null, fetchImpl: fake() });
    await expect(notConfigured.getDailyConsumption(PRM, '2026-04-01', '2026-04-02')).to.be.rejectedWith(
      ServiceNotConfiguredError,
    );
    const refused = new ConsoApiClient({ token: 'token', fetchImpl: fake.resolves(jsonResponse({}, 401)) });
    await expect(refused.getDailyConsumption(PRM, '2026-04-01', '2026-04-02')).to.be.rejectedWith(
      'ENEDIS_TOKEN_REFUSED',
    );
    const badRequest = new ConsoApiClient({
      token: 'token',
      fetchImpl: fake.resolves(jsonResponse({ error: { error_description: 'La date de fin est invalide' } }, 400)),
    });
    await expect(badRequest.getLoadCurve(PRM, '2026-04-01', '2026-04-02')).to.be.rejectedWith(
      'ENEDIS_API_ERROR_400: La date de fin est invalide',
    );
    const unreadable = new ConsoApiClient({
      token: 'token',
      fetchImpl: fake.resolves({ ok: false, status: 500, json: fake.rejects(new Error('not json')) }),
    });
    await expect(unreadable.getLoadCurve(PRM, '2026-04-01', '2026-04-02')).to.be.rejectedWith('ENEDIS_API_ERROR_500');
  });
});

describe('enedis handler configuration', () => {
  const buildHandler = (token) => {
    const gladys = {
      job: { wrapper: (type, func) => func },
      variable: { getValue: fake.resolves(token), setValue: fake.resolves(null) },
    };
    return { handler: new EnedisHandler(gladys, 'service-id'), gladys };
  };
  it('should expose the usage points of the stored token, never the token', async () => {
    const { handler } = buildHandler(buildToken([PRM]));
    expect(await handler.getConfiguration()).to.deep.equal({ configured: true, usage_points: [PRM] });
    const { handler: emptyHandler } = buildHandler(null);
    expect(await emptyHandler.getConfiguration()).to.deep.equal({ configured: false, usage_points: [] });
    const { handler: brokenHandler } = buildHandler('broken');
    expect(await brokenHandler.getConfiguration()).to.deep.equal({ configured: true, usage_points: [] });
  });
  it('should save a valid token only', async () => {
    const { handler, gladys } = buildHandler(null);
    const token = buildToken([PRM]);
    expect(await handler.saveToken(` ${token} `)).to.deep.equal({ configured: true, usage_points: [PRM] });
    sinon.assert.calledOnceWithExactly(gladys.variable.setValue, 'ENEDIS_CONSO_API_TOKEN', token, 'service-id');
    expect(handler.consoApi.token).to.equal(token);
    await expect(handler.saveToken('nope')).to.be.rejectedWith(Error400);
  });
});
