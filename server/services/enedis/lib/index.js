const queue = require('queue');

const { init } = require('./enedis.init');
const { sync } = require('./enedis.sync');
const { ConsoApiClient, getUsagePointsFromToken } = require('./consoApiClient');

const { JOB_TYPES } = require('../../../utils/constants');

// Conso API token of the Linky meter(s), obtained on conso.boris.sh
const TOKEN_VARIABLE = 'ENEDIS_CONSO_API_TOKEN';

const EnedisHandler = function EnedisHandler(gladys, serviceId) {
  this.gladys = gladys;
  this.serviceId = serviceId;
  this.syncDelayBetweenCallsInMs = 500;
  this.consoApi = new ConsoApiClient({ token: null });
  // @ts-ignore
  this.queue = queue({
    autostart: true,
    concurrency: 1,
  });
  this.sync = gladys.job.wrapper(JOB_TYPES.SERVICE_ENEDIS_SYNC, this.sync.bind(this));
};

/**
 * @description Load the Conso API token from the service variables.
 * @returns {Promise<boolean>} Resolve with true when a token is configured.
 * @example
 * await enedisHandler.loadConfiguration();
 */
EnedisHandler.prototype.loadConfiguration = async function loadConfiguration() {
  const token = await this.gladys.variable.getValue(TOKEN_VARIABLE, this.serviceId);
  this.consoApi.token = token || null;
  return Boolean(token);
};

/**
 * @description The configuration for the front: never the token itself.
 * @returns {Promise<object>} Resolve with { configured, usage_points }.
 * @example
 * await enedisHandler.getConfiguration();
 */
EnedisHandler.prototype.getConfiguration = async function getConfiguration() {
  await this.loadConfiguration();
  if (!this.consoApi.token) {
    return { configured: false, usage_points: [] };
  }
  let usagePoints = [];
  try {
    usagePoints = getUsagePointsFromToken(this.consoApi.token);
  } catch (e) {
    usagePoints = [];
  }
  return { configured: true, usage_points: usagePoints };
};

/**
 * @description Save the Conso API token after checking its format.
 * @param {string} token - The Conso API token.
 * @returns {Promise<object>} Resolve with the new configuration.
 * @example
 * await enedisHandler.saveToken('xxx.yyy.zzz');
 */
EnedisHandler.prototype.saveToken = async function saveToken(token) {
  const usagePoints = getUsagePointsFromToken(token);
  await this.gladys.variable.setValue(TOKEN_VARIABLE, token.trim(), this.serviceId);
  this.consoApi.token = token.trim();
  return { configured: true, usage_points: usagePoints };
};

EnedisHandler.prototype.init = init;
EnedisHandler.prototype.sync = sync;

module.exports = EnedisHandler;
module.exports.TOKEN_VARIABLE = TOKEN_VARIABLE;
