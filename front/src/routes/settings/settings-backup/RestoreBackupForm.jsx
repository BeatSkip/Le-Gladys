import { Component } from 'preact';
import { Text, Localizer } from 'preact-i18n';
import cx from 'classnames';

// Restores either an archive of the list (backup given) or an uploaded file.
// The passphrase field is shown for an encrypted archive; empty means "use the
// passphrase saved in the settings" for an archive of the list.
class RestoreBackupForm extends Component {
  state = {
    file: null,
    encryptionKey: '',
    confirmed: false,
    uploading: false,
    progress: 0,
    error: null
  };

  onFileChange = e => {
    this.setState({ file: e.target.files[0] || null, error: null });
  };

  onUploadProgress = event => {
    if (event.total) {
      this.setState({ progress: Math.round((event.loaded / event.total) * 100) });
    }
  };

  submit = async e => {
    e.preventDefault();
    const { backup, onRestore, onUpload } = this.props;
    const { file, encryptionKey } = this.state;
    if (backup) {
      onRestore(encryptionKey);
      return;
    }
    this.setState({ uploading: true, progress: 0, error: null });
    const error = await onUpload(file, encryptionKey, this.onUploadProgress);
    this.setState({ uploading: false, error });
  };

  cancel = () => {
    this.setState({ encryptionKey: '', confirmed: false });
    this.props.onCancel();
  };

  render({ backup, encrypted, restoring }, { file, encryptionKey, confirmed, uploading, progress, error }) {
    const archiveEncrypted = backup ? backup.encrypted : file && file.name.endsWith('.enc');
    const busy = restoring || uploading;
    const ready = (backup || file) && confirmed && (!archiveEncrypted || encryptionKey || (backup && encrypted));
    return (
      <form onSubmit={this.submit}>
        {backup ? (
          <p>
            <Text id="backup.restore.selected" fields={{ name: backup.name }} />
          </p>
        ) : (
          <div class="form-group">
            <p class="text-muted small">
              <Text id="backup.restore.uploadHelp" />
            </p>
            <input
              type="file"
              class="form-control"
              accept=".gz,.enc,application/gzip"
              disabled={busy}
              onChange={this.onFileChange}
            />
          </div>
        )}
        {archiveEncrypted && (
          <div class="form-group">
            <label class="form-label" for="restore-key">
              <Text id="backup.restore.keyLabel" />
            </label>
            <Localizer>
              <input
                id="restore-key"
                type="password"
                autocomplete="off"
                class="form-control"
                value={encryptionKey}
                disabled={busy}
                onInput={e => this.setState({ encryptionKey: e.target.value })}
                placeholder={
                  <Text id={backup && encrypted ? 'backup.restore.keySavedPlaceholder' : 'backup.restore.keyPlaceholder'} />
                }
              />
            </Localizer>
          </div>
        )}
        <div class="alert alert-warning">
          <label class="custom-control custom-checkbox mb-0">
            <input
              type="checkbox"
              class="custom-control-input"
              checked={confirmed}
              disabled={busy}
              onChange={e => this.setState({ confirmed: e.target.checked })}
            />
            <span class="custom-control-label">
              <Text id="backup.restore.confirm" />
            </span>
          </label>
        </div>
        {uploading && (
          <div class="progress progress-sm mb-3">
            <div class="progress-bar" style={{ width: `${progress}%` }} />
          </div>
        )}
        {error && (
          <div class="alert alert-danger">
            <Text id="backup.restore.error" /> ({error})
          </div>
        )}
        <button type="submit" class={cx('btn btn-danger', { 'btn-loading': busy })} disabled={!ready || busy}>
          <Text id="backup.restore.submit" />
        </button>
        {backup && (
          <button type="button" class="btn btn-link" disabled={busy} onClick={this.cancel}>
            <Text id="backup.list.cancel" />
          </button>
        )}
      </form>
    );
  }
}

export default RestoreBackupForm;
