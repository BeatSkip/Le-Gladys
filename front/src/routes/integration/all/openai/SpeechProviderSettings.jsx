import { connect } from 'unistore/preact';
import { Component } from 'preact';
import { Text } from 'preact-i18n';
import { Link } from 'preact-router/match';

import { SERVICE_STATUS } from '../../../../../../server/utils/constants';

// an integration provider answers requests in these statuses only
export const WORKING_STATUSES = [SERVICE_STATUS.RUNNING, SERVICE_STATUS.DEGRADED];

const KINDS = {
  tts: { url: '/api/v1/tts/provider', i18n: 'integration.openai.ttsProvider' },
  stt: { url: '/api/v1/stt/provider', i18n: 'integration.openai.sttProvider' }
};

// The voice (tts) or the ears (stt) of the instance: Mistral AI (Voxtral) or
// any installed integration exposing the capability. Scene announcements,
// chat dictation and the voice assistant go through the active provider.
// The card says when the selected provider cannot answer instead of leaving
// the failure to the server log.
class SpeechProviderSettings extends Component {
  getProviderConfiguration = async () => {
    try {
      const { active, providers } = await this.props.httpClient.get(KINDS[this.props.kind].url);
      this.setState({ active, providers, loaded: true });
    } catch (e) {
      console.error(e);
      this.setState({ loaded: true, loadError: true });
    }
  };

  updateProvider = async e => {
    // committed once the server accepted it: an optimistic update would show
    // a provider that is not actually active on failure
    this.setState({ isUpdatingProvider: true });
    try {
      const { active, providers } = await this.props.httpClient.post(KINDS[this.props.kind].url, {
        provider: e.target.value
      });
      this.setState({ active, providers });
    } catch (error) {
      console.error(error);
      await this.getProviderConfiguration();
    } finally {
      this.setState({ isUpdatingProvider: false });
    }
  };

  componentDidMount() {
    this.getProviderConfiguration();
  }

  render({ kind }, { active, providers = [], isUpdatingProvider, loaded, loadError }) {
    const i18n = KINDS[kind].i18n;
    const activeProvider = providers.find(provider => provider.provider === active);
    // the stored selector matches nothing the server lists any more
    const activeIsUnavailable = Boolean(active) && !activeProvider;
    const activeIsStopped =
      Boolean(activeProvider) &&
      Boolean(activeProvider.status) &&
      activeProvider.selector !== 'mistral' &&
      !WORKING_STATUSES.includes(activeProvider.status);
    return (
      <div class="card mt-4">
        <h4 class="card-header">
          <Text id={`${i18n}.title`} />
        </h4>
        <div class="card-body">
          <p>
            <Text id={`${i18n}.description`} />
          </p>
          {loadError && (
            <div class="alert alert-danger">
              <Text id="integration.openai.speechProviderLoadError" />
            </div>
          )}
          {loaded && providers.length === 0 && !loadError && (
            <div class="alert alert-warning mb-0">
              <i class="fe fe-alert-triangle mr-1" />
              <Text id={`${i18n}.none`} />{' '}
              <Link href="/dashboard/integration/assistants">
                <Text id="integration.openai.browseCatalog" />
              </Link>
            </div>
          )}
          {providers.length > 0 && (
            <div class="form-group mb-0">
              <label class="form-label" for={`${kind}-provider-select`}>
                <Text id={`${i18n}.selectLabel`} />
              </label>
              <select
                id={`${kind}-provider-select`}
                class="form-control"
                value={active || ''}
                onChange={this.updateProvider}
                disabled={isUpdatingProvider}
              >
                {providers.map(({ provider, name }) => (
                  <option key={provider} value={provider}>
                    {name || provider}
                  </option>
                ))}
                {/* not disabled: a disabled option is not a legal selected
                    value, and a browser falling back to the first enabled one
                    would replace the stored provider without the admin choosing it */}
                {activeIsUnavailable && (
                  <option key={active} value={active}>
                    <Text id="integration.openai.providerUnavailableOption" fields={{ provider: active }} />
                  </option>
                )}
              </select>
            </div>
          )}
          {activeIsStopped && (
            <div class="alert alert-warning mt-3 mb-0">
              <i class="fe fe-alert-triangle mr-1" />
              <Text id="integration.openai.providerNotRunning" fields={{ name: activeProvider.name }} />{' '}
              <Link href={`/dashboard/integration/device/external/${activeProvider.selector}/supervision`}>
                <Text id="integration.openai.openIntegration" />
              </Link>
            </div>
          )}
          {activeIsUnavailable && (
            <div class="alert alert-warning mt-3 mb-0">
              <i class="fe fe-alert-triangle mr-1" />
              <Text id="integration.openai.providerUnavailable" fields={{ provider: active }} />
            </div>
          )}
        </div>
      </div>
    );
  }
}

export default connect('httpClient', null)(SpeechProviderSettings);
