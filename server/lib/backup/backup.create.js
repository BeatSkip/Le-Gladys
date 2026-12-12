const Sequelize = require('sequelize');
const path = require('path');
const fse = require('fs-extra');
const retry = require('async-retry');
const db = require('../../models');
const logger = require('../../utils/logger');
const { execFile } = require('../../utils/childProcess');
const { escapeSqlStringLiteral } = require('../../utils/backupSafety');
const { ConflictError } = require('../../utils/coreErrors');
const { ERROR_MESSAGES, SYSTEM_VARIABLE_NAMES } = require('../../utils/constants');
const { BACKUP_NAME_BASE, WORK_FOLDER, PBKDF2_ITERATIONS } = require('./constants');

const SQLITE_BACKUP_RETRY_OPTIONS = {
  retries: 3,
  factor: 2,
  minTimeout: 2000,
};

/**
 * @description Zero-padded timestamp, sortable as a string.
 * @param {Date} date - The date.
 * @returns {string} YYYY-MM-DD-HHmmss in local time.
 * @example
 * formatTimestamp(new Date());
 */
function formatTimestamp(date) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}-${pad(date.getHours())}${pad(
    date.getMinutes(),
  )}${pad(date.getSeconds())}`;
}

/**
 * @description Create a local backup: the SQLite database and the DuckDB states
 * (Parquet) in one tar.gz, encrypted when a passphrase is set.
 * @param {string} [jobId] - The job id, added by job.wrapper.
 * @returns {Promise<object>} Resolve with the new backup { name, size, created_at, encrypted }.
 * @example
 * await gladys.backup.create();
 */
async function create(jobId) {
  // before any await: two backups at the same time would share the work folder
  if (this.backupInProgress) {
    throw new ConflictError(ERROR_MESSAGES.BACKUP_ALREADY_IN_PROGRESS);
  }
  this.backupInProgress = true;
  const workFolder = path.resolve(this.config.backupsFolder, WORK_FOLDER);
  try {
    const encryptionKey = await this.variable.getValue(SYSTEM_VARIABLE_NAMES.BACKUP_ENCRYPTION_KEY);
    const timestamp = formatTimestamp(new Date());
    const baseName = `${BACKUP_NAME_BASE}-${timestamp}`;
    const sqliteFileName = `${baseName}.db`;
    const duckDbFolderName = `${baseName}_parquet_folder`;
    const archivesFolder = this.getArchivesFolder();
    const compressedFilePath = path.join(workFolder, `${baseName}.tar.gz`);
    await fse.ensureDir(archivesFolder);
    await fse.ensureDir(workFolder);
    await fse.emptyDir(workFolder);

    logger.info(`Backup: dumping SQLite into ${workFolder}`);
    // "Cannot start a transaction within a transaction" can happen: retried
    await retry(async () => {
      await db.sequelize.transaction({ type: Sequelize.Transaction.TYPES.IMMEDIATE }, async () => {
        await execFile('sqlite3', [this.config.storage, `.backup '${path.join(workFolder, sqliteFileName)}'`]);
      });
    }, SQLITE_BACKUP_RETRY_OPTIONS);
    await this.updateProgress(jobId, 20);

    logger.info('Backup: exporting DuckDB states to Parquet');
    const duckDbFolderPath = path.join(workFolder, duckDbFolderName);
    await db.duckDbRunWithReducedMemoryLimit(async () => {
      const backupInstance = await db.duckDbCreateBackupInstance();
      try {
        await backupInstance.allAsync(
          `EXPORT DATABASE '${escapeSqlStringLiteral(duckDbFolderPath)}' (FORMAT PARQUET, COMPRESSION ZSTD)`,
        );
      } finally {
        await backupInstance.close();
      }
    });
    await this.updateProgress(jobId, 60);

    logger.info('Backup: compressing');
    await execFile('tar', ['-czf', compressedFilePath, sqliteFileName, duckDbFolderName], { cwd: workFolder });
    await this.updateProgress(jobId, 80);

    let finalName = `${baseName}.tar.gz`;
    if (encryptionKey) {
      finalName = `${finalName}.enc`;
      logger.info('Backup: encrypting');
      // the passphrase is a plain argument, never seen by a shell
      await execFile('openssl', [
        'enc',
        '-aes-256-cbc',
        '-pbkdf2',
        '-iter',
        PBKDF2_ITERATIONS,
        '-salt',
        '-pass',
        `pass:${encryptionKey}`,
        '-in',
        compressedFilePath,
        '-out',
        path.join(workFolder, finalName),
      ]);
    }
    // moved last, so the archives folder never holds a partial backup
    const finalPath = path.join(archivesFolder, finalName);
    await fse.move(path.join(workFolder, finalName), finalPath, { overwrite: true });
    const stats = await fse.stat(finalPath);
    logger.info(`Backup: ${finalName} created (${Math.round(stats.size / 1024 / 1024)} MB)`);

    const settings = await this.getSettings();
    const pruned = await this.prune(settings.retention_count);
    if (pruned.length > 0) {
      logger.info(`Backup: deleted ${pruned.length} old backup(s)`);
    }
    await this.variable.setValue(SYSTEM_VARIABLE_NAMES.BACKUP_LAST_SUCCESS_AT, new Date().toISOString());
    await this.variable.destroy(SYSTEM_VARIABLE_NAMES.BACKUP_LAST_ERROR);
    await this.updateProgress(jobId, 100);
    return {
      name: finalName,
      size: stats.size,
      created_at: stats.mtime.toISOString(),
      encrypted: Boolean(encryptionKey),
    };
  } catch (e) {
    logger.error('Backup failed', e);
    try {
      await this.variable.setValue(SYSTEM_VARIABLE_NAMES.BACKUP_LAST_ERROR, String(e.message || e).slice(0, 500));
    } catch (variableError) {
      logger.warn(variableError);
    }
    throw e;
  } finally {
    await fse.remove(workFolder).catch(() => null);
    this.backupInProgress = false;
  }
}

/**
 * @description Update the progress of the job, when there is one.
 * @param {string} jobId - The job id.
 * @param {number} progress - The progress, 0-100.
 * @returns {Promise} Resolve when updated.
 * @example
 * await this.updateProgress(jobId, 50);
 */
async function updateProgress(jobId, progress) {
  if (jobId) {
    await this.job.updateProgress(jobId, progress);
  }
}

module.exports = {
  create,
  updateProgress,
  formatTimestamp,
};
