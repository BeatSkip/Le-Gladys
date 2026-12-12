const crypto = require('crypto');
const db = require('../../models');
const logger = require('../../utils/logger');

// user variable holding the sha256 of the user's OwnTracks token: the token
// itself is shown once, when generated, and never stored
const OWNTRACKS_TOKEN_HASH_VARIABLE = 'OWNTRACKS_TOKEN_HASH';
const OWNTRACKS_TOKEN_BYTES = 32;

/**
 * @description Hash an OwnTracks token.
 * @param {string} token - Token.
 * @returns {string} Hex sha256.
 * @example
 * hashToken('abc');
 */
function hashToken(token) {
  return crypto
    .createHash('sha256')
    .update(String(token))
    .digest('hex');
}

/**
 * @description Generate a new OwnTracks token for a user (replaces the previous one).
 * @param {object} user - Gladys user.
 * @returns {Promise<string>} The token, to put in the OwnTracks HTTP URL.
 * @example
 * await gladys.location.generateOwntracksToken(user);
 */
async function generateOwntracksToken(user) {
  const token = crypto.randomBytes(OWNTRACKS_TOKEN_BYTES).toString('hex');
  await this.variable.setValue(OWNTRACKS_TOKEN_HASH_VARIABLE, hashToken(token), null, user.id);
  return token;
}

/**
 * @description Handle a location published by the OwnTracks app in HTTP mode.
 * Only `_type: "location"` messages create a location; the others (waypoints,
 * transitions…) are acknowledged and ignored.
 * @param {string} token - Token from the URL.
 * @param {object} payload - OwnTracks message.
 * @returns {Promise<object|null>} Location created, null when ignored.
 * @example
 * await gladys.location.handleOwntracksLocation(token, { _type: 'location', lat: 48.8, lon: 2.3 });
 */
async function handleOwntracksLocation(token, payload) {
  if (typeof token !== 'string' || token.length === 0) {
    return null;
  }
  const variable = await db.Variable.findOne({
    where: { name: OWNTRACKS_TOKEN_HASH_VARIABLE, value: hashToken(token), service_id: null },
  });
  if (!variable || !variable.user_id) {
    logger.debug('OwnTracks: unknown token');
    return null;
  }
  // eslint-disable-next-line no-underscore-dangle
  if (!payload || payload._type !== 'location' || typeof payload.lat !== 'number' || typeof payload.lon !== 'number') {
    return null;
  }
  const user = await this.user.getById(variable.user_id);
  logger.debug(`Received new OwnTracks location for user ${user.selector}`);
  return this.create(user.selector, {
    latitude: payload.lat,
    longitude: payload.lon,
    accuracy: payload.acc,
    altitude: payload.alt,
  });
}

module.exports = {
  handleOwntracksLocation,
  generateOwntracksToken,
  OWNTRACKS_TOKEN_HASH_VARIABLE,
};
