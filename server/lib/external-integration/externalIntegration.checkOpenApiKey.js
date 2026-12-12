const crypto = require('crypto');
const { OPEN_API_KEY_CONFIG_KEY } = require('./constants');

/**
 * @description Check the Open API key carried by a public webhook URL
 * against the one configured for the integration, in constant time.
 * @param {string} selector - Integration selector.
 * @param {string} openApiKey - Key from the URL.
 * @returns {Promise<boolean>} True when the key matches.
 * @example
 * await gladys.externalIntegration.checkOpenApiKey('ext-netatmo', 'key');
 */
async function checkOpenApiKey(selector, openApiKey) {
  if (typeof openApiKey !== 'string' || openApiKey.length === 0) {
    return false;
  }
  let service;
  try {
    service = await this.getBySelector(selector);
  } catch (e) {
    return false;
  }
  const config = await this.getIntegrationConfig(service);
  const expected = config[OPEN_API_KEY_CONFIG_KEY];
  if (typeof expected !== 'string' || expected.length === 0) {
    return false;
  }
  const a = Buffer.from(expected);
  const b = Buffer.from(openApiKey);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

module.exports = {
  checkOpenApiKey,
};
