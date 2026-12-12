const path = require('path');
const fse = require('fs-extra');
const sqlite3 = require('sqlite3');
const { promisify } = require('util');
const { DuckDBInstance } = require('@duckdb/node-api');
const db = require('../../models');
const logger = require('../../utils/logger');
const { execFile, spawnToFile } = require('../../utils/childProcess');
const { isSafeArchiveEntry } = require('../../utils/backupSafety');
const { BadParameters, ConflictError } = require('../../utils/coreErrors');
const { EVENTS, WEBSOCKET_MESSAGE_TYPES, SYSTEM_VARIABLE_NAMES, ERROR_MESSAGES } = require('../../utils/constants');
const { RESTORE_FOLDER, PBKDF2_ITERATIONS, DUCKDB_BACKUP_PARQUET_FILE } = require('./constants');

// a rejected archive is a rejected backup, never retried another way
const UNSAFE_BACKUP_ERRORS = ['BACKUP_CONTAINS_UNSAFE_PATHS', 'BACKUP_UNSAFE_FILE_NAME'];

/**
 * @description Decrypt an archive: current backups use PBKDF2, backups made
 * by Gladys Plus used the legacy key derivation.
 * @param {string} inputPath - The encrypted file.
 * @param {string} outputPath - The decrypted file.
 * @param {string} key - The passphrase.
 * @returns {Promise} Resolve when decrypted.
 * @example
 * await decrypt('a.tar.gz.enc', 'a.tar.gz', 'my-passphrase');
 */
async function decrypt(inputPath, outputPath, key) {
  const common = ['-d', '-pass', `pass:${key}`, '-in', inputPath, '-out', outputPath];
  const variants = [
    ['-pbkdf2', '-iter', PBKDF2_ITERATIONS],
    // Gladys Plus backups: OpenSSL default key derivation (sha256 since 1.1)
    [],
    // OpenSSL 1.0 default (md5)
    ['-md', 'md5'],
  ];
  // eslint-disable-next-line no-restricted-syntax
  for (const variant of variants) {
    try {
      // eslint-disable-next-line no-await-in-loop
      await execFile('openssl', ['enc', '-aes-256-cbc', ...variant, ...common]);
      return;
    } catch (e) {
      logger.debug(`Backup restore: decryption with [${variant.join(' ')}] failed`);
    }
  }
  throw new BadParameters('BACKUP_DECRYPTION_FAILED');
}

/**
 * @description Extract an archive in the restore folder, after checking its entries.
 * @param {string} archivePath - The tar.gz path.
 * @param {string} restoreFolder - The folder to extract into.
 * @returns {Promise<object>} Resolve with { sqliteBackupFilePath, duckDbBackupFolderPath }.
 * @example
 * await extract('a.tar.gz', '/backups/restore');
 */
async function extract(archivePath, restoreFolder) {
  try {
    const entries = await execFile('tar', ['-tzf', archivePath]);
    const hasUnsafePath = entries
      .split('\n')
      .filter(Boolean)
      .some((entry) => !isSafeArchiveEntry(entry));
    const verboseList = await execFile('tar', ['-tzvf', archivePath]);
    const hasLink = verboseList.split('\n').some((line) => line.startsWith('l') || line.startsWith('h'));
    if (hasUnsafePath || hasLink) {
      throw new Error('BACKUP_CONTAINS_UNSAFE_PATHS');
    }
    await execFile('tar', ['-xzf', archivePath, '-C', restoreFolder]);
    const items = await fse.readdir(restoreFolder);
    const sqliteName = items.find((i) => i.endsWith('.db'));
    const duckDbName = items.find((i) => i.endsWith('_parquet_folder'));
    if (!sqliteName) {
      throw new BadParameters('BACKUP_HAS_NO_DATABASE');
    }
    return {
      sqliteBackupFilePath: path.join(restoreFolder, sqliteName),
      duckDbBackupFolderPath: duckDbName ? path.join(restoreFolder, duckDbName) : null,
    };
  } catch (e) {
    if (UNSAFE_BACKUP_ERRORS.includes(e.message) || e instanceof BadParameters) {
      throw e;
    }
    // the oldest Gladys Plus backups were a gzipped SQLite file, not a tar
    logger.info(`Backup restore: not a tar archive (${e.message}), trying a gzipped SQLite file`);
    const sqliteBackupFilePath = path.join(restoreFolder, 'legacy-backup.db');
    await spawnToFile('gzip', ['-dc', archivePath], sqliteBackupFilePath);
    return { sqliteBackupFilePath, duckDbBackupFolderPath: null };
  }
}

/**
 * @description Check that a SQLite file is a Gladys database with at least a user.
 * @param {string} sqliteFilePath - The file.
 * @returns {Promise} Resolve when valid.
 * @example
 * await checkSqliteBackup('/backups/restore/gladys.db');
 */
async function checkSqliteBackup(sqliteFilePath) {
  const candidate = new sqlite3.Database(sqliteFilePath, sqlite3.OPEN_READONLY);
  const getAsync = promisify(candidate.get.bind(candidate));
  const closeAsync = promisify(candidate.close.bind(candidate));
  try {
    const row = await getAsync('SELECT id FROM t_user LIMIT 1');
    if (!row) {
      throw new BadParameters('NO_USER_FOUND_IN_BACKUP');
    }
  } catch (e) {
    if (e instanceof BadParameters) {
      throw e;
    }
    throw new BadParameters('BACKUP_IS_NOT_A_GLADYS_DATABASE');
  } finally {
    await closeAsync().catch(() => null);
  }
}

/**
 * @description Replace the databases with the extracted backup.
 * @param {string} sqliteBackupFilePath - The SQLite backup.
 * @param {string|null} duckDbBackupFolderPath - The DuckDB Parquet folder.
 * @returns {Promise} Resolve when replaced.
 * @example
 * await this.replaceDatabases('/restore/gladys.db', '/restore/gladys_parquet_folder');
 */
async function replaceDatabases(sqliteBackupFilePath, duckDbBackupFolderPath) {
  await db.sequelize.close();
  await execFile('sqlite3', [this.config.storage, `.restore '${sqliteBackupFilePath}'`]);
  logger.info('Backup restore: SQLite restored');
  if (!duckDbBackupFolderPath) {
    return;
  }
  if (db.duckDb) {
    db.duckDb.closeSync();
  }
  const duckDbFilePath = `${this.config.storage.replace('.db', '')}.duckdb`;
  await fse.remove(duckDbFilePath);
  await fse.remove(`${duckDbFilePath}.wal`);
  const duckDbInstance = await DuckDBInstance.create(duckDbFilePath);
  const connection = await duckDbInstance.connect();
  try {
    // only the data is restored, with the schema of this version of Gladys
    await connection.run(db.DUCKDB_CREATE_DEVICE_FEATURE_STATE_TABLE);
    await connection.run(
      `INSERT INTO t_device_feature_state (device_feature_id, value, created_at)
      SELECT device_feature_id, value, created_at FROM read_parquet($1)`,
      [path.join(duckDbBackupFolderPath, DUCKDB_BACKUP_PARQUET_FILE)],
    );
    logger.info('Backup restore: DuckDB restored');
  } finally {
    connection.disconnectSync();
    duckDbInstance.closeSync();
  }
}

/**
 * @description Restore an archive file, then stop Gladys so it restarts on the
 * restored databases. The archive is checked fully before anything is replaced.
 * @param {string} archivePath - The archive (.tar.gz or .tar.gz.enc).
 * @param {object} [options] - Options.
 * @param {string} [options.encryptionKey] - Passphrase, defaults to the saved one.
 * @returns {Promise} Resolve when restored (Gladys then shuts down).
 * @example
 * await gladys.backup.restoreFile('/backups/archives/gladys-backup-2026-12-12-030512.tar.gz');
 */
async function restoreFile(archivePath, { encryptionKey } = {}) {
  if (this.restoreInProgress || this.backupInProgress) {
    throw new ConflictError(ERROR_MESSAGES.BACKUP_ALREADY_IN_PROGRESS);
  }
  this.restoreInProgress = true;
  this.event.emit(EVENTS.WEBSOCKET.SEND_ALL, { type: WEBSOCKET_MESSAGE_TYPES.BACKUP.RESTORE_STARTED, payload: {} });
  const restoreFolder = path.resolve(this.config.backupsFolder, RESTORE_FOLDER);
  let databasesTouched = false;
  try {
    await fse.ensureDir(restoreFolder);
    await fse.emptyDir(restoreFolder);
    let tarPath = archivePath;
    if (archivePath.endsWith('.enc')) {
      const key = encryptionKey || (await this.variable.getValue(SYSTEM_VARIABLE_NAMES.BACKUP_ENCRYPTION_KEY));
      if (!key) {
        throw new BadParameters('BACKUP_ENCRYPTION_KEY_REQUIRED');
      }
      tarPath = path.join(restoreFolder, 'backup.tar.gz');
      await decrypt(archivePath, tarPath, key);
    }
    const extractFolder = path.join(restoreFolder, 'extracted');
    await fse.ensureDir(extractFolder);
    const { sqliteBackupFilePath, duckDbBackupFolderPath } = await extract(tarPath, extractFolder);
    await checkSqliteBackup(sqliteBackupFilePath);
    logger.info('Backup restore: backup is valid, replacing the databases');
    databasesTouched = true;
    await this.replaceDatabases(sqliteBackupFilePath, duckDbBackupFolderPath);
  } catch (e) {
    logger.error('Backup restore failed', e);
    this.restoreInProgress = false;
    this.event.emit(EVENTS.WEBSOCKET.SEND_ALL, {
      type: WEBSOCKET_MESSAGE_TYPES.BACKUP.RESTORE_FAILED,
      payload: { error: e.message },
    });
    if (databasesTouched) {
      // the database connections are closed: only a restart brings Gladys back
      await this.system.shutdown();
    }
    throw e;
  } finally {
    await fse.remove(restoreFolder).catch(() => null);
  }
  logger.info('Backup restore: done, restarting Gladys');
  // resolved before the shutdown, so the HTTP response gets out
  setTimeout(() => this.system.shutdown(), 1000);
}

/**
 * @description Restore one of the local backups.
 * @param {string} name - The backup name.
 * @param {object} [options] - Options, see restoreFile.
 * @returns {Promise} Resolve when restored.
 * @example
 * await gladys.backup.restore('gladys-backup-2026-12-12-030512.tar.gz');
 */
async function restore(name, options) {
  const filePath = await this.getFilePath(name);
  return this.restoreFile(filePath, options);
}

module.exports = {
  restore,
  restoreFile,
  replaceDatabases,
  decrypt,
  extract,
  checkSqliteBackup,
};
