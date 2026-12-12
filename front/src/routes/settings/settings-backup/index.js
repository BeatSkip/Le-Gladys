import { Component } from 'preact';
import { connect } from 'unistore/preact';
import { Text, Localizer } from 'preact-i18n';
import cx from 'classnames';
import get from 'get-value';
import dayjs from 'dayjs';

import SettingsLayout from '../SettingsLayout';
import RestoreBackupForm from './RestoreBackupForm';
import { waitForGladysRestart } from './waitForGladysRestart';
import { WEBSOCKET_MESSAGE_TYPES } from '../../../../../server/utils/constants';
import style from './style.css';

const RETENTION_CHOICES = [3, 7, 14, 30, 90];

const formatSize = bytes => {
  if (!Number.isFinite(bytes)) {
    return '';
  }
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
};

const saveBlob = (blob, name) => {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

// Local backups: the SQLite database and the history (DuckDB, Parquet) in one
// archive, kept in the backup folder of the instance (a volume: copy it to a
// NAS or another disk), encrypted when a passphrase is set.
class SettingsBackup extends Component {
  state = {
    loading: true,
    loadError: false,
    settings: null,
    backups: [],
    creating: false,
    createError: null,
    savingSettings: false,
    settingsError: null,
    encryptionKey: '',
    downloading: null,
    deleting: null,
    confirmDelete: null,
    restoring: null,
    restoreError: null,
    restarting: false,
    restartTimedOut: false
  };

  load = async () => {
    this.setState({ loadError: false });
    try {
      const [settings, backups] = await Promise.all([
        this.props.httpClient.get('/api/v1/backup/settings'),
        this.props.httpClient.get('/api/v1/backup')
      ]);
      this.setState({ settings, backups, loading: false });
    } catch (e) {
      console.error(e);
      this.setState({ loadError: true, loading: false });
    }
  };

  createBackup = async () => {
    this.setState({ creating: true, createError: null });
    try {
      await this.props.httpClient.post('/api/v1/backup');
      await this.load();
    } catch (e) {
      console.error(e);
      this.setState({ createError: get(e, 'response.data.message') || 'error' });
      await this.load();
    }
    this.setState({ creating: false });
  };

  saveSettings = async newSettings => {
    this.setState({ savingSettings: true, settingsError: null });
    try {
      const settings = await this.props.httpClient.post('/api/v1/backup/settings', newSettings);
      this.setState({ settings });
      return true;
    } catch (e) {
      console.error(e);
      this.setState({ settingsError: get(e, 'response.data.message') || 'error' });
      return false;
    } finally {
      this.setState({ savingSettings: false });
    }
  };

  saveEncryptionKey = async e => {
    e.preventDefault();
    if (await this.saveSettings({ encryption_key: this.state.encryptionKey })) {
      this.setState({ encryptionKey: '' });
    }
  };

  removeEncryptionKey = () => this.saveSettings({ encryption_key: '' });

  download = async backup => {
    this.setState({ downloading: backup.name });
    try {
      const blob = await this.props.httpClient.getBlob(`/api/v1/backup/${encodeURIComponent(backup.name)}/download`);
      saveBlob(blob, backup.name);
    } catch (e) {
      console.error(e);
    }
    this.setState({ downloading: null });
  };

  remove = async backup => {
    this.setState({ deleting: backup.name, confirmDelete: null });
    try {
      await this.props.httpClient.delete(`/api/v1/backup/${encodeURIComponent(backup.name)}`);
      await this.load();
    } catch (e) {
      console.error(e);
    }
    this.setState({ deleting: null });
  };

  restore = async (backup, encryptionKey) => {
    this.setState({ restoring: backup.name, restoreError: null });
    try {
      await this.props.httpClient.post(`/api/v1/backup/${encodeURIComponent(backup.name)}/restore`, {
        encryption_key: encryptionKey || undefined
      });
      this.onRestoreAccepted();
    } catch (e) {
      console.error(e);
      this.setState({ restoring: null, restoreError: get(e, 'response.data.message') || 'error' });
    }
  };

  restoreUpload = async (file, encryptionKey, onUploadProgress) => {
    this.setState({ restoreError: null });
    const encrypted = file.name.endsWith('.enc');
    try {
      await this.props.httpClient.postBinary(
        `/api/v1/backup/upload/restore?encrypted=${encrypted}`,
        file,
        'application/octet-stream',
        { headers: encryptionKey ? { 'X-Backup-Encryption-Key': encryptionKey } : {}, onUploadProgress }
      );
      this.onRestoreAccepted();
      return null;
    } catch (e) {
      console.error(e);
      return get(e, 'response.data.message') || 'error';
    }
  };

  // Gladys restarts on the restored databases: wait for it, then reload
  onRestoreAccepted = async () => {
    this.setState({ restarting: true });
    const back = await waitForGladysRestart(this.props.httpClient);
    if (back) {
      window.location.reload();
    } else {
      this.setState({ restartTimedOut: true });
    }
  };

  onRestoreFailed = payload => {
    this.setState({ restoring: null, restoreError: (payload && payload.error) || 'error' });
  };

  componentDidMount() {
    this.load();
    this.props.session.dispatcher.addListener(WEBSOCKET_MESSAGE_TYPES.BACKUP.RESTORE_FAILED, this.onRestoreFailed);
  }

  componentWillUnmount() {
    this.props.session.dispatcher.removeListener(WEBSOCKET_MESSAGE_TYPES.BACKUP.RESTORE_FAILED, this.onRestoreFailed);
  }

  renderSettings({ settings, savingSettings, settingsError, encryptionKey }) {
    return (
      <div class="card">
        <div class="card-header">
          <h3 class="card-title">
            <Text id="backup.settings.title" />
          </h3>
        </div>
        <div class="card-body">
          {settingsError && (
            <div class="alert alert-danger">
              <Text id="backup.settings.error" /> ({settingsError})
            </div>
          )}
          <div class="form-group">
            <label class="custom-switch">
              <input
                type="checkbox"
                class="custom-switch-input"
                checked={settings.enabled}
                disabled={savingSettings}
                onChange={e => this.saveSettings({ enabled: e.target.checked })}
              />
              <span class="custom-switch-indicator" />
              <span class="custom-switch-description">
                <Text id="backup.settings.dailyLabel" />
              </span>
            </label>
          </div>
          <div class="form-group">
            <label class="form-label" for="backup-retention">
              <Text id="backup.settings.retentionLabel" />
            </label>
            <select
              id="backup-retention"
              class="form-control"
              value={settings.retention_count}
              disabled={savingSettings}
              onChange={e => this.saveSettings({ retention_count: parseInt(e.target.value, 10) })}
            >
              {Array.from(new Set([...RETENTION_CHOICES, settings.retention_count]))
                .sort((a, b) => a - b)
                .map(count => (
                  <option key={count} value={count}>
                    <Text id="backup.settings.retentionOption" fields={{ count }} />
                  </option>
                ))}
            </select>
          </div>
          <form class="form-group mb-0" onSubmit={this.saveEncryptionKey}>
            <label class="form-label" for="backup-key">
              <Text id="backup.settings.encryptionLabel" />{' '}
              <span class={cx('badge', settings.encrypted ? 'badge-success' : 'badge-secondary')}>
                <Text id={settings.encrypted ? 'backup.settings.encrypted' : 'backup.settings.notEncrypted'} />
              </span>
            </label>
            <div class="input-group">
              <Localizer>
                <input
                  id="backup-key"
                  type="password"
                  autocomplete="new-password"
                  class="form-control"
                  minLength={12}
                  value={encryptionKey}
                  onInput={e => this.setState({ encryptionKey: e.target.value })}
                  placeholder={
                    <Text
                      id={settings.encrypted ? 'backup.settings.changeKeyPlaceholder' : 'backup.settings.keyPlaceholder'}
                    />
                  }
                />
              </Localizer>
              <span class="input-group-append">
                <button type="submit" class="btn btn-primary" disabled={savingSettings || encryptionKey.length < 12}>
                  <Text id="backup.settings.saveKey" />
                </button>
              </span>
            </div>
            <small class="form-text text-muted">
              <Text id="backup.settings.encryptionHelp" />
            </small>
            {settings.encrypted && (
              <button type="button" class="btn btn-link px-0 text-danger" onClick={this.removeEncryptionKey}>
                <Text id="backup.settings.removeKey" />
              </button>
            )}
          </form>
        </div>
      </div>
    );
  }

  renderList({ backups, settings, creating, createError, downloading, deleting, confirmDelete, restoring }) {
    return (
      <div class="card">
        <div class="card-header">
          <h3 class="card-title">
            <Text id="backup.list.title" />
          </h3>
          <div class="card-options">
            <button type="button" class="btn btn-primary btn-sm" onClick={this.createBackup} disabled={creating}>
              <i class={cx('fe mr-1', creating ? 'fe-loader' : 'fe-plus')} />
              <Text id={creating ? 'backup.list.creating' : 'backup.list.create'} />
            </button>
          </div>
        </div>
        <div class="card-body">
          <p class="text-muted small">
            <Text id="backup.list.folder" fields={{ folder: settings.folder }} />
          </p>
          {settings.last_error && (
            <div class="alert alert-warning">
              <i class="fe fe-alert-triangle mr-1" />
              <Text id="backup.list.lastError" fields={{ error: settings.last_error }} />
            </div>
          )}
          {createError && (
            <div class="alert alert-danger">
              <Text id="backup.list.createError" /> ({createError})
            </div>
          )}
          {backups.length === 0 && (
            <p class="text-muted mb-0">
              <Text id="backup.list.empty" />
            </p>
          )}
        </div>
        {backups.length > 0 && (
          <div class="table-responsive">
            <table class="table card-table table-vcenter">
              <tbody>
                {backups.map(backup => (
                  <tr key={backup.name}>
                    <td>
                      <div>{dayjs(backup.created_at).format('LLL')}</div>
                      <div class={cx('small text-muted', style.backupName)}>
                        {backup.encrypted && <i class="fe fe-lock mr-1" />}
                        {backup.name} · {formatSize(backup.size)}
                      </div>
                    </td>
                    <td class="text-right text-nowrap">
                      {confirmDelete === backup.name ? (
                        <span>
                          <button type="button" class="btn btn-sm btn-danger" onClick={() => this.remove(backup)}>
                            <Text id="backup.list.confirmDelete" />
                          </button>
                          <button
                            type="button"
                            class="btn btn-sm btn-link"
                            onClick={() => this.setState({ confirmDelete: null })}
                          >
                            <Text id="backup.list.cancel" />
                          </button>
                        </span>
                      ) : (
                        <span>
                          <button
                            type="button"
                            class="btn btn-sm btn-outline-secondary"
                            disabled={downloading === backup.name}
                            onClick={() => this.download(backup)}
                          >
                            <i class={cx('fe', downloading === backup.name ? 'fe-loader' : 'fe-download')} />
                          </button>
                          <button
                            type="button"
                            class="btn btn-sm btn-outline-primary ml-1"
                            disabled={Boolean(restoring)}
                            onClick={() => this.setState({ restoreCandidate: backup })}
                          >
                            <Text id="backup.list.restore" />
                          </button>
                          <button
                            type="button"
                            class="btn btn-sm btn-outline-danger ml-1"
                            disabled={deleting === backup.name}
                            onClick={() => this.setState({ confirmDelete: backup.name })}
                          >
                            <i class="fe fe-trash-2" />
                          </button>
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    );
  }

  render({}, state) {
    const { loading, loadError, settings, restarting, restartTimedOut, restoreCandidate, restoring, restoreError } = state;
    if (restarting) {
      return (
        <SettingsLayout>
          <div class="card">
            <div class="card-body text-center py-6">
              {!restartTimedOut && <div class="loader mx-auto mb-4" />}
              <h3>
                <Text id="backup.restore.restartingTitle" />
              </h3>
              <p class="text-muted mb-0">
                <Text id={restartTimedOut ? 'backup.restore.restartTimedOut' : 'backup.restore.restartingText'} />
              </p>
            </div>
          </div>
        </SettingsLayout>
      );
    }
    return (
      <SettingsLayout>
        {loading && <div class={cx('dimmer active', style.divLoading)}><div class="loader" /></div>}
        {loadError && (
          <div class="alert alert-danger">
            <Text id="backup.loadError" />
            <button type="button" class="btn btn-sm btn-outline-danger ml-3" onClick={this.load}>
              <Text id="backup.retry" />
            </button>
          </div>
        )}
        {restoreError && (
          <div class="alert alert-danger">
            <Text id="backup.restore.error" /> ({restoreError})
          </div>
        )}
        {settings && (
          <div class="row">
            <div class="col-lg-7">{this.renderList(state)}</div>
            <div class="col-lg-5">
              {this.renderSettings(state)}
              <div class="card">
                <div class="card-header">
                  <h3 class="card-title">
                    <Text id={restoreCandidate ? 'backup.restore.titleFromList' : 'backup.restore.titleUpload'} />
                  </h3>
                </div>
                <div class="card-body">
                  <RestoreBackupForm
                    backup={restoreCandidate}
                    encrypted={settings.encrypted}
                    restoring={Boolean(restoring)}
                    onRestore={key => this.restore(restoreCandidate, key)}
                    onUpload={this.restoreUpload}
                    onCancel={() => this.setState({ restoreCandidate: null })}
                  />
                </div>
              </div>
            </div>
          </div>
        )}
      </SettingsLayout>
    );
  }
}

export default connect('httpClient,session', {})(SettingsBackup);
