const { expect } = require('chai');
const path = require('path');
const os = require('os');
const fse = require('fs-extra');
const sinon = require('sinon').createSandbox();

const { fake, assert } = sinon;
const proxyquire = require('proxyquire').noCallThru();
const { SYSTEM_VARIABLE_NAMES, JOB_TYPES } = require('../../../utils/constants');
const { ConflictError } = require('../../../utils/coreErrors');

describe('backup.create', () => {
  let backupsFolder;
  let execFile;
  let db;
  let values;
  let variable;
  let job;

  const buildBackup = () => {
    const create = proxyquire('../../../lib/backup/backup.create', {
      '../../models': db,
      '../../utils/childProcess': { execFile },
    });
    const Backup = proxyquire('../../../lib/backup', { './backup.create': create });
    return new Backup({ backupsFolder, storage: '/var/lib/gladys/gladys.db' }, {}, variable, job, {}, {});
  };

  beforeEach(async () => {
    backupsFolder = await fse.mkdtemp(path.join(os.tmpdir(), 'gladys-backup-create-'));
    values = {};
    variable = {
      getValue: fake((name) => Promise.resolve(values[name] === undefined ? null : values[name])),
      setValue: fake((name, value) => {
        values[name] = value;
        return Promise.resolve();
      }),
      destroy: fake.resolves(null),
    };
    job = {
      wrapper: fake((type, func) => (...args) => func(...args, 'job-id')),
      updateProgress: fake.resolves(null),
    };
    const backupInstance = { allAsync: fake.resolves([]), close: fake.resolves(null) };
    db = {
      sequelize: { transaction: fake((options, func) => func()) },
      duckDbRunWithReducedMemoryLimit: fake((func) => func()),
      duckDbCreateBackupInstance: fake.resolves(backupInstance),
      backupInstance,
    };
    // tar and openssl write their output file
    execFile = fake(async (file, args) => {
      if (file === 'tar') {
        await fse.writeFile(args[1], 'tar-content');
      }
      if (file === 'openssl') {
        await fse.writeFile(args[args.indexOf('-out') + 1], 'encrypted-content');
      }
      return '';
    });
  });

  afterEach(async () => {
    await fse.remove(backupsFolder);
  });

  it('should create a plain backup and record the success', async () => {
    const backup = buildBackup();
    assert.calledWith(job.wrapper, JOB_TYPES.BACKUP);
    const result = await backup.create();
    expect(result.name).to.match(/^gladys-backup-\d{4}-\d{2}-\d{2}-\d{6}\.tar\.gz$/);
    expect(result.encrypted).to.equal(false);
    assert.calledWith(execFile.firstCall, 'sqlite3');
    expect(execFile.firstCall.args[1][1]).to.match(/^\.backup '.*\.db'$/);
    expect(db.backupInstance.allAsync.firstCall.args[0]).to.include('EXPORT DATABASE');
    assert.calledOnce(db.backupInstance.close);
    expect(execFile.getCalls().some((c) => c.args[0] === 'openssl')).to.equal(false);
    expect((await backup.list()).map((b) => b.name)).to.deep.equal([result.name]);
    expect(values[SYSTEM_VARIABLE_NAMES.BACKUP_LAST_SUCCESS_AT]).to.be.a('string');
    assert.calledWith(job.updateProgress, 'job-id', 100);
    // the work folder is cleaned
    expect(await fse.pathExists(path.join(backupsFolder, 'work'))).to.equal(false);
  });

  it('should encrypt with pbkdf2 when a key is set', async () => {
    values[SYSTEM_VARIABLE_NAMES.BACKUP_ENCRYPTION_KEY] = 'my long passphrase';
    const backup = buildBackup();
    const result = await backup.create();
    expect(result.name).to.match(/\.tar\.gz\.enc$/);
    const opensslCall = execFile.getCalls().find((c) => c.args[0] === 'openssl');
    expect(opensslCall.args[1]).to.include('-pbkdf2');
    expect(opensslCall.args[1]).to.include('pass:my long passphrase');
  });

  it('should prune old backups', async () => {
    values[SYSTEM_VARIABLE_NAMES.BACKUP_RETENTION_COUNT] = '1';
    const backup = buildBackup();
    await fse.ensureDir(backup.getArchivesFolder());
    const old = path.join(backup.getArchivesFolder(), 'gladys-backup-2020-01-01-000000.tar.gz');
    await fse.writeFile(old, 'old');
    await fse.utimes(old, new Date('2020-01-01'), new Date('2020-01-01'));
    await backup.create();
    expect(await fse.pathExists(old)).to.equal(false);
    expect(await backup.list()).to.have.lengthOf(1);
  });

  it('should record the error and rethrow', async () => {
    execFile = fake((file) => (file === 'tar' ? Promise.reject(new Error('tar: not found')) : Promise.resolve('')));
    const backup = buildBackup();
    let error;
    try {
      await backup.create();
    } catch (e) {
      error = e;
    }
    expect(error.message).to.equal('tar: not found');
    expect(values[SYSTEM_VARIABLE_NAMES.BACKUP_LAST_ERROR]).to.equal('tar: not found');
    expect(backup.backupInProgress).to.equal(false);
  });

  it('should refuse a second backup at the same time', async () => {
    const backup = buildBackup();
    const first = backup.create();
    let error;
    try {
      await backup.create();
    } catch (e) {
      error = e;
    }
    await first;
    expect(error).to.be.instanceOf(ConflictError);
  });
});
