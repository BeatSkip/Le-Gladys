const asyncMiddleware = require('../middlewares/asyncMiddleware');
const { ensureSelfOrAdmin } = require('../utils/ensureSelfOrAdmin');

module.exports = function LocationController(gladys) {
  /**
   * @api {post} /api/v1/user/:user_selector/location create
   * @apiName create
   * @apiGroup Location
   * @apiDescription Only the user themselves or an admin can save a user's location.
   * @apiParam {Number} latitude Latitude of the user
   * @apiParam {Number} longitude Longitude of the user
   * @apiParam {Number} altitude Altitude of the user
   * @apiParam {Number} accuracy Accuracy of the geolocation
   */
  async function create(req, res) {
    ensureSelfOrAdmin(req, req.params.user_selector);
    const newLocation = await gladys.location.create(req.params.user_selector, req.body);
    res.status(201).json(newLocation);
  }

  /**
   * @api {get} /api/v1/user/:user_selector/location get user locations
   * @apiName getLocationsUser
   * @apiGroup Location
   * @apiDescription Only the user themselves or an admin can read a user's location history.
   * @apiParam {string} [from="1 week ago"] - Start date
   * @apiParam {string} [to="now"] - End date
   * @apiSuccessExample {json} Success-Response
   * [
   *  {
   *   "id": "336a8517-b4af-4abe-8b03-28934d6fcf90",
   *   "user_id": "e4e3f03e-60b9-485e-bc0a-c582b69089bd",
   *   "latitude": 48,
   *   "longitude": 12,
   *   "altitude": 0,
   *   "accuracy": 20,
   *   "created_at": "2019-05-09T02:40:36.723Z",
   *   "updated_at": "2019-05-09T02:40:36.723Z"
   *  }
   * ]
   */
  async function getLocationsUser(req, res) {
    ensureSelfOrAdmin(req, req.params.user_selector);
    const locations = await gladys.location.get(req.params.user_selector, req.query.from, req.query.to);
    res.json(locations);
  }

  /**
   * @api {post} /api/v1/me/owntracks/token Generate the OwnTracks token of the current user
   * @apiName generateOwntracksToken
   * @apiGroup Location
   */
  async function generateOwntracksToken(req, res) {
    const token = await gladys.location.generateOwntracksToken(req.user);
    res.json({ token, path: `/api/v1/owntracks/${token}` });
  }

  /**
   * @api {post} /api/v1/owntracks/:token Publish a location from the OwnTracks app (HTTP mode)
   * @apiName owntracks
   * @apiGroup Location
   */
  async function owntracks(req, res) {
    await gladys.location.handleOwntracksLocation(req.params.token, req.body);
    // OwnTracks expects a JSON array (friends' locations, none here)
    res.json([]);
  }

  return Object.freeze({
    generateOwntracksToken: asyncMiddleware(generateOwntracksToken),
    owntracks: asyncMiddleware(owntracks),
    create: asyncMiddleware(create),
    getLocationsUser: asyncMiddleware(getLocationsUser),
  });
};
