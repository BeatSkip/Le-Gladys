const { SYSTEM_VARIABLE_NAMES } = require('../../utils/constants');

/**
 * @description The id of the active TTS provider: the TTS_ACTIVE_PROVIDER
 * system variable, else the first available provider. The single place that
 * reads the variable — the dispatcher, the configuration endpoint and the
 * consumers deciding what a failure means all go through it.
 * @returns {Promise<string|null>} Resolve with a service name, null when no provider exists.
 * @example
 * const provider = await gladys.tts.getActiveProvider();
 */
async function getActiveProvider() {
  const selected = await this.variable.getValue(SYSTEM_VARIABLE_NAMES.TTS_ACTIVE_PROVIDER);
  if (selected) {
    return selected;
  }
  // nothing selected: the first available provider, or none
  const [first] = this.getProviders();
  return first ? first.provider : null;
}

module.exports = {
  getActiveProvider,
};
