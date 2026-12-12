const asyncMiddleware = require('../../../api/middlewares/asyncMiddleware');

module.exports = function EnedisController(enedisHandler) {
  /**
   * @api {post} /api/v1/service/enedis/sync Sync
   * @apiName Sync
   * @apiGroup Enedis
   */
  async function sync(req, res) {
    enedisHandler.sync(true);
    res.json({
      success: true,
    });
  }

  /**
   * @api {get} /api/v1/service/enedis/config Get configuration
   * @apiName GetConfig
   * @apiGroup Enedis
   * @apiSuccessExample {json} Success-Response:
   * { "configured": true, "usage_points": ["16401220101758"] }
   */
  async function getConfig(req, res) {
    res.json(await enedisHandler.getConfiguration());
  }

  /**
   * @api {post} /api/v1/service/enedis/config Save the Conso API token
   * @apiName SaveConfig
   * @apiGroup Enedis
   * @apiParam {string} token The Conso API token (conso.boris.sh).
   */
  async function saveConfig(req, res) {
    res.json(await enedisHandler.saveToken(req.body.token));
  }

  return {
    'post /api/v1/service/enedis/sync': {
      authenticated: true,
      controller: asyncMiddleware(sync),
    },
    'get /api/v1/service/enedis/config': {
      authenticated: true,
      admin: true,
      controller: asyncMiddleware(getConfig),
    },
    'post /api/v1/service/enedis/config': {
      authenticated: true,
      admin: true,
      controller: asyncMiddleware(saveConfig),
    },
  };
};
