const { SYSTEM_VARIABLE_NAMES } = require('../../utils/constants');
const { BadParameters } = require('../../utils/coreErrors');
const { DEFAULT_RETENTION_COUNT, MAX_RETENTION_COUNT, MIN_ENCRYPTION_KEY_LENGTH } = require('./constants');

/**
 * @description The backup settings, never the encryption key itself.
 * @returns {Promise<object>} Resolve with { enabled, retention_count, encrypted, last_success_at, last_error }.
 * @example
 * const settings = await gladys.backup.getSettings();
 */
async function getSettings() {
  const [enabled, retention, key, lastSuccessAt, lastError] = await Promise.all([
    this.variable.getValue(SYSTEM_VARIABLE_NAMES.BACKUP_SCHEDULE_ENABLED),
    this.variable.getValue(SYSTEM_VARIABLE_NAMES.BACKUP_RETENTION_COUNT),
    this.variable.getValue(SYSTEM_VARIABLE_NAMES.BACKUP_ENCRYPTION_KEY),
    this.variable.getValue(SYSTEM_VARIABLE_NAMES.BACKUP_LAST_SUCCESS_AT),
    this.variable.getValue(SYSTEM_VARIABLE_NAMES.BACKUP_LAST_ERROR),
  ]);
  const retentionCount = parseInt(retention, 10);
  return {
    // daily backups are on unless an admin turned them off
    enabled: enabled !== 'false',
    retention_count: Number.isInteger(retentionCount) && retentionCount > 0 ? retentionCount : DEFAULT_RETENTION_COUNT,
    encrypted: Boolean(key),
    last_success_at: lastSuccessAt || null,
    last_error: lastError || null,
    folder: this.getArchivesFolder(),
  };
}

/**
 * @description Save the backup settings. An encryption key of null keeps the
 * current one, an empty string removes it.
 * @param {object} settings - The settings.
 * @param {boolean} [settings.enabled] - Daily backup.
 * @param {number} [settings.retention_count] - Number of backups kept.
 * @param {string|null} [settings.encryption_key] - Passphrase of the backups.
 * @returns {Promise<object>} Resolve with the new settings.
 * @example
 * await gladys.backup.saveSettings({ enabled: true, retention_count: 14 });
 */
async function saveSettings({ enabled, retention_count: retentionCount, encryption_key: encryptionKey } = {}) {
  if (enabled !== undefined) {
    if (typeof enabled !== 'boolean') {
      throw new BadParameters('enabled must be a boolean');
    }
    await this.variable.setValue(SYSTEM_VARIABLE_NAMES.BACKUP_SCHEDULE_ENABLED, String(enabled));
  }
  if (retentionCount !== undefined) {
    if (!Number.isInteger(retentionCount) || retentionCount < 1 || retentionCount > MAX_RETENTION_COUNT) {
      throw new BadParameters(`retention_count must be an integer between 1 and ${MAX_RETENTION_COUNT}`);
    }
    await this.variable.setValue(SYSTEM_VARIABLE_NAMES.BACKUP_RETENTION_COUNT, String(retentionCount));
  }
  if (encryptionKey !== undefined && encryptionKey !== null) {
    if (typeof encryptionKey !== 'string') {
      throw new BadParameters('encryption_key must be a string');
    }
    if (encryptionKey === '') {
      await this.variable.destroy(SYSTEM_VARIABLE_NAMES.BACKUP_ENCRYPTION_KEY);
    } else if (encryptionKey.length < MIN_ENCRYPTION_KEY_LENGTH) {
      throw new BadParameters(`encryption_key must be at least ${MIN_ENCRYPTION_KEY_LENGTH} characters`);
    } else {
      await this.variable.setValue(SYSTEM_VARIABLE_NAMES.BACKUP_ENCRYPTION_KEY, encryptionKey);
    }
  }
  return this.getSettings();
}

module.exports = {
  getSettings,
  saveSettings,
};
