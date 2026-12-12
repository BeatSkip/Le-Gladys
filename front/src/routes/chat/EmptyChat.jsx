import { Component } from 'preact';
import { Text } from 'preact-i18n';
import { Link } from 'preact-router/match';
import { connect } from 'unistore/preact';
import get from 'get-value';

import { USER_ROLE } from '../../../../server/utils/constants';
import style from './style.css';

const AI_SETTINGS_URL = '/dashboard/integration/communication/openai';

class EmptyChat extends Component {
  state = {
    providerActive: null
  };

  // null = unknown: the setup card only shows once the absence of an AI
  // provider is confirmed, a network error keeps the regular empty state
  fetchAiProvider = async () => {
    try {
      const response = await this.props.httpClient.get('/api/v1/ai_provider');
      this.setState({ providerActive: Boolean(response.selector) });
    } catch (e) {
      console.error(e);
    }
  };

  componentDidMount() {
    this.fetchAiProvider();
  }

  render({ user }, { providerActive }) {
    // Without an AI provider the chat only understands simple commands:
    // instead of a dead end, say how to give it a brain.
    if (providerActive === false) {
      const isAdmin = get(user, 'role') === USER_ROLE.ADMIN;
      return (
        <div class={style.emptyChatUpsellScroll}>
          <div class={style.emptyChatUpsell}>
            <div class="card">
              <div class="card-body text-center">
                <i class="fe fe-message-circle h1 text-primary" />
                <h3 class="mt-2">
                  <Text id="chat.noAiProvider.title" />
                </h3>
                <p class="text-muted">
                  <Text id={isAdmin ? 'chat.noAiProvider.descriptionAdmin' : 'chat.noAiProvider.descriptionUser'} />
                </p>
                {isAdmin && (
                  <Link href={AI_SETTINGS_URL} class="btn btn-primary">
                    <Text id="chat.noAiProvider.button" />
                  </Link>
                )}
              </div>
            </div>
          </div>
        </div>
      );
    }

    return (
      <div class={style.emptyChatState}>
        <img src="/assets/images/undraw_typing.svg" class={style.emptyChatImage} />
        <p class={style.emptyChatText}>
          <Text id="chat.emptyStateMessage" />
        </p>
      </div>
    );
  }
}

export default connect('httpClient,user', {})(EmptyChat);
