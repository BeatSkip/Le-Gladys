const { expect } = require('chai');
const { Op } = require('sequelize');

const db = require('../../models');

const migration = require('../../migrations/20261212000000-remove-gladys-plus-variables');

const findVariable = (name) => db.Variable.findOne({ where: { name, service_id: null, user_id: null } });

describe('migration 20261212000000-remove-gladys-plus-variables', () => {
  it('should remove every Gladys Plus variable and keep the backup key', async () => {
    await db.Variable.create({ name: 'GLADYS_GATEWAY_BACKUP_KEY', value: 'plus-backup-key' });
    await db.Variable.create({ name: 'GLADYS_GATEWAY_REFRESH_TOKEN', value: 'token' });

    await migration.up();

    const left = await db.Variable.count({ where: { name: { [Op.like]: 'GLADYS_GATEWAY_%' } } });
    expect(left).to.equal(0);
    expect((await findVariable('BACKUP_ENCRYPTION_KEY')).value).to.equal('plus-backup-key');
  });

  it('should not overwrite an existing local passphrase', async () => {
    await db.Variable.create({ name: 'BACKUP_ENCRYPTION_KEY', value: 'local-key' });
    await db.Variable.create({ name: 'GLADYS_GATEWAY_BACKUP_KEY', value: 'plus-backup-key' });

    await migration.up();

    expect((await findVariable('BACKUP_ENCRYPTION_KEY')).value).to.equal('local-key');
  });

  it('should be idempotent and have an empty down migration', async () => {
    await migration.up();
    await migration.up();
    await migration.down();
  });
});
