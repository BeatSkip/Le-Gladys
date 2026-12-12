const { expect } = require('chai');
const sinon = require('sinon').createSandbox();

const { fake } = sinon;

const { aiChat, getActiveProvider, describeAiChatError } = require('../../../lib/ai/ai.aiChat');
const { SYSTEM_VARIABLE_NAMES } = require('../../../utils/constants');
const { ExternalIntegrationUnavailableError } = require('../../../utils/coreErrors');

/**
 * @description Build an Ai-like context with one service registered.
 * @param {string|null} selected - Value of AI_PROVIDER.
 * @param {object|null} service - Service returned by the service manager.
 * @returns {object} Context.
 * @example
 * const ctx = buildContext('mistral', { ai: { chat } });
 */
function buildContext(selected, service) {
  const ctx = {
    variable: {
      getValue: fake((name) => Promise.resolve(name === SYSTEM_VARIABLE_NAMES.AI_PROVIDER ? selected : null)),
    },
    serviceManager: { getService: fake.returns(service) },
  };
  ctx.getActiveProvider = getActiveProvider.bind(ctx);
  return ctx;
}

describe('ai.aiChat', () => {
  it('should fail with NO_AI_PROVIDER when no provider is selected', async () => {
    const ctx = buildContext(null, null);
    try {
      await aiChat.call(ctx, { messages: [] });
      expect.fail('should have thrown');
    } catch (e) {
      expect(e).to.be.instanceOf(ExternalIntegrationUnavailableError);
      expect(e.message).to.equal('NO_AI_PROVIDER');
    }
  });

  it('should fail when the selected provider is not available, without fallback', async () => {
    const ctx = buildContext('ext-gone', null);
    try {
      await aiChat.call(ctx, { messages: [] });
      expect.fail('should have thrown');
    } catch (e) {
      expect(e).to.be.instanceOf(ExternalIntegrationUnavailableError);
      expect(e.message).to.equal('AI_PROVIDER_NOT_AVAILABLE');
    }
  });

  it('should pass the model to a provider that accepts model ids', async () => {
    const chat = fake.resolves({ choices: [] });
    const ctx = buildContext('mistral', { ai: { chat, acceptsModel: true } });
    const result = await aiChat.call(ctx, { messages: [], model: 'mistral-large-latest', purpose: 'chat' });
    expect(result).to.deep.equal({ choices: [] });
    expect(chat.firstCall.args[0]).to.deep.equal({ messages: [], model: 'mistral-large-latest', purpose: 'chat' });
  });

  it('should strip the model for a provider choosing its model itself', async () => {
    const chat = fake.resolves({ choices: [] });
    const ctx = buildContext('ext-llm', { ai: { chat } });
    await aiChat.call(ctx, { messages: [], model: 'some-model', purpose: 'chat' });
    expect(chat.firstCall.args[0]).to.deep.equal({ messages: [], purpose: 'chat' });
  });

  it('should propagate a provider error', async () => {
    const ctx = buildContext('mistral', { ai: { chat: fake.rejects(new Error('boom')), acceptsModel: true } });
    try {
      await aiChat.call(ctx, { messages: [] });
      expect.fail('should have thrown');
    } catch (e) {
      expect(e.message).to.equal('boom');
    }
  });

  it('should describe an error for the logs', () => {
    expect(describeAiChatError({ message: 'oops' })).to.equal('oops');
    expect(describeAiChatError('raw')).to.equal('raw');
  });
});
