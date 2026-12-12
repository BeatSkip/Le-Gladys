import { Component } from 'preact';
import { connect } from 'unistore/preact';
import { Text } from 'preact-i18n';
import get from 'get-value';
import { USER_ROLE } from '../../../../../../server/utils/constants';
import Layout from './Layout';
import MistralSettings from './MistralSettings';
import WeeklyDigestSettings from './WeeklyDigestSettings';
import AiChatDebugDownload from './AiChatDebugDownload';
import AiProviderSettings from './AiProviderSettings';
import SpeechProviderSettings from './SpeechProviderSettings';

// display name of the selected AI provider, or null
const getProviderName = (providers, selector) => {
  const provider = (providers || []).find(candidate => candidate.selector === selector);
  return provider ? provider.name : null;
};

class AiPage extends Component {
  // null = unknown (request pending or failed)
  getAiProvider = async () => {
    const generation = this.providerSelectionGeneration;
    try {
      const response = await this.props.httpClient.get('/api/v1/ai_provider');
      // a selection saved while this request was in flight is newer than its answer
      if (generation !== this.providerSelectionGeneration) {
        return;
      }
      this.setState({
        providerActive: Boolean(response.selector),
        providerName: getProviderName(response.providers, response.selector)
      });
    } catch (e) {
      console.error(e);
    }
  };

  onProviderChange = (selector, providers) => {
    this.providerSelectionGeneration += 1;
    this.setState({
      providerActive: Boolean(selector),
      providerName: getProviderName(providers, selector)
    });
  };

  // a first Mistral key selects Mistral as the AI provider server-side: the
  // provider card is reloaded to show it
  onMistralSaved = () => {
    this.setState({ providerCardKey: this.state.providerCardKey + 1 });
    this.getAiProvider();
  };

  componentDidMount() {
    this.getAiProvider();
  }

  constructor(props) {
    super(props);
    this.props = props;
    this.providerSelectionGeneration = 0;
    this.state = {
      providerActive: null,
      providerName: null,
      providerCardKey: 0
    };
  }

  render(props, { providerActive, providerName, providerCardKey }) {
    const isAdmin = get(props, 'user.role') === USER_ROLE.ADMIN;
    return (
      <Layout user={props.user}>
        <div class="card">
          <div class="card-header">
            <h1 class="card-title">
              <Text id="integration.openai.title" />
            </h1>
          </div>
          <div class="card-body">
            {providerActive === false && (
              <div class="alert alert-info">
                <i class="fe fe-info mr-1" />
                <Text id={isAdmin ? 'integration.openai.noProviderAdmin' : 'integration.openai.noProviderUser'} />
              </div>
            )}
            <p>
              {providerActive === true ? (
                <Text id="integration.openai.firstExplanationProvider" fields={{ name: providerName }} />
              ) : (
                <Text id="integration.openai.firstExplanation" />
              )}
            </p>
            <p>
              <Text id="integration.openai.examplesIntro" />
            </p>
            <p class="mb-1">
              <strong>
                <Text id="integration.openai.examplesChatTitle" />
              </strong>
            </p>
            <p class="text-muted small mb-2">
              <Text id="integration.openai.examplesChatHint" />
            </p>
            <ul>
              <li>
                <Text id="integration.openai.exampleChat1" />
              </li>
              <li>
                <Text id="integration.openai.exampleChat2" />
              </li>
              <li>
                <Text id="integration.openai.exampleChat3" />
              </li>
              <li>
                <Text id="integration.openai.exampleChat4" />
              </li>
              <li>
                <Text id="integration.openai.exampleChat5" />
              </li>
            </ul>
            <p class="mb-1 mt-3">
              <strong>
                <Text id="integration.openai.examplesSceneTitle" />
              </strong>
            </p>
            <p class="text-muted small">
              <Text id="integration.openai.examplesSceneIntro" />
            </p>
            <ul class="mb-0">
              <li>
                <Text id="integration.openai.exampleScene1" />
              </li>
              <li>
                <Text id="integration.openai.exampleScene2" />
              </li>
              <li>
                <Text id="integration.openai.exampleScene3" />
              </li>
            </ul>
          </div>
        </div>
        {isAdmin && <MistralSettings onSaved={this.onMistralSaved} />}
        {isAdmin && <AiProviderSettings key={providerCardKey} onProviderChange={this.onProviderChange} />}
        {/* instance-wide, admin-only settings: the server rejects the writes for non-admins */}
        {isAdmin && <SpeechProviderSettings key={`tts-${providerCardKey}`} kind="tts" />}
        {isAdmin && <SpeechProviderSettings key={`stt-${providerCardKey}`} kind="stt" />}
        {isAdmin && providerActive && <WeeklyDigestSettings />}
        {isAdmin && providerActive && <AiChatDebugDownload />}
      </Layout>
    );
  }
}

export default connect('user,session,httpClient', {})(AiPage);
