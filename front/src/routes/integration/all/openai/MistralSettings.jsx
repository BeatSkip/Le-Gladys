import { Component } from 'preact';
import { Text, Localizer } from 'preact-i18n';
import { connect } from 'unistore/preact';
import cx from 'classnames';
import get from 'get-value';

const DEFAULT_API_URL = 'https://api.mistral.ai';

// The models are settings: Voxtral ids still move while in preview. Shown in
// the advanced section, empty = the default of this version of Gladys.
const MODEL_FIELDS = [
  { name: 'MISTRAL_CHAT_MODEL', labelId: 'chat' },
  { name: 'MISTRAL_ROUTER_MODEL', labelId: 'router' },
  { name: 'MISTRAL_VISION_MODEL', labelId: 'vision' },
  { name: 'MISTRAL_OCR_MODEL', labelId: 'ocr' },
  { name: 'MISTRAL_STT_MODEL', labelId: 'stt' },
  { name: 'MISTRAL_TTS_MODEL', labelId: 'tts' },
  { name: 'MISTRAL_VOICE_AGENT_STT_MODEL', labelId: 'voiceAgentStt' },
  { name: 'MISTRAL_VOICE_AGENT_LLM_MODEL', labelId: 'voiceAgentLlm' }
];

const readFileAsDataUrl = file =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });

const MAX_DOCUMENT_SIZE_BYTES = 50 * 1024 * 1024;

// Built-in Mistral AI service: one API key gives the chat, the router, the
// voice (Voxtral TTS/STT), the realtime voice agent, web search, the house
// document library and OCR. Keys and data stay between this instance and
// Mistral (EU-hosted by default).
class MistralSettings extends Component {
  state = {
    loading: true,
    loadError: false,
    saving: false,
    saveError: null,
    saved: false,
    testing: false,
    testResult: null,
    testError: null,
    showAdvanced: false,
    apiKey: '',
    customEndpoint: false,
    apiUrl: '',
    ttsVoice: '',
    webSearchEnabled: true,
    models: {},
    defaultModels: {},
    configured: false,
    connected: false,
    documents: null,
    documentsError: null,
    uploading: false
  };

  loadConfig = async () => {
    this.setState({ loading: true, loadError: false });
    try {
      const config = await this.props.httpClient.get('/api/v1/service/mistral/config');
      const apiUrl = config.apiUrl || DEFAULT_API_URL;
      this.setState({
        loading: false,
        configured: config.configured,
        connected: config.connected,
        apiUrl,
        customEndpoint: apiUrl !== DEFAULT_API_URL,
        ttsVoice: config.ttsVoice || '',
        webSearchEnabled: config.webSearchEnabled !== false,
        models: config.models || {},
        defaultModels: config.defaultModels || {}
      });
      if (config.connected) {
        this.loadDocuments();
      }
    } catch (e) {
      console.error(e);
      this.setState({ loading: false, loadError: true });
    }
  };

  save = async e => {
    e.preventDefault();
    this.setState({ saving: true, saveError: null, saved: false });
    try {
      const models = {};
      MODEL_FIELDS.forEach(({ name }) => {
        const value = (this.state.models[name] || '').trim();
        // the default is not stored: a later Gladys version can move it
        models[name] = value === this.state.defaultModels[name] ? '' : value;
      });
      const config = await this.props.httpClient.post('/api/v1/service/mistral/config', {
        apiKey: this.state.apiKey.trim() || undefined,
        apiUrl: this.state.customEndpoint ? this.state.apiUrl.trim() : '',
        ttsVoice: this.state.ttsVoice.trim(),
        webSearchEnabled: this.state.webSearchEnabled,
        models
      });
      this.setState({
        saved: true,
        apiKey: '',
        configured: config.configured,
        connected: config.connected,
        models: config.models || {}
      });
      if (this.props.onSaved) {
        this.props.onSaved(config);
      }
      if (config.connected) {
        this.loadDocuments();
      }
    } catch (err) {
      console.error(err);
      this.setState({ saveError: get(err, 'response.data.message') || 'unknown' });
    }
    this.setState({ saving: false });
  };

  testConnection = async () => {
    this.setState({ testing: true, testResult: null, testError: null });
    try {
      const testResult = await this.props.httpClient.post('/api/v1/service/mistral/test');
      this.setState({ testResult });
    } catch (err) {
      console.error(err);
      this.setState({ testError: get(err, 'response.data.message') || get(err, 'message') || 'unknown' });
    }
    this.setState({ testing: false });
  };

  loadDocuments = async () => {
    try {
      const documents = await this.props.httpClient.get('/api/v1/service/mistral/documents');
      this.setState({ documents: Array.isArray(documents) ? documents : get(documents, 'data') || [] });
    } catch (e) {
      console.error(e);
      this.setState({ documents: [], documentsError: 'load' });
    }
  };

  uploadDocument = async e => {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) {
      return;
    }
    if (file.size > MAX_DOCUMENT_SIZE_BYTES) {
      this.setState({ documentsError: 'tooLarge' });
      return;
    }
    this.setState({ uploading: true, documentsError: null });
    try {
      const dataUrl = await readFileAsDataUrl(file);
      await this.props.httpClient.post('/api/v1/service/mistral/documents', { name: file.name, data_url: dataUrl });
      await this.loadDocuments();
    } catch (err) {
      console.error(err);
      this.setState({ documentsError: 'upload' });
    }
    this.setState({ uploading: false });
  };

  deleteDocument = async documentId => {
    this.setState({ documentsError: null });
    try {
      await this.props.httpClient.delete(`/api/v1/service/mistral/documents/${encodeURIComponent(documentId)}`);
      await this.loadDocuments();
    } catch (err) {
      console.error(err);
      this.setState({ documentsError: 'delete' });
    }
  };

  updateModel = name => e => {
    this.setState({ models: { ...this.state.models, [name]: e.target.value }, saved: false });
  };

  componentDidMount() {
    this.loadConfig();
  }

  renderDocuments({ documents, documentsError, uploading }) {
    return (
      <div class="mt-5">
        <h5>
          <Text id="integration.mistral.documents.title" />
        </h5>
        <p class="text-muted small">
          <Text id="integration.mistral.documents.description" />
        </p>
        {documentsError && (
          <div class="alert alert-danger">
            <Text id={`integration.mistral.documents.error.${documentsError}`} />
          </div>
        )}
        {documents && documents.length > 0 && (
          <ul class="list-group mb-3">
            {documents.map(doc => (
              <li class="list-group-item d-flex justify-content-between align-items-center" key={doc.id}>
                <span class="text-truncate">
                  <i class="fe fe-file-text mr-2" />
                  {doc.name || doc.id}
                </span>
                <button
                  type="button"
                  class="btn btn-sm btn-outline-danger"
                  onClick={() => this.deleteDocument(doc.id)}
                  aria-label="delete"
                >
                  <i class="fe fe-trash-2" />
                </button>
              </li>
            ))}
          </ul>
        )}
        {documents && documents.length === 0 && (
          <p class="text-muted small">
            <Text id="integration.mistral.documents.empty" />
          </p>
        )}
        <label class={cx('btn btn-outline-primary btn-sm', { disabled: uploading })}>
          <i class={cx('fe mr-1', uploading ? 'fe-loader' : 'fe-upload')} />
          <Text id={uploading ? 'integration.mistral.documents.uploading' : 'integration.mistral.documents.upload'} />
          <input
            type="file"
            class="d-none"
            accept=".pdf,.txt,.md,.docx,.pptx,.xlsx,.csv,.html,image/*"
            onChange={this.uploadDocument}
            disabled={uploading}
          />
        </label>
      </div>
    );
  }

  render({}, state) {
    const {
      loading,
      loadError,
      saving,
      saveError,
      saved,
      testing,
      testResult,
      testError,
      showAdvanced,
      apiKey,
      customEndpoint,
      apiUrl,
      ttsVoice,
      webSearchEnabled,
      models,
      defaultModels,
      configured,
      connected
    } = state;
    return (
      <div class="card mt-4">
        <h4 class="card-header d-flex align-items-center">
          <span class="flex-fill">
            <Text id="integration.mistral.title" />
          </span>
          {!loading && !loadError && (
            <span class={cx('badge', connected ? 'badge-success' : configured ? 'badge-warning' : 'badge-secondary')}>
              <Text
                id={
                  connected
                    ? 'integration.mistral.status.connected'
                    : configured
                    ? 'integration.mistral.status.error'
                    : 'integration.mistral.status.notConfigured'
                }
              />
            </span>
          )}
        </h4>
        <div class="card-body">
          <p>
            <Text id="integration.mistral.description" />
          </p>
          {loadError && (
            <div class="alert alert-danger">
              <Text id="integration.mistral.loadError" />
              <button type="button" class="btn btn-sm btn-outline-danger ml-3" onClick={this.loadConfig}>
                <Text id="integration.openai.aiProvider.retry" />
              </button>
            </div>
          )}
          {!loadError && (
            <form onSubmit={this.save}>
              <div class="form-group">
                <label class="form-label" for="mistral-api-key">
                  <Text id="integration.mistral.apiKeyLabel" />
                </label>
                <Localizer>
                  <input
                    id="mistral-api-key"
                    type="password"
                    autocomplete="off"
                    class="form-control"
                    value={apiKey}
                    onInput={e => this.setState({ apiKey: e.target.value, saved: false })}
                    placeholder={
                      configured ? (
                        <Text id="integration.mistral.apiKeyKeepPlaceholder" />
                      ) : (
                        <Text id="integration.mistral.apiKeyPlaceholder" />
                      )
                    }
                    disabled={loading}
                  />
                </Localizer>
                <small class="form-text text-muted">
                  <Text id="integration.mistral.apiKeyHelp" />{' '}
                  <a href="https://console.mistral.ai/api-keys" target="_blank" rel="noopener noreferrer">
                    console.mistral.ai
                  </a>
                </small>
              </div>

              <div class="form-group">
                <label class="custom-switch">
                  <input
                    type="checkbox"
                    class="custom-switch-input"
                    checked={webSearchEnabled}
                    onChange={e => this.setState({ webSearchEnabled: e.target.checked, saved: false })}
                    disabled={loading}
                  />
                  <span class="custom-switch-indicator" />
                  <span class="custom-switch-description">
                    <Text id="integration.mistral.webSearchLabel" />
                  </span>
                </label>
                <small class="form-text text-muted">
                  <Text id="integration.mistral.webSearchHelp" />
                </small>
              </div>

              <div class="form-group">
                <label class="form-label" for="mistral-voice">
                  <Text id="integration.mistral.voiceLabel" />
                </label>
                <Localizer>
                  <input
                    id="mistral-voice"
                    type="text"
                    class="form-control"
                    value={ttsVoice}
                    list="mistral-voices"
                    onInput={e => this.setState({ ttsVoice: e.target.value, saved: false })}
                    placeholder={<Text id="integration.mistral.voicePlaceholder" />}
                    disabled={loading}
                  />
                </Localizer>
                {testResult && testResult.voices && testResult.voices.length > 0 && (
                  <datalist id="mistral-voices">
                    {testResult.voices.map(voice => (
                      <option key={voice.id || voice.name} value={voice.id || voice.name}>
                        {voice.name || voice.id}
                      </option>
                    ))}
                  </datalist>
                )}
              </div>

              <div class="form-group">
                <label class="custom-switch">
                  <input
                    type="checkbox"
                    class="custom-switch-input"
                    checked={customEndpoint}
                    onChange={e =>
                      this.setState({
                        customEndpoint: e.target.checked,
                        apiUrl: e.target.checked ? apiUrl : DEFAULT_API_URL,
                        saved: false
                      })
                    }
                    disabled={loading}
                  />
                  <span class="custom-switch-indicator" />
                  <span class="custom-switch-description">
                    <Text id="integration.mistral.customEndpointLabel" />
                  </span>
                </label>
                <small class="form-text text-muted">
                  <Text id="integration.mistral.euHelp" />
                </small>
                {customEndpoint && (
                  <input
                    type="url"
                    class="form-control mt-2"
                    value={apiUrl}
                    onInput={e => this.setState({ apiUrl: e.target.value, saved: false })}
                    placeholder={DEFAULT_API_URL}
                  />
                )}
              </div>

              <button
                type="button"
                class="btn btn-link px-0 mb-2"
                onClick={() => this.setState({ showAdvanced: !showAdvanced })}
                aria-expanded={showAdvanced}
              >
                <i class={cx('fe mr-1', showAdvanced ? 'fe-chevron-down' : 'fe-chevron-right')} />
                <Text id="integration.mistral.advanced" />
              </button>
              {showAdvanced && (
                <div class="row">
                  {MODEL_FIELDS.map(({ name, labelId }) => (
                    <div class="col-md-6 form-group" key={name}>
                      <label class="form-label" for={`mistral-model-${name}`}>
                        <Text id={`integration.mistral.models.${labelId}`} />
                      </label>
                      <input
                        id={`mistral-model-${name}`}
                        type="text"
                        class="form-control"
                        list="mistral-models"
                        value={models[name] || ''}
                        placeholder={defaultModels[name]}
                        onInput={this.updateModel(name)}
                      />
                    </div>
                  ))}
                  {testResult && testResult.models && (
                    <datalist id="mistral-models">
                      {testResult.models.map(model => (
                        <option key={model} value={model} />
                      ))}
                    </datalist>
                  )}
                </div>
              )}

              {saveError && (
                <div class="alert alert-danger">
                  <Text id="integration.mistral.saveError" /> ({saveError})
                </div>
              )}
              {saved && !saveError && (
                <div class={cx('alert', connected ? 'alert-success' : 'alert-warning')}>
                  <Text id={connected ? 'integration.mistral.saved' : 'integration.mistral.savedNotConnected'} />
                </div>
              )}
              {testError && (
                <div class="alert alert-danger">
                  <Text id="integration.mistral.testError" /> ({testError})
                </div>
              )}
              {testResult && (
                <div class="alert alert-success">
                  <Text
                    id="integration.mistral.testSuccess"
                    fields={{ models: (testResult.models || []).length, voices: (testResult.voices || []).length }}
                  />
                </div>
              )}
              <div class="d-flex">
                <button type="submit" class="btn btn-primary" disabled={loading || saving}>
                  <Text id="integration.mistral.save" />
                </button>
                <button
                  type="button"
                  class="btn btn-outline-secondary ml-2"
                  onClick={this.testConnection}
                  disabled={!connected || testing}
                >
                  <i class={cx('fe mr-1', testing ? 'fe-loader' : 'fe-zap')} />
                  <Text id="integration.mistral.test" />
                </button>
              </div>
            </form>
          )}
          {connected && this.renderDocuments(state)}
        </div>
      </div>
    );
  }
}

export default connect('httpClient', {})(MistralSettings);
