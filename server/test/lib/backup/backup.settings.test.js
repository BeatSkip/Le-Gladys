const { expect } = require('chai');
const sinon = require('sinon').createSandbox();

const { fake, assert } = sinon;
const Backup = require('../../../lib/backup');
const { SYSTEM_VARIABLE_NAMES } = require('../../../utils/constants');
const { BadParameters } = require('../../../utils/coreErrors');

const buildBackup = (values = {}) => {
  const variable = {
    getValue: fake((name) => Promise.resolve(values[name] === undefined ? null : values[name])),
    setValue: fake((name, value) => {
      values[name] = value;
      return Promise.resolve();
    }),
    destroy: fake((name) => {
      delete values[name];
      return Promise.resolve();
    }),
  };
  const job = { wrapper: (type, func) => func, updateProgress: fake.resolves(null) };
  return { backup: new Backup({ backupsFolder: '/tmp/gladys-backups' }, {}, variable, job, {}, {}), variable };
};

describe('backup.settings', () => {
  it('should return defaults', async () => {
    const { backup } = buildBackup();
    const settings = await backup.getSettings();
    expect(settings).to.include({
      enabled: true,
      retention_count: 7,
      encrypted: false,
      last_success_at: null,
      last_error: null,
    });
    expect(settings).to.not.have.property('encryption_key');
  });

  it('should return saved values without the key', async () => {
    const { backup } = buildBackup({
      [SYSTEM_VARIABLE_NAMES.BACKUP_SCHEDULE_ENABLED]: 'false',
      [SYSTEM_VARIABLE_NAMES.BACKUP_RETENTION_COUNT]: '14',
      [SYSTEM_VARIABLE_NAMES.BACKUP_ENCRYPTION_KEY]: 'super-secret-passphrase',
    });
    const settings = await backup.getSettings();
    expect(settings).to.include({ enabled: false, retention_count: 14, encrypted: true });
    expect(JSON.stringify(settings)).to.not.include('super-secret-passphrase');
  });

  it('should save settings', async () => {
    const { backup, variable } = buildBackup();
    const settings = await backup.saveSettings({
      enabled: false,
      retention_count: 30,
      encryption_key: 'a-long-passphrase',
    });
    expect(settings).to.include({ enabled: false, retention_count: 30, encrypted: true });
    assert.calledWith(variable.setValue, SYSTEM_VARIABLE_NAMES.BACKUP_ENCRYPTION_KEY, 'a-long-passphrase');
  });

  it('should keep the key when null and remove it when empty', async () => {
    const { backup } = buildBackup({ [SYSTEM_VARIABLE_NAMES.BACKUP_ENCRYPTION_KEY]: 'a-long-passphrase' });
    expect((await backup.saveSettings({ encryption_key: null })).encrypted).to.equal(true);
    expect((await backup.saveSettings({ encryption_key: '' })).encrypted).to.equal(false);
  });

  it('should reject invalid values', async () => {
    const { backup } = buildBackup();
    await Promise.all(
      [{ enabled: 'yes' }, { retention_count: 0 }, { retention_count: 1.5 }, { encryption_key: 'short' }].map(
        async (settings) => {
          let error;
          try {
            await backup.saveSettings(settings);
          } catch (e) {
            error = e;
          }
          expect(error, JSON.stringify(settings)).to.be.instanceOf(BadParameters);
        },
      ),
    );
  });
});
