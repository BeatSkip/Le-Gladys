const { CHAT_REQUEST_FIELDS, VARIABLES } = require('./constants');

const MISTRAL_TOOL_CALL_ID_REGEX = /^[a-zA-Z0-9]{9}$/;

/**
 * @description Whether a chat request carries an image (vision request).
 * @param {Array<object>} messages - Chat messages.
 * @returns {boolean} True when one message has an image_url part.
 * @example
 * hasImage([{ role: 'user', content: [{ type: 'image_url', image_url: { url } }] }]);
 */
function hasImage(messages) {
  return (messages || []).some(
    (message) => Array.isArray(message.content) && message.content.some((part) => part && part.type === 'image_url'),
  );
}

/**
 * @description Choose the Mistral model of one chat request.
 * @param {object} request - OpenAI-compatible request from the Gladys AI pipeline.
 * @param {string} [request.model] - Model asked by the user in the chat (model selector).
 * @param {string} [request.purpose] - 'chat', 'intent-classification' or 'weekly-digest'.
 * @param {Array<object>} request.messages - Messages.
 * @param {object} models - Configured models, keyed by VARIABLES name.
 * @param {Set<string>} allowedModels - Model ids the API key can use (empty = unknown).
 * @returns {string} Model id.
 * @example
 * selectChatModel({ purpose: 'chat', messages: [] }, models, new Set());
 */
function selectChatModel(request, models, allowedModels) {
  // the router runs before every chat turn: always the small model, whatever
  // the user picked for the answer itself
  if (request.purpose === 'intent-classification') {
    return models[VARIABLES.ROUTER_MODEL];
  }
  // a model picked in the chat wins when the account has it (unknown list =
  // offline at start: trust the pick, Mistral refuses it if it is wrong)
  const picked = request.model && request.model !== 'auto' ? String(request.model) : null;
  if (picked && (allowedModels.size === 0 || allowedModels.has(picked))) {
    return picked;
  }
  return hasImage(request.messages) ? models[VARIABLES.VISION_MODEL] : models[VARIABLES.CHAT_MODEL];
}

/**
 * @description Mistral only accepts its own 9-character tool call ids. A
 * history built elsewhere (an id the core made up for a malformed call)
 * would make the whole request fail: such ids are rewritten consistently
 * between the assistant tool_calls and the tool results.
 * @param {Array<object>} messages - Chat messages.
 * @returns {Array<object>} Messages accepted by Mistral.
 * @example
 * normalizeMessages([{ role: 'tool', tool_call_id: 'unknown', content: 'x' }]);
 */
function normalizeMessages(messages) {
  const idMap = new Map();
  let counter = 0;
  const mapId = (id) => {
    if (id && MISTRAL_TOOL_CALL_ID_REGEX.test(id)) {
      return id;
    }
    const key = id || `__missing_${counter}`;
    if (!idMap.has(key)) {
      counter += 1;
      idMap.set(key, `gl${String(counter).padStart(7, '0')}`);
    }
    return idMap.get(key);
  };
  return (messages || []).map((message) => {
    if (message.role === 'assistant' && Array.isArray(message.tool_calls) && message.tool_calls.length > 0) {
      return {
        ...message,
        content: message.content || '',
        tool_calls: message.tool_calls.map((call) => ({ ...call, id: mapId(call.id) })),
      };
    }
    if (message.role === 'tool') {
      return { ...message, tool_call_id: mapId(message.tool_call_id) };
    }
    return message;
  });
}

/**
 * @description Build the Mistral chat completion body from a Gladys AI request.
 * @param {object} request - OpenAI-compatible request (with Gladys hints).
 * @param {object} models - Configured models, keyed by VARIABLES name.
 * @param {Set<string>} allowedModels - Model ids the API key can use.
 * @returns {object} Mistral request body.
 * @example
 * buildChatBody({ messages: [], purpose: 'chat' }, models, new Set());
 */
function buildChatBody(request, models, allowedModels) {
  const body = {};
  CHAT_REQUEST_FIELDS.forEach((field) => {
    if (request[field] !== undefined && request[field] !== null) {
      body[field] = request[field];
    }
  });
  body.model = selectChatModel(request, models, allowedModels);
  body.messages = normalizeMessages(request.messages);
  if (!Array.isArray(body.tools) || body.tools.length === 0) {
    delete body.tools;
    delete body.tool_choice;
  }
  return body;
}

/**
 * @description Normalize a Mistral completion to the shape the Gladys loop
 * reads: content as a string (reasoning models answer with chunks, only
 * the text chunks are kept), tool call arguments as strings.
 * @param {object} completion - Mistral completion.
 * @returns {object} OpenAI-compatible completion.
 * @example
 * normalizeCompletion({ choices: [{ message: { role: 'assistant', content: 'Hi' } }] });
 */
function normalizeCompletion(completion) {
  const choices = ((completion && completion.choices) || []).map((choice) => {
    const message = (choice && choice.message) || {};
    let { content } = message;
    if (Array.isArray(content)) {
      content = content
        .filter((chunk) => chunk && chunk.type === 'text')
        .map((chunk) => chunk.text)
        .join('');
    }
    const toolCalls = Array.isArray(message.tool_calls)
      ? message.tool_calls.map((call) => ({
          id: call.id,
          type: 'function',
          function: {
            name: call.function && call.function.name,
            arguments:
              call.function && typeof call.function.arguments === 'string'
                ? call.function.arguments
                : JSON.stringify((call.function && call.function.arguments) || {}),
          },
        }))
      : undefined;
    return {
      ...choice,
      message: {
        role: 'assistant',
        content: content === undefined ? null : content,
        ...(toolCalls && toolCalls.length > 0 ? { tool_calls: toolCalls } : {}),
      },
    };
  });
  return { ...completion, choices };
}

module.exports = {
  VARIABLES,
  hasImage,
  selectChatModel,
  normalizeMessages,
  buildChatBody,
  normalizeCompletion,
};
