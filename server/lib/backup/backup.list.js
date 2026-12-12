const path = require('path');
const fse = require('fs-extra');
const { NotFoundError } = require('../../utils/coreErrors');
const { isSafeBackupName } = require('../../utils/backupSafety');
const { ARCHIVES_FOLDER, BACKUP_NAME_BASE, LEGACY_BACKUP_NAME_BASE } = require('./constants');

const ARCHIVE_EXTENSIONS = ['.tar.gz', '.tar.gz.enc'];

/**
 * @description Tell whether a file name is a backup archive.
 * @param {string} name - File name.
 * @returns {boolean} True for a backup archive.
 * @example
 * isBackupArchiveName('gladys-backup-2026-12-12-030512.tar.gz');
 */
function isBackupArchiveName(name) {
  return (
    isSafeBackupName(name) &&
    (name.startsWith(BACKUP_NAME_BASE) || name.startsWith(LEGACY_BACKUP_NAME_BASE)) &&
    ARCHIVE_EXTENSIONS.some((extension) => name.endsWith(extension))
  );
}

/**
 * @description The folder holding the backup archives.
 * @returns {string} The absolute path.
 * @example
 * gladys.backup.getArchivesFolder();
 */
function getArchivesFolder() {
  return path.resolve(this.config.backupsFolder, ARCHIVES_FOLDER);
}

/**
 * @description List the backups, most recent first.
 * @returns {Promise<Array<object>>} Resolve with [{ name, size, created_at, encrypted }].
 * @example
 * const backups = await gladys.backup.list();
 */
async function list() {
  const folder = this.getArchivesFolder();
  await fse.ensureDir(folder);
  const names = (await fse.readdir(folder)).filter(isBackupArchiveName);
  const backups = await Promise.all(
    names.map(async (name) => {
      const stats = await fse.stat(path.join(folder, name));
      return {
        name,
        size: stats.size,
        created_at: stats.mtime.toISOString(),
        encrypted: name.endsWith('.enc'),
      };
    }),
  );
  return backups.sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
}

/**
 * @description The absolute path of a backup, after checking its name.
 * @param {string} name - The backup name.
 * @returns {Promise<string>} Resolve with the path.
 * @example
 * const filePath = await gladys.backup.getFilePath('gladys-backup-2026-12-12-030512.tar.gz');
 */
async function getFilePath(name) {
  if (!isBackupArchiveName(name)) {
    throw new NotFoundError('BACKUP_NOT_FOUND');
  }
  const filePath = path.join(this.getArchivesFolder(), name);
  if (!(await fse.pathExists(filePath))) {
    throw new NotFoundError('BACKUP_NOT_FOUND');
  }
  return filePath;
}

/**
 * @description Delete a backup.
 * @param {string} name - The backup name.
 * @returns {Promise} Resolve when deleted.
 * @example
 * await gladys.backup.remove('gladys-backup-2026-12-12-030512.tar.gz');
 */
async function remove(name) {
  const filePath = await this.getFilePath(name);
  await fse.remove(filePath);
}

/**
 * @description Delete the oldest backups beyond the retention count.
 * @param {number} retentionCount - Number of backups kept.
 * @returns {Promise<Array<string>>} Resolve with the names deleted.
 * @example
 * await gladys.backup.prune(7);
 */
async function prune(retentionCount) {
  const backups = await this.list();
  const toDelete = backups.slice(retentionCount);
  await Promise.all(toDelete.map((backup) => fse.remove(path.join(this.getArchivesFolder(), backup.name))));
  return toDelete.map((backup) => backup.name);
}

module.exports = {
  isBackupArchiveName,
  getArchivesFolder,
  list,
  getFilePath,
  remove,
  prune,
};
