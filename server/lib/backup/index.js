const { JOB_TYPES } = require('../../utils/constants');
const { getSettings, saveSettings } = require('./backup.settings');
const { getArchivesFolder, list, getFilePath, remove, prune } = require('./backup.list');
const { create, updateProgress } = require('./backup.create');
const { restore, restoreFile, replaceDatabases } = require('./backup.restore');
const { init, notifyAdmins, runScheduledBackup } = require('./backup.init');

/**
 * @description Local backups, kept in config.backupsFolder.
 * @param {object} config - Gladys config.
 * @param {object} event - Event manager.
 * @param {object} variable - Variable manager.
 * @param {object} job - Job manager.
 * @param {object} scheduler - Scheduler.
 * @param {object} system - System manager.
 * @param {object} user - User manager.
 * @param {object} message - Message manager.
 * @param {object} brain - Brain.
 * @example
 * const backup = new Backup(config, event, variable, job, scheduler, system, user, message, brain);
 */
const Backup = function Backup(config, event, variable, job, scheduler, system, user, message, brain) {
  this.config = config;
  this.event = event;
  this.variable = variable;
  this.job = job;
  this.scheduler = scheduler;
  this.system = system;
  this.user = user;
  this.message = message;
  this.brain = brain;
  this.backupInProgress = false;
  this.restoreInProgress = false;
  this.scheduledJob = null;
  this.create = this.job.wrapper(JOB_TYPES.BACKUP, create.bind(this));
};

Backup.prototype.getSettings = getSettings;
Backup.prototype.saveSettings = saveSettings;
Backup.prototype.getArchivesFolder = getArchivesFolder;
Backup.prototype.list = list;
Backup.prototype.getFilePath = getFilePath;
Backup.prototype.remove = remove;
Backup.prototype.prune = prune;
Backup.prototype.updateProgress = updateProgress;
Backup.prototype.restore = restore;
Backup.prototype.restoreFile = restoreFile;
Backup.prototype.replaceDatabases = replaceDatabases;
Backup.prototype.init = init;
Backup.prototype.notifyAdmins = notifyAdmins;
Backup.prototype.runScheduledBackup = runScheduledBackup;

module.exports = Backup;
