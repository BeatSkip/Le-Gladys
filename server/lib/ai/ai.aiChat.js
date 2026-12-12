const logger = require('../../utils/logger');
const { ExternalIntegrationUnavailableError } = require('../../utils/coreErrors');
const { SYSTEM_VARIABLE_NAMES } = require('../../utils/constants');

/**
 * @description Describe an AI chat request error for the logs, without the
 * request itself (it carries the user messages and the home description).
 * @param {Error} e - Error thrown while asking the AI.
 * @returns {string} Description of the error, safe to log.
 * @example
 * describeAiChatError(new Error('MISTRAL_UNAVAILABLE'));
 */
function describeAiChatError(e) {
  return (e && (e.stack || e.message)) || String(e);
}

/**
 * @public
 * @description Return the selected AI provider service, or null when no
 * provider is selected. Any service exposing ai.chat qualifies: a built-in
 * one (mistral) or an external integration of type "ai".
 * @returns {Promise<{selector: string, service: object}|null>} Provider.
 * @example
 * await ai.getActiveProvider();
 */
async function getActiveProvider() {
  const selector = await this.variable.getValue(SYSTEM_VARIABLE_NAMES.AI_PROVIDER);
  if (!selector) {
    return null;
  }
  const service = this.serviceManager.getService(selector);
  if (!service || !service.ai || typeof service.ai.chat !== 'function') {
    // same family as a stopped or disconnected provider: the chat loop
    // answers with the dedicated "provider unavailable" reply
    logger.warn(`aiChat: selected AI provider ${selector} is not available`);
    throw new ExternalIntegrationUnavailableError('AI_PROVIDER_NOT_AVAILABLE');
  }
  return { selector, service };
}

/**
 * @public
 * @description Ask the selected AI provider. All the AI traffic funnels
 * here (chat tool-calling loop, intent router, scene ai.ask, weekly
 * digest). No silent fallback: a broken provider fails the request —
 * choosing a provider can be a privacy decision.
 * @param {object} body - OpenAI-compatible chat request body.
 * @returns {Promise<object>} Chat completion-like response.
 * @example
 * aiChat({ messages: [{ role: 'user', content: 'Hello' }] });
 */
async function aiChat(body) {
  const provider = await this.getActiveProvider();
  if (!provider) {
    throw new ExternalIntegrationUnavailableError('NO_AI_PROVIDER');
  }
  // model ids are provider vocabulary: only a provider declaring it accepts
  // them (the chat model selector lists its models) receives the field
  if (body.model && !provider.service.ai.acceptsModel) {
    const { model, ...requestForProvider } = body;
    logger.debug(`aiChat: dropping model=${model} before relaying to AI provider ${provider.selector}`);
    return provider.service.ai.chat(requestForProvider);
  }
  return provider.service.ai.chat(body);
}

module.exports = {
  aiChat,
  getActiveProvider,
  describeAiChatError,
};
