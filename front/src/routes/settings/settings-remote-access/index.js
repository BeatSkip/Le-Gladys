import { Component } from 'preact';
import { connect } from 'unistore/preact';
import { Text, MarkupText, Localizer } from 'preact-i18n';
import { Link } from 'preact-router/match';
import cx from 'classnames';
import get from 'get-value';

import SettingsLayout from '../SettingsLayout';

const PUBLIC_URL_VARIABLE = 'GLADYS_PUBLIC_URL';

const normalizeUrl = url => url.trim().replace(/\/+$/, '');

const isValidPublicUrl = url => {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch (e) {
    return false;
  }
};

const CopyField = ({ id, value }) => (
  <div class="input-group">
    <input id={id} type="text" class="form-control" value={value} readOnly onFocus={e => e.target.select()} />
    <span class="input-group-append">
      <button
        type="button"
        class="btn btn-outline-secondary"
        onClick={() => navigator.clipboard && navigator.clipboard.writeText(value)}
      >
        <i class="fe fe-copy" />
      </button>
    </span>
  </div>
);

// Remote access without a relay: Gladys is reached through a URL the owner
// controls (Cloudflare Tunnel, Tailscale Funnel, a reverse proxy…). Saving it
// in GLADYS_PUBLIC_URL turns on the webhooks of the integrations, and the page
// gives the URLs to paste in the remote clients (MCP for Mistral Vibe / Le Chat,
// OwnTracks). Voice assistants (Alexa, Google) go through Matter.
class SettingsRemoteAccess extends Component {
  state = {
    loading: true,
    publicUrl: '',
    savedUrl: '',
    saving: false,
    saveError: false,
    saved: false,
    owntracksUrl: null,
    owntracksError: false
  };

  load = async () => {
    try {
      const { value } = await this.props.httpClient.get(`/api/v1/variable/${PUBLIC_URL_VARIABLE}`);
      this.setState({ publicUrl: value, savedUrl: value });
    } catch (e) {
      if (get(e, 'response.status') !== 404) {
        console.error(e);
      }
    }
    this.setState({ loading: false });
  };

  save = async e => {
    e.preventDefault();
    const value = normalizeUrl(this.state.publicUrl);
    if (value && !isValidPublicUrl(value)) {
      this.setState({ saveError: true });
      return;
    }
    this.setState({ saving: true, saveError: false, saved: false });
    try {
      await this.props.httpClient.post(`/api/v1/variable/${PUBLIC_URL_VARIABLE}`, { value });
      this.setState({ publicUrl: value, savedUrl: value, saved: true, owntracksUrl: null });
    } catch (err) {
      console.error(err);
      this.setState({ saveError: true });
    }
    this.setState({ saving: false });
  };

  generateOwntracksToken = async () => {
    this.setState({ owntracksError: false });
    try {
      const { token } = await this.props.httpClient.post('/api/v1/me/owntracks/token');
      this.setState({ owntracksUrl: `${this.state.savedUrl}/api/v1/owntracks/${token}` });
    } catch (e) {
      console.error(e);
      this.setState({ owntracksError: true });
    }
  };

  componentDidMount() {
    this.load();
  }

  render({}, { loading, publicUrl, savedUrl, saving, saveError, saved, owntracksUrl, owntracksError }) {
    return (
      <SettingsLayout>
        <div class={cx('card', { 'dimmer active': loading })}>
          <div class="card-header">
            <h3 class="card-title">
              <Text id="remoteAccess.publicUrl.title" />
            </h3>
          </div>
          <div class="card-body dimmer-content">
            <MarkupText id="remoteAccess.publicUrl.description" />
            <form class="mt-3" onSubmit={this.save}>
              {saveError && (
                <div class="alert alert-danger">
                  <Text id="remoteAccess.publicUrl.error" />
                </div>
              )}
              {saved && (
                <div class="alert alert-success">
                  <Text id="remoteAccess.publicUrl.saved" />
                </div>
              )}
              <div class="input-group">
                <Localizer>
                  <input
                    type="url"
                    class="form-control"
                    value={publicUrl}
                    onInput={e => this.setState({ publicUrl: e.target.value, saved: false })}
                    placeholder={<Text id="remoteAccess.publicUrl.placeholder" />}
                  />
                </Localizer>
                <span class="input-group-append">
                  <button type="submit" class={cx('btn btn-primary', { 'btn-loading': saving })} disabled={saving}>
                    <Text id="remoteAccess.publicUrl.save" />
                  </button>
                </span>
              </div>
              <small class="form-text text-muted">
                <Text id="remoteAccess.publicUrl.help" />
              </small>
            </form>
          </div>
        </div>

        {savedUrl && (
          <div class="card">
            <div class="card-header">
              <h3 class="card-title">
                <Text id="remoteAccess.clients.title" />
              </h3>
            </div>
            <div class="card-body">
              <div class="form-group">
                <label class="form-label" for="remote-mcp-url">
                  <Text id="remoteAccess.clients.mcpLabel" />
                </label>
                <CopyField id="remote-mcp-url" value={`${savedUrl}/api/v1/service/mcp/proxy`} />
                <small class="form-text text-muted">
                  <Text id="remoteAccess.clients.mcpHelp" />{' '}
                  <Link href="/dashboard/integration/communication/mcp">
                    <Text id="remoteAccess.clients.mcpKeysLink" />
                  </Link>
                </small>
              </div>
              <div class="form-group mb-0">
                <label class="form-label" for="remote-owntracks-url">
                  <Text id="remoteAccess.clients.owntracksLabel" />
                </label>
                {owntracksUrl ? (
                  <CopyField id="remote-owntracks-url" value={owntracksUrl} />
                ) : (
                  <div>
                    <button type="button" class="btn btn-outline-primary btn-sm" onClick={this.generateOwntracksToken}>
                      <Text id="remoteAccess.clients.owntracksGenerate" />
                    </button>
                  </div>
                )}
                {owntracksError && (
                  <div class="text-danger small mt-1">
                    <Text id="remoteAccess.clients.owntracksError" />
                  </div>
                )}
                <small class="form-text text-muted">
                  <Text id="remoteAccess.clients.owntracksHelp" />
                </small>
              </div>
            </div>
          </div>
        )}

        <div class="card">
          <div class="card-header">
            <h3 class="card-title">
              <Text id="remoteAccess.voiceAssistants.title" />
            </h3>
          </div>
          <div class="card-body">
            <p>
              <Text id="remoteAccess.voiceAssistants.description" />
            </p>
            <Link href="/dashboard/integration/device/matter" class="btn btn-outline-primary btn-sm">
              <Text id="remoteAccess.voiceAssistants.matterLink" />
            </Link>
          </div>
        </div>
      </SettingsLayout>
    );
  }
}

export default connect('httpClient', {})(SettingsRemoteAccess);
