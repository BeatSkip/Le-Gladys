const { expect } = require('chai');
const path = require('path');
const os = require('os');
const fse = require('fs-extra');
const sinon = require('sinon').createSandbox();

const { fake, assert, useFakeTimers } = sinon;
const proxyquire = require('proxyquire').noCallThru();
const { EVENTS, SYSTEM_VARIABLE_NAMES, WEBSOCKET_MESSAGE_TYPES } = require('../../../utils/constants');
const { BadParameters, NotFoundError } = require('../../../utils/coreErrors');

describe('backup.restore', () => {
  let backupsFolder;
  let execFile;
  let spawnToFile;
  let tarEntries;
  let userRow;
  let connection;
  let db;
  let values;
  let event;
  let system;
  let clock;

  const buildBackup = () => {
    const sqlite3 = {
      OPEN_READONLY: 1,
      Database: function Database() {
        this.get = (query, cb) => cb(null, userRow);
        this.close = (cb) => cb(null);
      },
    };
    const restore = proxyquire('../../../lib/backup/backup.restore', {
      '../../models': db,
      '../../utils/childProcess': { execFile, spawnToFile },
      sqlite3,
      '@duckdb/node-api': {
        DuckDBInstance: { create: fake.resolves({ connect: fake.resolves(connection), closeSync: fake() }) },
      },
    });
    const Backup = proxyquire('../../../lib/backup', { './backup.restore': restore });
    const variable = {
      getValue: fake((name) => Promise.resolve(values[name] === undefined ? null : values[name])),
    };
    const job = { wrapper: (type, func) => func };
    return new Backup({ backupsFolder, storage: '/var/lib/gladys/gladys.db' }, event, variable, job, {}, system);
  };

  const writeArchive = async (backup, name) => {
    await fse.ensureDir(backup.getArchivesFolder());
    await fse.writeFile(path.join(backup.getArchivesFolder(), name), 'archive');
  };

  beforeEach(async () => {
    clock = useFakeTimers({ toFake: ['setTimeout'] });
    backupsFolder = await fse.mkdtemp(path.join(os.tmpdir(), 'gladys-backup-restore-'));
    values = {};
    userRow = { id: 'user-id' };
    tarEntries = 'gladys-backup-1.db\ngladys-backup-1_parquet_folder/\ngladys-backup-1_parquet_folder/t.parquet\n';
    connection = { run: fake.resolves(null), disconnectSync: fake() };
    db = {
      sequelize: { close: fake.resolves(null) },
      duckDb: { closeSync: fake() },
      DUCKDB_CREATE_DEVICE_FEATURE_STATE_TABLE: 'CREATE TABLE t_device_feature_state',
    };
    event = { emit: fake() };
    system = { shutdown: fake.resolves(null) };
    spawnToFile = fake.resolves(null);
    execFile = fake(async (file, args) => {
      if (file === 'tar' && args[0] === '-tzf') {
        return tarEntries;
      }
      if (file === 'tar' && args[0] === '-tzvf') {
        return tarEntries
          .split('\n')
          .map((e) => `-rw-r--r-- 0/0 1 2026-12-12 03:00 ${e}`)
          .join('\n');
      }
      if (file === 'tar' && args[0] === '-xzf') {
        const folder = args[3];
        await fse.writeFile(path.join(folder, 'gladys-backup-1.db'), 'db');
        await fse.ensureDir(path.join(folder, 'gladys-backup-1_parquet_folder'));
      }
      if (file === 'openssl') {
        await fse.writeFile(args[args.indexOf('-out') + 1], 'tar');
      }
      return '';
    });
  });

  afterEach(async () => {
    clock.restore();
    await fse.remove(backupsFolder);
  });

  it('should restore a plain backup and shut down', async () => {
    const backup = buildBackup();
    await writeArchive(backup, 'gladys-backup-1.tar.gz');
    await backup.restore('gladys-backup-1.tar.gz');
    const sqliteRestore = execFile.getCalls().find((c) => c.args[0] === 'sqlite3');
    expect(sqliteRestore.args[1][0]).to.equal('/var/lib/gladys/gladys.db');
    expect(sqliteRestore.args[1][1]).to.match(/^\.restore '.*gladys-backup-1\.db'$/);
    assert.calledOnce(db.sequelize.close);
    expect(connection.run.secondCall.args[0]).to.include('read_parquet($1)');
    expect(connection.run.secondCall.args[1][0]).to.match(/t_device_feature_state\.parquet$/);
    assert.calledWithMatch(event.emit, EVENTS.WEBSOCKET.SEND_ALL, {
      type: WEBSOCKET_MESSAGE_TYPES.BACKUP.RESTORE_STARTED,
    });
    clock.tick(1000);
    assert.calledOnce(system.shutdown);
    expect(await fse.pathExists(path.join(backupsFolder, 'restore'))).to.equal(false);
  });

  it('should decrypt with the saved key', async () => {
    values[SYSTEM_VARIABLE_NAMES.BACKUP_ENCRYPTION_KEY] = 'my long passphrase';
    const backup = buildBackup();
    await writeArchive(backup, 'gladys-backup-1.tar.gz.enc');
    await backup.restore('gladys-backup-1.tar.gz.enc');
    const opensslCall = execFile.getCalls().find((c) => c.args[0] === 'openssl');
    expect(opensslCall.args[1]).to.include('-pbkdf2');
    expect(opensslCall.args[1]).to.include('pass:my long passphrase');
  });

  it('should fall back to the legacy key derivation of Gladys Plus backups', async () => {
    const realExecFile = execFile;
    execFile = fake((file, args) =>
      file === 'openssl' && args.includes('-pbkdf2') ? Promise.reject(new Error('bad decrypt')) : realExecFile(file, args),
    );
    const legacyBackup = buildBackup();
    await writeArchive(legacyBackup, 'gladys-db-backup-2026-8-25-5-18-54.tar.gz.enc');
    await legacyBackup.restore('gladys-db-backup-2026-8-25-5-18-54.tar.gz.enc', { encryptionKey: 'plus key' });
    const opensslCalls = execFile.getCalls().filter((c) => c.args[0] === 'openssl');
    expect(opensslCalls).to.have.lengthOf(2);
    expect(opensslCalls[1].args[1]).to.not.include('-pbkdf2');
  });

  it('should require a key for an encrypted backup', async () => {
    const backup = buildBackup();
    await writeArchive(backup, 'gladys-backup-1.tar.gz.enc');
    let error;
    try {
      await backup.restore('gladys-backup-1.tar.gz.enc');
    } catch (e) {
      error = e;
    }
    expect(error).to.be.instanceOf(BadParameters);
    expect(error.message).to.equal('BACKUP_ENCRYPTION_KEY_REQUIRED');
    assert.notCalled(db.sequelize.close);
    assert.notCalled(system.shutdown);
    expect(backup.restoreInProgress).to.equal(false);
  });

  it('should reject an archive with unsafe paths without touching the databases', async () => {
    tarEntries = '../../etc/passwd\n';
    const backup = buildBackup();
    await writeArchive(backup, 'gladys-backup-1.tar.gz');
    let error;
    try {
      await backup.restore('gladys-backup-1.tar.gz');
    } catch (e) {
      error = e;
    }
    expect(error.message).to.equal('BACKUP_CONTAINS_UNSAFE_PATHS');
    assert.notCalled(db.sequelize.close);
    assert.calledWithMatch(event.emit, EVENTS.WEBSOCKET.SEND_ALL, {
      type: WEBSOCKET_MESSAGE_TYPES.BACKUP.RESTORE_FAILED,
    });
  });

  it('should reject a database without user', async () => {
    userRow = undefined;
    const backup = buildBackup();
    await writeArchive(backup, 'gladys-backup-1.tar.gz');
    let error;
    try {
      await backup.restore('gladys-backup-1.tar.gz');
    } catch (e) {
      error = e;
    }
    expect(error.message).to.equal('NO_USER_FOUND_IN_BACKUP');
    assert.notCalled(db.sequelize.close);
  });

  it('should restore a gzipped SQLite file (oldest Gladys Plus format)', async () => {
    const realExecFile = execFile;
    execFile = fake((file, args) =>
      file === 'tar' ? Promise.reject(new Error('not in gzip format')) : realExecFile(file, args),
    );
    spawnToFile = fake(async (file, args, out) => fse.writeFile(out, 'db'));
    const backup = buildBackup();
    await writeArchive(backup, 'gladys-db-backup-2022-1-1.tar.gz');
    await backup.restore('gladys-db-backup-2022-1-1.tar.gz');
    assert.calledWith(spawnToFile, 'gzip');
    // no DuckDB data in this format
    assert.notCalled(connection.run);
  });

  it('should throw on an unknown backup', async () => {
    const backup = buildBackup();
    let error;
    try {
      await backup.restore('gladys-backup-unknown.tar.gz');
    } catch (e) {
      error = e;
    }
    expect(error).to.be.instanceOf(NotFoundError);
  });
});

