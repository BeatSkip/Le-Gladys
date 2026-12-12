const ARCHIVES_FOLDER = 'archives';
const WORK_FOLDER = 'work';
const RESTORE_FOLDER = 'restore';
const BACKUP_NAME_BASE = 'gladys-backup';
// a former Gladys Plus backup downloaded from the Plus dashboard
const LEGACY_BACKUP_NAME_BASE = 'gladys-db-backup';
const DEFAULT_RETENTION_COUNT = 7;
const MAX_RETENTION_COUNT = 365;
const MIN_ENCRYPTION_KEY_LENGTH = 12;
// `EXPORT DATABASE` writes one Parquet file per table, named after the table
const DUCKDB_BACKUP_PARQUET_FILE = 't_device_feature_state.parquet';
const PBKDF2_ITERATIONS = '100000';

module.exports = {
  ARCHIVES_FOLDER,
  WORK_FOLDER,
  RESTORE_FOLDER,
  BACKUP_NAME_BASE,
  LEGACY_BACKUP_NAME_BASE,
  DEFAULT_RETENTION_COUNT,
  MAX_RETENTION_COUNT,
  MIN_ENCRYPTION_KEY_LENGTH,
  DUCKDB_BACKUP_PARQUET_FILE,
  PBKDF2_ITERATIONS,
};
