const { expect } = require('chai');
const sinon = require('sinon').createSandbox();

const { fake, assert } = sinon;
const Backup = require('../../../lib/backup');

describe('backup.init', () => {
  const build = (settings) => {
    const scheduledJob = { cancel: fake() };
    const scheduler = { scheduleJob: fake.returns(scheduledJob) };
    const job = { wrapper: (type, func) => func };
    const user = { getByRole: fake.resolves([{ selector: 'tony', language: 'en' }]) };
    const message = { sendSystemMessage: fake.resolves(null) };
    const brain = { getReply: fake.returns('text') };
    const backup = new Backup({ backupsFolder: '/tmp' }, {}, {}, job, scheduler, {}, user, message, brain);
    backup.getSettings = fake.resolves(settings);
    backup.create = fake.resolves({ name: 'gladys-backup-1.tar.gz' });
    return { backup, scheduler, scheduledJob, message, brain };
  };

  it('should schedule a daily backup at night', async () => {
    const { backup, scheduler, scheduledJob } = build({ enabled: true });
    await backup.init();
    const rule = scheduler.scheduleJob.firstCall.args[0];
    expect(rule.hour).to.be.within(2, 4);
    // re-init replaces the job
    await backup.init();
    assert.calledOnce(scheduledJob.cancel);
  });

  it('should run the backup when enabled', async () => {
    const { backup } = build({ enabled: true });
    expect(await backup.runScheduledBackup()).to.deep.equal({ name: 'gladys-backup-1.tar.gz' });
  });

  it('should skip the backup when disabled', async () => {
    const { backup } = build({ enabled: false });
    expect(await backup.runScheduledBackup()).to.equal(null);
    assert.notCalled(backup.create);
  });

  it('should never reject', async () => {
    const { backup } = build({ enabled: true });
    backup.create = fake.rejects(new Error('disk full'));
    expect(await backup.runScheduledBackup()).to.equal(null);
  });

  it('should tell the admins on the first failure only', async () => {
    const { backup, message, brain } = build({ enabled: true, last_error: null, last_success_at: '2026-12-10T03:00:00Z' });
    backup.create = fake.rejects(new Error('disk full'));
    await backup.runScheduledBackup();
    assert.calledOnce(message.sendSystemMessage);
    assert.calledWithMatch(brain.getReply, 'en', 'backup.failing', {
      lastSuccessDate: '2026-12-10',
      errorMessage: 'disk full',
    });
    backup.getSettings = fake.resolves({ enabled: true, last_error: 'disk full' });
    await backup.runScheduledBackup();
    assert.calledOnce(message.sendSystemMessage);
  });

  it('should tell the admins when backups work again', async () => {
    const { backup, brain } = build({ enabled: true, last_error: 'disk full' });
    backup.create = fake.resolves({ name: 'b.tar.gz', created_at: '2026-12-12T03:00:00.000Z' });
    await backup.runScheduledBackup();
    assert.calledWith(brain.getReply, 'en', 'backup.recovered', { lastSuccessDate: '2026-12-12' });
  });
});
