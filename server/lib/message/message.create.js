const db = require('../../models');
const { EVENTS, SYSTEM_VARIABLE_NAMES } = require('../../utils/constants');
const { getPreviousQuestionsForUser } = require('./message.getPreviousQuestionsForUser');

/**
 * @public
 * @description Handle a new message sent by a user to Gladys.
 * @param {object} message - A message sent by a user.
 * @returns {Promise<object>} Resolve with created message.
 * @example
 * message.create(message);
 */
async function create(message) {
  const context = {
    user: message.user,
  };
  // the AI path is engaged when an AI provider is selected (AI_PROVIDER:
  // the built-in mistral service or an external "ai" integration)
  const aiProviderSelector = await this.variable.getValue(SYSTEM_VARIABLE_NAMES.AI_PROVIDER);
  const aiConfigured = aiProviderSelector !== null;

  const messageToInsert = {
    text: message.text,
    sender_id: message.user.id,
    receiver_id: null,
    is_read: true,
    id: message.id,
  };

  if (aiConfigured) {
    const previousQuestions = await getPreviousQuestionsForUser(message.user.id);
    this.event.emit(EVENTS.MESSAGE.NEW_FOR_OPEN_AI, { message, previousQuestions, context });
  }

  await db.Message.create(messageToInsert);

  if (!aiConfigured) {
    await this.replyByIntent(message, 'openai.provider-required', context);
  }

  return {
    message,
  };
}

module.exports = {
  create,
};
