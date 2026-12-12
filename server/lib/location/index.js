const { create } = require('./location.create');
const { handleOwntracksLocation, generateOwntracksToken } = require('./location.handleOwntracksLocation');
const { get } = require('./location.get');
const { getLast } = require('./location.getLast');

const Location = function Location(user, event, variable) {
  this.user = user;
  this.event = event;
  this.variable = variable;
};

Location.prototype.create = create;
Location.prototype.get = get;
Location.prototype.getLast = getLast;
Location.prototype.handleOwntracksLocation = handleOwntracksLocation;
Location.prototype.generateOwntracksToken = generateOwntracksToken;

module.exports = Location;
