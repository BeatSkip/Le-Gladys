const { Op } = require('sequelize');
const db = require('../models');
const logger = require('../utils/logger');

// Gladys Plus is removed from this fork: its variables (gateway keys, refresh
// token, backup key and health, Alexa/Google Home link flags, payment lock)
// have no reader anymore. The backup key is kept under the local backup
// passphrase when none is set, so the former Plus backups can be restored.
module.exports = {
  up: async () => {
    const plusBackupKey = await db.Variable.findOne({
      where: { name: 'GLADYS_GATEWAY_BACKUP_KEY', service_id: null, user_id: null },
    });
    if (plusBackupKey && plusBackupKey.value) {
      const localKey = await db.Variable.findOne({
        where: { name: 'BACKUP_ENCRYPTION_KEY', service_id: null, user_id: null },
      });
      if (!localKey) {
        await db.Variable.create({ name: 'BACKUP_ENCRYPTION_KEY', value: plusBackupKey.value });
        logger.info('Gladys Plus backup key kept as the local backup passphrase.');
      }
    }
    const deleted = await db.Variable.destroy({
      where: { name: { [Op.like]: 'GLADYS_GATEWAY_%' } },
    });
    if (deleted > 0) {
      logger.info(`${deleted} Gladys Plus variable(s) removed.`);
    }
  },

  down: async () => {},
};
