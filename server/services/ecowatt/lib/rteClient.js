const { ServiceNotConfiguredError } = require('../../../utils/coreErrors');

const RTE_TOKEN_URL = 'https://digital.iservices.rte-france.com/token/oauth/';
const RTE_SIGNALS_URL = 'https://digital.iservices.rte-france.com/open_api/ecowatt/v5/signals';
// the Ecowatt API allows one call every 15 minutes per application
const SIGNALS_CACHE_MS = 15 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 15 * 1000;

/**
 * @description Client of the RTE Ecowatt API (data.rte-france.com), with the
 * user's own application credentials — free, created in a few minutes on
 * the RTE data portal.
 * @param {object} options - Options.
 * @param {Function} options.getCredentials - () => Promise<{clientId, clientSecret}>.
 * @param {Function} [options.fetchImpl] - Fetch implementation (tests).
 * @example
 * const client = new RteEcowattClient({ getCredentials });
 */
function RteEcowattClient({ getCredentials, fetchImpl = (...args) => global.fetch(...args) }) {
  this.getCredentials = getCredentials;
  this.fetch = fetchImpl;
  this.token = null;
  this.tokenExpiresAt = 0;
  this.signals = null;
  this.signalsFetchedAt = 0;
}

/**
 * @description Get an OAuth access token (client credentials).
 * @returns {Promise<string>} Access token.
 * @example
 * await client.getToken();
 */
RteEcowattClient.prototype.getToken = async function getToken() {
  if (this.token && Date.now() < this.tokenExpiresAt) {
    return this.token;
  }
  const { clientId, clientSecret } = await this.getCredentials();
  if (!clientId || !clientSecret) {
    throw new ServiceNotConfiguredError('ECOWATT_RTE_CREDENTIALS_MISSING');
  }
  const response = await this.fetch(RTE_TOKEN_URL, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString('base64')}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!response.ok) {
    throw new Error(`RTE authentication failed (status ${response.status})`);
  }
  const data = await response.json();
  this.token = data.access_token;
  // renew one minute before the expiry
  this.tokenExpiresAt = Date.now() + Math.max(0, (Number(data.expires_in) || 3600) - 60) * 1000;
  return this.token;
};

/**
 * @description Get the Ecowatt signals (today and the next days), cached 15 minutes.
 * @returns {Promise<{signals: Array<object>}>} Signals, in the RTE format.
 * @example
 * await client.getSignals();
 */
RteEcowattClient.prototype.getSignals = async function getSignals() {
  if (this.signals && Date.now() - this.signalsFetchedAt < SIGNALS_CACHE_MS) {
    return this.signals;
  }
  const token = await this.getToken();
  const response = await this.fetch(RTE_SIGNALS_URL, {
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (response.status === 401) {
    this.token = null;
  }
  if (!response.ok) {
    // rate limited or down: the last known signals are still the best answer
    if (this.signals) {
      return this.signals;
    }
    throw new Error(`RTE Ecowatt request failed (status ${response.status})`);
  }
  this.signals = await response.json();
  this.signalsFetchedAt = Date.now();
  return this.signals;
};

/**
 * @description Forget the token and the cache (credentials changed).
 * @example
 * client.reset();
 */
RteEcowattClient.prototype.reset = function reset() {
  this.token = null;
  this.tokenExpiresAt = 0;
  this.signals = null;
  this.signalsFetchedAt = 0;
};

module.exports = {
  RteEcowattClient,
  SIGNALS_CACHE_MS,
};
