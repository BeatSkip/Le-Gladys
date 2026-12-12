const Promise = require('bluebird');
const logger = require('../../utils/logger');
const { USER_ROLE } = require('../../utils/constants');

/**
 * @description Schedule the daily backup, at a random time between 2am and 5am.
 * @returns {Promise} Resolve when scheduled.
 * @example
 * await gladys.backup.init();
 */
async function init() {
  if (this.scheduledJob) {
    this.scheduledJob.cancel();
    this.scheduledJob = null;
  }
  const hour = 2 + Math.floor(Math.random() * 3);
  const minute = Math.floor(Math.random() * 60);
  this.scheduledJob = this.scheduler.scheduleJob(
    { hour, minute, second: Math.floor(Math.random() * 60) },
    this.runScheduledBackup.bind(this),
  );
  logger.info(`Backup: daily backup scheduled at ${hour}:${String(minute).padStart(2, '0')}`);
}

/**
 * @description Send a notification to every admin. Never rejects.
 * @param {string} label - The brain answer label.
 * @param {object} context - The answer variables.
 * @returns {Promise} Resolve when sent.
 * @example
 * await this.notifyAdmins('backup.recovered', { lastSuccessDate: '2026-12-12' });
 */
async function notifyAdmins(label, context) {
  try {
    const admins = await this.user.getByRole(USER_ROLE.ADMIN);
    await Promise.each(admins, async (admin) => {
      const text = this.brain.getReply(admin.language, label, context);
      await this.message.sendSystemMessage(admin.selector, text, null, { messageType: 'notification' });
    });
  } catch (e) {
    logger.warn('Backup: unable to notify the admins', e);
  }
}

/**
 * @description Run the daily backup, when enabled. The admins are told on the
 * first failure and when backups work again, not every night. Never rejects.
 * @returns {Promise} Resolve when done.
 * @example
 * await gladys.backup.runScheduledBackup();
 */
async function runScheduledBackup() {
  let previous;
  try {
    previous = await this.getSettings();
    if (!previous.enabled) {
      return null;
    }
  } catch (e) {
    logger.warn('Scheduled backup: unable to read the settings', e);
    return null;
  }
  const formatDate = (iso) => (iso ? iso.slice(0, 10) : null);
  try {
    const result = await this.create();
    if (previous.last_error) {
      await this.notifyAdmins('backup.recovered', { lastSuccessDate: formatDate(result.created_at) });
    }
    return result;
  } catch (e) {
    logger.warn('Scheduled backup failed', e);
    if (!previous.last_error) {
      await this.notifyAdmins('backup.failing', {
        failingSinceDate: formatDate(new Date().toISOString()),
        lastSuccessDate: formatDate(previous.last_success_at),
        errorMessage: e.message || String(e),
      });
    }
    return null;
  }
}

module.exports = {
  init,
  notifyAdmins,
  runScheduledBackup,
};
