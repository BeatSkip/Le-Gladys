const { expect, assert } = require('chai');
const sinon = require('sinon').createSandbox();

const { fake } = sinon;
const EventEmitter = require('events');
const Location = require('../../../lib/location');
const User = require('../../../lib/user');
const Variable = require('../../../lib/variable');
const { OWNTRACKS_TOKEN_HASH_VARIABLE } = require('../../../lib/location/location.handleOwntracksLocation');

const event = new EventEmitter();

describe('location.create', () => {
  const location = new Location({}, event);
  const user = new User();
  it('should save user location', async () => {
    const newLocation = await location.create('john', {
      latitude: 12,
      longitude: 12,
    });
    expect(newLocation).to.deep.equal({
      id: newLocation.id,
      latitude: 12,
      longitude: 12,
      user_id: '0cd30aef-9c4e-4a23-88e3-3547971296e5',
      updated_at: newLocation.updated_at,
      created_at: newLocation.created_at,
    });
  });
  // this test was added because we add a performance problem with this function.
  // The test is kept so that there is no regression on this function
  it('should insert 100 locations in parallel and get user by id at the same time', async function Test() {
    this.timeout(30000);
    const promises = [];
    for (let i = 0; i < 100; i += 1) {
      promises.push(user.getById('0cd30aef-9c4e-4a23-88e3-3547971296e5'));
      promises.push(
        location.create('john', {
          latitude: 12,
          longitude: 12,
        }),
      );
    }
    await Promise.all(promises);
  });
  it('should return user not found', async () => {
    const promise = location.create('user-not-found', {
      latitude: 12,
      longitude: 12,
    });
    assert.isRejected(promise, 'User not found');
  });
});

describe('location.get', () => {
  const location = new Location({}, event);
  it('should get location', async () => {
    const locations = await location.get('john', '2018-04-02 04:41:09', '2019-04-02 04:41:09');
    locations.forEach((oneLocation) => {
      expect(oneLocation).to.have.property('latitude');
      expect(oneLocation).to.have.property('longitude');
      expect(oneLocation).to.have.property('user_id', '0cd30aef-9c4e-4a23-88e3-3547971296e5');
    });
  });
  it('should return user not found', async () => {
    const promise = location.get('user-not-found', '2018-04-02 04:41:09', '2019-04-02 04:41:09');
    assert.isRejected(promise, 'User not found');
  });
});

describe('location.getLast', () => {
  const location = new Location({}, event);
  it('should get last location of a user', async () => {
    const oneLocation = await location.getLast('john');
    expect(oneLocation).to.have.property('latitude');
    expect(oneLocation).to.have.property('longitude');
    expect(oneLocation).to.have.property('user_id', '0cd30aef-9c4e-4a23-88e3-3547971296e5');
  });
  it('should return user not found', async () => {
    const promise = location.getLast('user-not-found');
    return assert.isRejected(promise, 'User not found');
  });
  it('should return no location found', async () => {
    const promise = location.getLast('pepper');
    return assert.isRejected(promise, 'User does not have any location yet.');
  });
});

describe('location OwnTracks', () => {
  const userId = '0cd30aef-9c4e-4a23-88e3-3547971296e5';
  const variable = new Variable(event);
  const location = new Location({ getById: fake.resolves({ id: userId, selector: 'john' }) }, event, variable);

  it('should create a location from an OwnTracks message with a valid token', async () => {
    const token = await location.generateOwntracksToken({ id: userId });
    const oneLocation = await location.handleOwntracksLocation(token, {
      _type: 'location',
      lat: 42,
      lon: 43,
      acc: 5,
      alt: 10,
    });
    expect(oneLocation).to.include({ latitude: 42, longitude: 43, user_id: userId });
  });

  it('should store the hash of the token, never the token', async () => {
    const token = await location.generateOwntracksToken({ id: userId });
    const stored = await variable.getValue(OWNTRACKS_TOKEN_HASH_VARIABLE, null, userId);
    expect(stored).to.not.equal(token);
    expect(stored).to.have.lengthOf(64);
  });

  it('should invalidate the previous token when a new one is generated', async () => {
    const oldToken = await location.generateOwntracksToken({ id: userId });
    await location.generateOwntracksToken({ id: userId });
    const result = await location.handleOwntracksLocation(oldToken, { _type: 'location', lat: 1, lon: 1 });
    expect(result).to.equal(null);
  });

  it('should ignore an unknown token', async () => {
    const result = await location.handleOwntracksLocation('unknown', { _type: 'location', lat: 1, lon: 1 });
    expect(result).to.equal(null);
  });

  it('should ignore messages that are not locations', async () => {
    const token = await location.generateOwntracksToken({ id: userId });
    const result = await location.handleOwntracksLocation(token, { _type: 'transition', event: 'enter' });
    expect(result).to.equal(null);
  });
});
