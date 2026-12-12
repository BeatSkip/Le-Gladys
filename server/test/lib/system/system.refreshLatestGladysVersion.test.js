const { expect } = require('chai');
const nock = require('nock');
const sinon = require('sinon').createSandbox();

const { fake, assert } = sinon;

const {
  refreshLatestGladysVersion,
  scheduleLatestGladysVersionCheck,
} = require('../../../lib/system/system.refreshLatestGladysVersion');
const { saveLatestGladysVersion } = require('../../../lib/system/system.saveLatestGladysVersion');

const RELEASE_PATH = '/repos/BeatSkip/Le-Gladys/releases/latest';

describe('system.refreshLatestGladysVersion', () => {
  let system;
  let previousNodeEnv;
  let previousRepository;

  beforeEach(() => {
    system = { saveLatestGladysVersion, refreshLatestGladysVersion };
    previousNodeEnv = process.env.NODE_ENV;
    previousRepository = process.env.GLADYS_RELEASES_REPOSITORY;
    delete process.env.GLADYS_RELEASES_REPOSITORY;
  });

  afterEach(() => {
    process.env.NODE_ENV = previousNodeEnv;
    if (previousRepository === undefined) {
      delete process.env.GLADYS_RELEASES_REPOSITORY;
    } else {
      process.env.GLADYS_RELEASES_REPOSITORY = previousRepository;
    }
    nock.cleanAll();
    sinon.restore();
  });

  it('should save the version of the latest release', async () => {
    nock('https://api.github.com').get(RELEASE_PATH).reply(200, { tag_name: 'v4.62.1' });
    const version = await system.refreshLatestGladysVersion();
    expect(version).to.equal('4.62.1');
    expect(system.latestGladysVersion).to.equal('4.62.1');
  });

  it('should read the repository from the environment', async () => {
    process.env.GLADYS_RELEASES_REPOSITORY = 'someone/fork';
    nock('https://api.github.com').get('/repos/someone/fork/releases/latest').reply(200, { tag_name: '5.0.0' });
    expect(await system.refreshLatestGladysVersion()).to.equal('5.0.0');
  });

  it('should ignore a release tag which is not a version', async () => {
    nock('https://api.github.com').get(RELEASE_PATH).reply(200, { tag_name: 'nightly' });
    expect(await system.refreshLatestGladysVersion()).to.equal(null);
    expect(system.latestGladysVersion).to.equal(undefined);
  });

  it('should ignore a release without tag', async () => {
    nock('https://api.github.com').get(RELEASE_PATH).reply(200, '');
    expect(await system.refreshLatestGladysVersion()).to.equal(null);
  });

  it('should reject when GitHub fails', async () => {
    nock('https://api.github.com').get(RELEASE_PATH).reply(500);
    let error;
    try {
      await system.refreshLatestGladysVersion();
    } catch (e) {
      error = e;
    }
    expect(error).to.be.instanceOf(Error);
  });

  it('should not schedule anything outside production', async () => {
    process.env.NODE_ENV = 'test';
    const scheduler = { scheduleJob: fake.returns({ cancel: fake() }) };
    await scheduleLatestGladysVersionCheck.call(system, scheduler);
    assert.notCalled(scheduler.scheduleJob);
  });

  it('should check now and schedule a daily check in production, never rejecting', async () => {
    process.env.NODE_ENV = 'production';
    const previousJob = { cancel: fake() };
    system.latestVersionCheckJob = previousJob;
    const scheduler = { scheduleJob: fake.returns({ cancel: fake() }) };
    system.refreshLatestGladysVersion = fake.rejects(new Error('offline'));
    await scheduleLatestGladysVersionCheck.call(system, scheduler);
    assert.calledOnce(previousJob.cancel);
    assert.calledOnce(scheduler.scheduleJob);
    assert.calledOnce(system.refreshLatestGladysVersion);
    // the scheduled function runs the same check
    await scheduler.scheduleJob.firstCall.args[1]();
    assert.calledTwice(system.refreshLatestGladysVersion);
  });

  it('should schedule without a previous job', async () => {
    process.env.NODE_ENV = 'production';
    const scheduler = { scheduleJob: fake.returns({ cancel: fake() }) };
    system.refreshLatestGladysVersion = fake.resolves('1.0.0');
    await scheduleLatestGladysVersionCheck.call(system, scheduler);
    assert.calledOnce(scheduler.scheduleJob);
  });
});
