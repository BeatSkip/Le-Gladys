const axios = require('axios');
const semver = require('semver');
const logger = require('../../utils/logger');

// The fork publishes its releases on GitHub: the latest release tag is the
// latest version. Nothing is sent but the request itself (no statistics).
const DEFAULT_RELEASES_REPOSITORY = 'BeatSkip/Le-Gladys';
const REQUEST_TIMEOUT_IN_MS = 10 * 1000;

/**
 * @description Read the latest Gladys version from the GitHub releases and save it.
 * @returns {Promise<string|null>} The latest version, null when the release has no valid version tag.
 * @example
 * await gladys.system.refreshLatestGladysVersion();
 */
async function refreshLatestGladysVersion() {
  const repository = process.env.GLADYS_RELEASES_REPOSITORY || DEFAULT_RELEASES_REPOSITORY;
  const { data } = await axios.get(`https://api.github.com/repos/${repository}/releases/latest`, {
    timeout: REQUEST_TIMEOUT_IN_MS,
    headers: { Accept: 'application/vnd.github+json' },
  });
  const version = semver.valid(semver.coerce(data && data.tag_name));
  if (!version) {
    logger.warn(`Latest Gladys version: release tag "${data && data.tag_name}" is not a version`);
    return null;
  }
  await this.saveLatestGladysVersion(version);
  return version;
}

/**
 * @description Check the latest version now and every day, in production only. Never rejects.
 * @param {object} scheduler - The Gladys scheduler.
 * @returns {Promise} Resolve when the first check is done.
 * @example
 * await gladys.system.scheduleLatestGladysVersionCheck(scheduler);
 */
async function scheduleLatestGladysVersionCheck(scheduler) {
  if (process.env.NODE_ENV !== 'production') {
    return;
  }
  const check = async () => {
    try {
      await this.refreshLatestGladysVersion();
    } catch (e) {
      logger.warn(`Unable to check the latest Gladys version: ${e.message}`);
    }
  };
  if (this.latestVersionCheckJob) {
    this.latestVersionCheckJob.cancel();
  }
  this.latestVersionCheckJob = scheduler.scheduleJob(
    { hour: Math.floor(Math.random() * 24), minute: Math.floor(Math.random() * 60) },
    check,
  );
  await check();
}

module.exports = {
  refreshLatestGladysVersion,
  scheduleLatestGladysVersionCheck,
};
