const fs = require('fs');
const path = require('path');
const fse = require('fs-extra');
const { pipeline } = require('stream/promises');
const asyncMiddleware = require('../middlewares/asyncMiddleware');
const { BadParameters } = require('../../utils/coreErrors');
const { RESTORE_FOLDER } = require('../../lib/backup/constants');

// a backup holds the whole history of the house: bounded generously
const MAX_UPLOAD_SIZE_IN_BYTES = 20 * 1024 * 1024 * 1024;

module.exports = function BackupController(gladys) {
  /**
   * @api {get} /api/v1/backup list
   * @apiName list
   * @apiGroup Backup
   */
  async function list(req, res) {
    res.json(await gladys.backup.list());
  }

  /**
   * @api {post} /api/v1/backup create
   * @apiName create
   * @apiGroup Backup
   */
  async function create(req, res) {
    res.json(await gladys.backup.create());
  }

  /**
   * @api {get} /api/v1/backup/settings getSettings
   * @apiName getSettings
   * @apiGroup Backup
   */
  async function getSettings(req, res) {
    res.json(await gladys.backup.getSettings());
  }

  /**
   * @api {post} /api/v1/backup/settings saveSettings
   * @apiName saveSettings
   * @apiGroup Backup
   */
  async function saveSettings(req, res) {
    res.json(await gladys.backup.saveSettings(req.body));
  }

  /**
   * @api {get} /api/v1/backup/:name/download download
   * @apiName download
   * @apiGroup Backup
   */
  async function download(req, res) {
    const filePath = await gladys.backup.getFilePath(req.params.name);
    res.download(filePath, req.params.name);
  }

  /**
   * @api {delete} /api/v1/backup/:name remove
   * @apiName remove
   * @apiGroup Backup
   */
  async function remove(req, res) {
    await gladys.backup.remove(req.params.name);
    res.json({ success: true });
  }

  /**
   * @api {post} /api/v1/backup/:name/restore restore
   * @apiName restore
   * @apiGroup Backup
   * @apiBody {string} [encryption_key] Passphrase, when not the saved one.
   */
  async function restore(req, res) {
    const encryptionKey = req.body && req.body.encryption_key;
    await gladys.backup.restore(req.params.name, { encryptionKey });
    res.json({ success: true });
  }

  /**
   * @api {post} /api/v1/backup/upload/restore restoreUpload
   * @apiName restoreUpload
   * @apiGroup Backup
   * @apiDescription The raw archive is the body (application/octet-stream).
   * Allowed before the first signup, to restore an instance on a new host.
   * @apiQuery {boolean} [encrypted] The archive is encrypted.
   * @apiHeader {string} [X-Backup-Encryption-Key] Passphrase of an encrypted archive.
   */
  async function restoreUpload(req, res) {
    const contentLength = parseInt(req.headers['content-length'], 10);
    if (Number.isInteger(contentLength) && contentLength > MAX_UPLOAD_SIZE_IN_BYTES) {
      throw new BadParameters('BACKUP_TOO_LARGE');
    }
    const encrypted = req.query.encrypted === 'true';
    const uploadFolder = path.resolve(gladys.config.backupsFolder, `${RESTORE_FOLDER}-upload`);
    await fse.ensureDir(uploadFolder);
    await fse.emptyDir(uploadFolder);
    const uploadPath = path.join(uploadFolder, encrypted ? 'upload.tar.gz.enc' : 'upload.tar.gz');
    try {
      await pipeline(req, fs.createWriteStream(uploadPath));
      const { size } = await fse.stat(uploadPath);
      if (size === 0) {
        throw new BadParameters('BACKUP_EMPTY');
      }
      await gladys.backup.restoreFile(uploadPath, { encryptionKey: req.headers['x-backup-encryption-key'] });
    } finally {
      await fse.remove(uploadFolder).catch(() => null);
    }
    res.json({ success: true });
  }

  return Object.freeze({
    list: asyncMiddleware(list),
    create: asyncMiddleware(create),
    getSettings: asyncMiddleware(getSettings),
    saveSettings: asyncMiddleware(saveSettings),
    download: asyncMiddleware(download),
    remove: asyncMiddleware(remove),
    restore: asyncMiddleware(restore),
    restoreUpload: asyncMiddleware(restoreUpload),
  });
};
