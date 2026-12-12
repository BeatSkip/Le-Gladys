import { Component } from 'preact';
import { connect } from 'unistore/preact';
import { Text } from 'preact-i18n';
import { route } from 'preact-router';

import SignupLayout from '../layout';
import RestoreBackupForm from '../../settings/settings-backup/RestoreBackupForm';
import { waitForGladysRestart } from '../../settings/settings-backup/waitForGladysRestart';

// Moving to a new host: before the first account exists, the archive of a
// local backup (downloaded from Settings > Backups) is uploaded here and
// restored; Gladys restarts on it and the usual sign-in follows.
class SignupRestoreBackup extends Component {
  state = { restarting: false, restartTimedOut: false };

  upload = async (file, encryptionKey, onUploadProgress) => {
    try {
      await this.props.httpClient.postBinary(
        `/api/v1/backup/upload/restore?encrypted=${file.name.endsWith('.enc')}`,
        file,
        'application/octet-stream',
        { headers: encryptionKey ? { 'X-Backup-Encryption-Key': encryptionKey } : {}, onUploadProgress }
      );
    } catch (e) {
      console.error(e);
      return (e.response && e.response.data && e.response.data.message) || 'error';
    }
    this.setState({ restarting: true });
    if (await waitForGladysRestart(this.props.httpClient)) {
      route('/login');
    } else {
      this.setState({ restartTimedOut: true });
    }
    return null;
  };

  render({}, { restarting, restartTimedOut }) {
    return (
      <SignupLayout currentUrl="/signup/restore-backup" backHref="/signup" title={<Text id="signup.restore.title" />}>
        <h2>
          <Text id="signup.restore.title" />
        </h2>
        {restarting ? (
          <div class="text-center py-4">
            {!restartTimedOut && <div class="loader mx-auto mb-4" />}
            <p class="text-muted">
              <Text id={restartTimedOut ? 'backup.restore.restartTimedOut' : 'backup.restore.restartingText'} />
            </p>
          </div>
        ) : (
          <div>
            <p>
              <Text id="signup.restore.description" />
            </p>
            <RestoreBackupForm onUpload={this.upload} />
          </div>
        )}
      </SignupLayout>
    );
  }
}

export default connect('httpClient', {})(SignupRestoreBackup);
