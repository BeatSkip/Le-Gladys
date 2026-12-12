const db = require('../../models');
const { Error422 } = require('../../utils/httpErrors');
const { SYSTEM_VARIABLE_NAMES } = require('../../utils/constants');

// built-in services have no manifest to read a display name from
const BUILT_IN_PROVIDER_NAMES = { mistral: 'Mistral AI' };

/**
 * @description List the speech-to-text providers: every running service
 * (built-in, like mistral, or an external integration) exposing
 * stt.transcribe.
 * @returns {Array<{provider: string}>} Providers.
 * @example
 * stt.getProviders();
 */
function getProviders() {
  return this.stateManager
    .getAllKeys('service')
    .filter((serviceName) => {
      const service = this.service.getService(serviceName);
      return Boolean(service && service.stt && typeof service.stt.transcribe === 'function');
    })
    .map((provider) => ({ provider }));
}

/**
 * @description Active provider: the one an administrator selected, else
 * the first available one, else null (no speech-to-text on this instance).
 * @returns {Promise<string|null>} Provider name.
 * @example
 * await stt.getActiveProvider();
 */
async function getActiveProvider() {
  const selected = await this.variable.getValue(SYSTEM_VARIABLE_NAMES.STT_ACTIVE_PROVIDER);
  if (selected) {
    return selected;
  }
  const [first] = this.getProviders();
  return first ? first.provider : null;
}

/**
 * @description Select the active provider.
 * @param {string} provider - Provider name.
 * @returns {Promise<object>} New configuration.
 * @example
 * await stt.setActiveProvider('mistral');
 */
async function setActiveProvider(provider) {
  const known = this.getProviders().some((availableProvider) => availableProvider.provider === provider);
  if (!known) {
    throw new Error422(`STT provider "${provider}" is not available`);
  }
  await this.variable.setValue(SYSTEM_VARIABLE_NAMES.STT_ACTIVE_PROVIDER, provider);
  return this.getProviderConfiguration();
}

/**
 * @description Providers and the active one, for the settings page.
 * @returns {Promise<object>} Configuration.
 * @example
 * await stt.getProviderConfiguration();
 */
async function getProviderConfiguration() {
  const providers = this.getProviders();
  const names = providers.map(({ provider }) => provider);
  const services =
    names.length > 0
      ? await db.Service.findAll({ where: { name: names }, attributes: ['name', 'selector', 'manifest', 'status'] })
      : [];
  const servicesByName = new Map(services.map((service) => [service.name, service]));
  return {
    active: await this.getActiveProvider(),
    providers: providers.map(({ provider }) => {
      const service = servicesByName.get(provider);
      return {
        provider,
        name: (service && service.manifest && service.manifest.name) || BUILT_IN_PROVIDER_NAMES[provider] || provider,
        selector: (service && service.selector) || provider,
        status: (service && service.status) || null,
      };
    }),
  };
}

module.exports = {
  getProviders,
  getActiveProvider,
  setActiveProvider,
  getProviderConfiguration,
};
