const fs = require('fs');
const { expect } = require('chai');
const sinon = require('sinon').createSandbox();
const db = require('../../../models');
const { authenticatedRequest, nonAdminRequest, NON_ADMIN_USER_ID, request } = require('../request.test');
const { USER_ROLE } = require('../../../utils/constants');

const { fake } = sinon;

describe('Backup API', () => {
  let gladys;

  beforeEach(() => {
    // @ts-ignore
    gladys = global.TEST_GLADYS_INSTANCE;
  });

  afterEach(() => {
    sinon.restore();
  });

  it('should list backups', async () => {
    sinon.replace(gladys.backup, 'list', fake.resolves([{ name: 'gladys-backup-1.tar.gz' }]));
    const res = await authenticatedRequest.get('/api/v1/backup').expect(200);
    expect(res.body).to.deep.equal([{ name: 'gladys-backup-1.tar.gz' }]);
  });

  it('should refuse a non-admin user', async () => {
    await db.User.create({
      id: NON_ADMIN_USER_ID,
      firstname: 'Pepper',
      lastname: 'Potts',
      selector: 'pepper-habitant',
      email: 'pepper-habitant@pots.com',
      password: 'mysuperpassword',
      role: USER_ROLE.HABITANT,
      language: 'en',
      birthdate: '1990-12-12',
    });
    await nonAdminRequest.get('/api/v1/backup').expect(403);
  });

  it('should refuse an unauthenticated request once the instance is configured', async () => {
    await request
      .post('/api/v1/backup/upload/restore')
      .set('Content-Type', 'application/octet-stream')
      .send(Buffer.from('archive'))
      .expect(401);
  });

  it('should create a backup', async () => {
    sinon.replace(gladys.backup, 'create', fake.resolves({ name: 'gladys-backup-1.tar.gz' }));
    const res = await authenticatedRequest.post('/api/v1/backup').expect(200);
    expect(res.body.name).to.equal('gladys-backup-1.tar.gz');
  });

  it('should get and save settings', async () => {
    sinon.replace(gladys.backup, 'getSettings', fake.resolves({ enabled: true }));
    sinon.replace(gladys.backup, 'saveSettings', fake.resolves({ enabled: false }));
    await authenticatedRequest.get('/api/v1/backup/settings').expect(200);
    const res = await authenticatedRequest
      .post('/api/v1/backup/settings')
      .send({ enabled: false })
      .expect(200);
    expect(res.body).to.deep.equal({ enabled: false });
    sinon.assert.calledWith(gladys.backup.saveSettings, { enabled: false });
  });

  it('should restore a backup with a passphrase', async () => {
    sinon.replace(gladys.backup, 'restore', fake.resolves(null));
    await authenticatedRequest
      .post('/api/v1/backup/gladys-backup-1.tar.gz.enc/restore')
      .send({ encryption_key: 'my long passphrase' })
      .expect(200);
    sinon.assert.calledWith(gladys.backup.restore, 'gladys-backup-1.tar.gz.enc', {
      encryptionKey: 'my long passphrase',
    });
  });

  it('should return 404 for an unknown backup', async () => {
    await authenticatedRequest.get('/api/v1/backup/gladys-backup-unknown.tar.gz/download').expect(404);
    await authenticatedRequest.delete('/api/v1/backup/gladys-backup-unknown.tar.gz').expect(404);
  });

  it('should stream an uploaded archive to restoreFile', async () => {
    let uploaded;
    sinon.replace(
      gladys.backup,
      'restoreFile',
      fake(async (filePath, options) => {
        uploaded = { content: fs.readFileSync(filePath, 'utf8'), filePath, options };
      }),
    );
    await authenticatedRequest
      .post('/api/v1/backup/upload/restore?encrypted=true')
      .set('Content-Type', 'application/octet-stream')
      .set('X-Backup-Encryption-Key', 'my long passphrase')
      .send(Buffer.from('archive-content'))
      .expect(200);
    expect(uploaded.content).to.equal('archive-content');
    expect(uploaded.filePath).to.match(/upload\.tar\.gz\.enc$/);
    expect(uploaded.options).to.deep.equal({ encryptionKey: 'my long passphrase' });
  });
});
