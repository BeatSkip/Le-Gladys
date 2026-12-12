/**
 * @public
 * @description Models offered by the chat model selector: the catalog of
 * the selected AI provider when it has one (Mistral lists the models of
 * the account), none otherwise (the provider picks its model itself).
 * @returns {Promise<{models: Array<object>}>} Models.
 * @example
 * await ai.getAiChatModels();
 */
async function getAiChatModels() {
  let provider = null;
  try {
    provider = await this.getActiveProvider();
  } catch (e) {
    return { models: [] };
  }
  if (!provider || typeof provider.service.ai.getModels !== 'function') {
    return { models: [] };
  }
  return { models: await provider.service.ai.getModels() };
}

/**
 * @public
 * @description Tools the selected AI provider adds to the chat loop.
 * @returns {Promise<Array<{definition: object, cb: Function}>>} Tools.
 * @example
 * await ai.getProviderTools();
 */
async function getProviderTools() {
  const provider = await this.getActiveProvider();
  if (!provider || typeof provider.service.ai.getTools !== 'function') {
    return [];
  }
  return provider.service.ai.getTools();
}

module.exports = {
  getAiChatModels,
  getProviderTools,
};
