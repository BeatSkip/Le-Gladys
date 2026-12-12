const express = require('express');

// Prefix of the host API of external integrations (integration -> core).
const HOST_API_PREFIX = '/api/integration/v1/';

// The express default (100 kB) is sized for the frontend, where a request
// carries one object. It is the wrong bound for the host API of external
// integrations, which is batch by construction: `POST /discovered_device`
// publishes the COMPLETE list of discovered devices (up to
// MAX_DISCOVERED_DEVICES = 2000, each with all its features), and
// `POST /camera/image` carries a base64 image bounded at
// MAX_CAMERA_IMAGE_SIZE = 150 kB (~200 kB once base64-encoded).
// Under the default bound, an integration exposing many features per device
// (a Shelly Pro 3EM has 24) blew past 100 kB at ~13 devices: the core
// answered a PayloadTooLargeError, the integration could not split the call
// (a second publish REPLACES the first one) and the user simply saw no
// device at all.
// The bound is sized so the device COUNT stays the binding limit, not the
// byte count: 2000 devices at the ~8 kB worst case of a feature-heavy
// device fit under 20 MB. It is only mounted behind the integration
// authentication (see below), so an unauthenticated caller never gets the
// core to buffer that much.
const DEFAULT_JSON_BODY_LIMIT = '100kb';
const HOST_API_JSON_BODY_LIMIT = '20mb';
// Dashboard asset uploads carry one base64 image, bounded at 4 MB of base64
// by dashboard.createAsset — 6 MB leaves room for the JSON envelope. Like the
// host API bound, it is only mounted per route behind authentication, so an
// unauthenticated caller never gets the core to buffer that much.
const DASHBOARD_ASSET_PREFIX = '/api/v1/dashboard_asset/';
const LARGE_JSON_BODY_LIMIT = '6mb';
// Mistral: an electricity bill to read (largeJsonBody) and the documents of
// the house library (manuals, up to MAX_DOCUMENT_SIZE_BYTES = 50 MB, ~67 MB
// once base64-encoded). Admin routes, parsed per route behind authentication.
const MISTRAL_UPLOAD_PREFIXES = ['/api/v1/service/mistral/documents', '/api/v1/service/mistral/ocr/'];
const DOCUMENT_JSON_BODY_LIMIT = '70mb';

// public inbound webhooks of external integrations: any content type, read
// raw per route (see webhookBodyMiddleware), bounded like the integration
// contract (MAX_WEBHOOK_BODY_BYTES)
const WEBHOOK_PREFIX = '/api/v1/webhook/';
const WEBHOOK_BODY_LIMIT = '256kb';

const defaultJsonBodyParser = express.json({ limit: DEFAULT_JSON_BODY_LIMIT });
const webhookRawBodyParser = express.raw({ type: () => true, limit: WEBHOOK_BODY_LIMIT });
const hostApiJsonBodyParser = express.json({ limit: HOST_API_JSON_BODY_LIMIT });
const largeJsonBodyParser = express.json({ limit: LARGE_JSON_BODY_LIMIT });
const documentJsonBodyParser = express.json({ limit: DOCUMENT_JSON_BODY_LIMIT });

/**
 * @description Parse the JSON body of the routes serving the frontend. The
 * host API of external integrations is deliberately left out: its bigger
 * bound is mounted per route, behind the integration authentication (see
 * integrationHostJsonBodyMiddleware), so that an unauthenticated caller
 * never gets the core to buffer anything on those paths.
 * @param {object} req - Express request.
 * @param {object} res - Express response.
 * @param {Function} next - Express next middleware.
 * @returns {any} The result of the JSON body parser.
 * @example
 * app.use(jsonBodyMiddleware);
 */
function jsonBodyMiddleware(req, res, next) {
  if (req.path.startsWith(HOST_API_PREFIX)) {
    return next();
  }
  // Parsed per route behind authentication with the bigger bound (see largeJsonBodyMiddleware)
  if (req.path.startsWith(DASHBOARD_ASSET_PREFIX) || req.path.startsWith(WEBHOOK_PREFIX)) {
    return next();
  }
  if (MISTRAL_UPLOAD_PREFIXES.some((prefix) => req.path.startsWith(prefix))) {
    return next();
  }
  return defaultJsonBodyParser(req, res, next);
}

/**
 * @description Read the body of a public webhook call as text (JSON bodies
 * are parsed), whatever its content type.
 * @param {object} req - Express request.
 * @param {object} res - Express response.
 * @param {Function} next - Express next middleware.
 * @example
 * router.post('/api/v1/webhook/...', webhookBodyMiddleware, controller);
 */
function webhookBodyMiddleware(req, res, next) {
  webhookRawBodyParser(req, res, (err) => {
    if (err) {
      next(err);
      return;
    }
    const text = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : '';
    const contentType = String(req.headers['content-type'] || '').toLowerCase();
    req.body = text;
    if (contentType.includes('json') && text) {
      try {
        req.body = JSON.parse(text);
      } catch (e) {
        // not JSON after all: relayed as text
      }
    }
    next();
  });
}

/**
 * @description Parse the JSON body of the routes flagged largeJsonBody
 * (dashboard asset uploads). Mounted after authentication: an
 * unauthenticated request gets its 401 without a single byte of body
 * being read.
 * @param {object} req - Express request.
 * @param {object} res - Express response.
 * @param {Function} next - Express next middleware.
 * @returns {any} The result of the JSON body parser.
 * @example
 * router.post(path, authMiddleware, largeJsonBodyMiddleware, controller);
 */
function largeJsonBodyMiddleware(req, res, next) {
  return largeJsonBodyParser(req, res, next);
}

/**
 * @description Parse the JSON body of the routes flagged documentJsonBody
 * (documents of the Mistral house library). Mounted after authentication.
 * @param {object} req - Express request.
 * @param {object} res - Express response.
 * @param {Function} next - Express next middleware.
 * @returns {any} The result of the JSON body parser.
 * @example
 * router.post(path, authMiddleware, documentJsonBodyMiddleware, controller);
 */
function documentJsonBodyMiddleware(req, res, next) {
  return documentJsonBodyParser(req, res, next);
}

/**
 * @description Parse the JSON body of the host API of external integrations,
 * with the bigger bound its batch endpoints need. Mounted after the
 * integration authentication: an unauthenticated request gets its 401
 * without a single byte of body being read.
 * @param {object} req - Express request.
 * @param {object} res - Express response.
 * @param {Function} next - Express next middleware.
 * @returns {any} The result of the JSON body parser.
 * @example
 * router.post(path, externalIntegrationAuthMiddleware, integrationHostJsonBodyMiddleware, controller);
 */
function integrationHostJsonBodyMiddleware(req, res, next) {
  return hostApiJsonBodyParser(req, res, next);
}

module.exports = {
  jsonBodyMiddleware,
  integrationHostJsonBodyMiddleware,
  largeJsonBodyMiddleware,
  documentJsonBodyMiddleware,
  webhookBodyMiddleware,
};
