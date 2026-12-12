const { expect } = require('chai');
const path = require('path');
const os = require('os');
const fse = require('fs-extra');
const Backup = require('../../../lib/backup');
const { isBackupArchiveName } = require('../../../lib/backup/backup.list');
const { NotFoundError } = require('../../../utils/coreErrors');

describe('backup.list', () => {
  let backupsFolder;
  let backup;
  let archives;

  const writeBackup = async (name, date) => {
    const filePath = path.join(archives, name);
    await fse.writeFile(filePath, 'content');
    await fse.utimes(filePath, date, date);
  };

  beforeEach(async () => {
    backupsFolder = await fse.mkdtemp(path.join(os.tmpdir(), 'gladys-backup-test-'));
    const job = { wrapper: (type, func) => func };
    backup = new Backup({ backupsFolder }, {}, {}, job, {}, {});
    archives = backup.getArchivesFolder();
    await fse.ensureDir(archives);
    await writeBackup('gladys-backup-2026-12-10-030000.tar.gz', new Date('2026-12-10T03:00:00Z'));
    await writeBackup('gladys-backup-2026-12-11-030000.tar.gz.enc', new Date('2026-12-11T03:00:00Z'));
    await writeBackup('gladys-backup-2026-12-12-030000.tar.gz', new Date('2026-12-12T03:00:00Z'));
    await fse.writeFile(path.join(archives, 'notes.txt'), 'not a backup');
  });

  afterEach(async () => {
    await fse.remove(backupsFolder);
  });

  it('should recognize backup names', () => {
    expect(isBackupArchiveName('gladys-backup-2026-12-12-030000.tar.gz')).to.equal(true);
    expect(isBackupArchiveName('gladys-db-backup-2026-8-25-5-18-54.tar.gz.enc')).to.equal(true);
    expect(isBackupArchiveName('gladys-backup-x.db')).to.equal(false);
    expect(isBackupArchiveName('../gladys-backup.tar.gz')).to.equal(false);
    expect(isBackupArchiveName("gladys-backup-';rm.tar.gz")).to.equal(false);
  });

  it('should list backups, most recent first', async () => {
    const backups = await backup.list();
    expect(backups.map((b) => b.name)).to.deep.equal([
      'gladys-backup-2026-12-12-030000.tar.gz',
      'gladys-backup-2026-12-11-030000.tar.gz.enc',
      'gladys-backup-2026-12-10-030000.tar.gz',
    ]);
    expect(backups[1]).to.include({ encrypted: true, size: 7 });
  });

  it('should prune beyond the retention count', async () => {
    const deleted = await backup.prune(1);
    expect(deleted).to.have.lengthOf(2);
    expect((await backup.list()).map((b) => b.name)).to.deep.equal(['gladys-backup-2026-12-12-030000.tar.gz']);
  });

  it('should delete a backup', async () => {
    await backup.remove('gladys-backup-2026-12-10-030000.tar.gz');
    expect(await backup.list()).to.have.lengthOf(2);
  });

  it('should refuse unknown or unsafe names', async () => {
    await Promise.all(
      ['gladys-backup-2020-01-01-000000.tar.gz', '../../etc/passwd', 'notes.txt'].map(async (name) => {
        let error;
        try {
          await backup.getFilePath(name);
        } catch (e) {
          error = e;
        }
        expect(error, name).to.be.instanceOf(NotFoundError);
      }),
    );
  });
});
