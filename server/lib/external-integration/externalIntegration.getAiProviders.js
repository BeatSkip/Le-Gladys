// built-in services that can be the AI provider of the instance
const BUILT_IN_AI_PROVIDERS = ['mistral'];
const BUILT_IN_AI_PROVIDER_NAMES = { mistral: 'Mistral AI' };

/**
 * @description List the installed AI provider integrations (manifest type
 * "ai"): the candidates of the AI provider selection, after the built-in
 * providers (Mistral AI).
 * @returns {Promise<Array>} Resolve with the list of AI providers.
 * @example
 * const providers = await gladys.externalIntegration.getAiProviders();
 */
async function getAiProviders() {
  const integrations = await this.get();
  const external = integrations
    .filter((integration) => integration.manifest && integration.manifest.type === 'ai')
    .map((integration) => ({
      selector: integration.selector,
      name: (integration.manifest && integration.manifest.name) || integration.name,
      status: integration.status,
    }));
  // built-in services exposing ai.chat (mistral) come first
  const builtIn = BUILT_IN_AI_PROVIDERS.filter((name) => {
    const service = this.stateManager.get('service', name);
    return Boolean(service && service.ai && typeof service.ai.chat === 'function');
  }).map((name) => ({ selector: name, name: BUILT_IN_AI_PROVIDER_NAMES[name] || name, status: 'running', builtIn: true }));
  return [...builtIn, ...external];
}

module.exports = {
  getAiProviders,
  BUILT_IN_AI_PROVIDERS,
};
