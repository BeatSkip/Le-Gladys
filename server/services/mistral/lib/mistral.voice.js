const logger = require('../../../utils/logger');
const { ForbiddenError, NotFoundError, TooManyRequests } = require('../../../utils/coreErrors');
const { VOICE_SESSION_MAX_PER_USER, VOICE_SESSION_FALLBACK_TTL_MS } = require('./constants');

const VOICE_INSTRUCTIONS_SUFFIX = [
  'You are speaking, not writing: answer in one or two short sentences, with no markdown, no lists, no emoji and no URLs.',
  'Act on the home with the tools, never pretend an action was done without calling the tool.',
  'Answer in the language the user speaks.',
].join('\n');

/**
 * @description Registry of the realtime voice agent sessions opened through
 * Gladys. The media path (browser ↔ Mistral, over WebRTC) never crosses the
 * Gladys server; what crosses it is the session creation (the API key stays
 * here) and every tool call, executed with the permissions of the user who
 * opened the session — a session id alone is not enough to run a tool.
 * @param {object} deps - Dependencies.
 * @param {Function} deps.getClient - Returns the Mistral client.
 * @param {Function} deps.getMcpTools - (userId) => Promise<Array<object>> MCP tools of the user.
 * @param {Function} deps.toolNameFromIntent - MCP intent → function name.
 * @param {Function} deps.mcpToolsToChatApiFormat - MCP tools → chat function tools.
 * @param {Function} deps.formatToolResult - Tool result → text for the model.
 * @param {Function} deps.buildInstructions - (user) => Promise<string> system prompt.
 * @param {Function} deps.getSessionConfig - () => Promise<object> models, voice, built-in tools.
 * @example
 * const voice = new MistralVoiceSessions(deps);
 */
function MistralVoiceSessions(deps) {
  this.deps = deps;
  // sessionId -> { userId, expiresAt, toolCallbacks: Map<name, cb> }
  this.sessions = new Map();
}

/**
 * @description Forget expired sessions.
 * @example
 * voice.purge();
 */
MistralVoiceSessions.prototype.purge = function purge() {
  const now = Date.now();
  this.sessions.forEach((session, id) => {
    if (session.expiresAt <= now) {
      this.sessions.delete(id);
    }
  });
};

/**
 * @description Open a realtime voice agent session for a user.
 * @param {object} user - Gladys user opening the session.
 * @param {object} [options] - Options.
 * @param {string} [options.roomName] - Room the device stands in (satellite mode).
 * @returns {Promise<object>} What the browser needs to connect: id, participantToken, serverUrl, expiresAt, toolNames.
 * @example
 * await voice.createSession(user, { roomName: 'Kitchen' });
 */
MistralVoiceSessions.prototype.createSession = async function createSession(user, { roomName } = {}) {
  this.purge();
  const openForUser = [...this.sessions.values()].filter((session) => session.userId === user.id).length;
  if (openForUser >= VOICE_SESSION_MAX_PER_USER) {
    throw new TooManyRequests('VOICE_SESSION_LIMIT_REACHED');
  }
  const config = await this.deps.getSessionConfig();
  const mcpTools = await this.deps.getMcpTools(user.id);
  const functionTools = this.deps.mcpToolsToChatApiFormat(mcpTools).map((tool) => ({
    type: 'function',
    function: tool.function,
    // the agent says something short while a tool runs (a scene, a camera)
    filler: { type: 'generated' },
  }));
  const builtInTools = [];
  if (config.webSearchEnabled) {
    builtInTools.push({ type: 'web_search' });
  }
  if (config.libraryId) {
    builtInTools.push({ type: 'document_library', library_ids: [config.libraryId] });
  }

  let instructions = await this.deps.buildInstructions(user);
  if (roomName) {
    instructions += `\n\nThe user is talking from the room "${roomName}": when they do not name a room, they mean this one.`;
  }
  instructions += `\n\n${VOICE_INSTRUCTIONS_SUFFIX}`;

  const body = {
    instructions,
    llm: { model: config.llmModel },
    stt: {
      model: config.sttModel,
      language: user.language || null,
      // room and device names are what a generic transcription gets wrong
      context_bias: config.contextBias,
    },
    tts: { model: config.ttsModel, voice_id: config.voiceId },
    turn: { allow_interruptions: true },
    tools: [...functionTools, ...builtInTools],
  };
  const response = await this.deps.getClient().createVoiceSession(body);
  const sessionId = response.id;
  const expiresAt = response.expires_at
    ? new Date(response.expires_at).getTime()
    : Date.now() + VOICE_SESSION_FALLBACK_TTL_MS;
  this.sessions.set(sessionId, {
    userId: user.id,
    expiresAt,
    toolCallbacks: new Map(mcpTools.map((tool) => [this.deps.toolNameFromIntent(tool.intent), tool.cb])),
  });
  logger.info(`Mistral voice: session ${sessionId} opened for user ${user.id} (${functionTools.length} tools)`);
  return {
    id: sessionId,
    participantToken: response.participant_token,
    serverUrl: response.server_url,
    createdAt: response.created_at,
    expiresAt: response.expires_at,
    // the browser registers one handler per function tool: each forwards to
    // executeTool below
    toolNames: functionTools.map((tool) => tool.function.name),
  };
};

/**
 * @description Get a session, checking it belongs to the user.
 * @param {object} user - Gladys user.
 * @param {string} sessionId - Session id.
 * @returns {object} Session.
 * @example
 * voice.getOwnSession(user, 'sess-id');
 */
MistralVoiceSessions.prototype.getOwnSession = function getOwnSession(user, sessionId) {
  this.purge();
  const session = this.sessions.get(sessionId);
  if (!session) {
    throw new NotFoundError('VOICE_SESSION_NOT_FOUND');
  }
  if (session.userId !== user.id) {
    throw new ForbiddenError('VOICE_SESSION_NOT_OWNED');
  }
  return session;
};

/**
 * @description Execute a function tool requested by the voice agent.
 * @param {object} user - Gladys user (must own the session).
 * @param {string} sessionId - Session id.
 * @param {string} name - Function name.
 * @param {object} args - Function arguments.
 * @returns {Promise<{result: string}>} Text given back to the agent.
 * @example
 * await voice.executeTool(user, 'sess-id', 'device_set', { name: 'Kitchen light', value: 1 });
 */
MistralVoiceSessions.prototype.executeTool = async function executeTool(user, sessionId, name, args) {
  const session = this.getOwnSession(user, sessionId);
  const cb = session.toolCallbacks.get(name);
  if (!cb) {
    return { result: `Unknown tool: ${name}` };
  }
  logger.info(`Mistral voice: session ${sessionId} runs tool ${name}`);
  try {
    const toolResult = await cb(args && typeof args === 'object' ? args : {});
    return { result: this.deps.formatToolResult(toolResult) };
  } catch (e) {
    logger.warn(`Mistral voice: tool ${name} failed: ${e.message}`);
    return { result: `Error while running tool "${name}": ${e.message}` };
  }
};

/**
 * @description Close a session.
 * @param {object} user - Gladys user (must own the session).
 * @param {string} sessionId - Session id.
 * @returns {Promise<void>} Resolves when closed.
 * @example
 * await voice.closeSession(user, 'sess-id');
 */
MistralVoiceSessions.prototype.closeSession = async function closeSession(user, sessionId) {
  this.getOwnSession(user, sessionId);
  this.sessions.delete(sessionId);
  try {
    await this.deps.getClient().closeVoiceSession(sessionId);
  } catch (e) {
    // already expired or closed by the agent: nothing left to free
    logger.debug(`Mistral voice: closing session ${sessionId} failed: ${e.message}`);
  }
};

/**
 * @description Close every open session (service stop).
 * @returns {Promise<void>} Resolves when all are closed.
 * @example
 * await voice.closeAll();
 */
MistralVoiceSessions.prototype.closeAll = async function closeAll() {
  const ids = [...this.sessions.keys()];
  this.sessions.clear();
  await Promise.all(
    ids.map((id) =>
      this.deps
        .getClient()
        .closeVoiceSession(id)
        .catch(() => null),
    ),
  );
};

module.exports = {
  MistralVoiceSessions,
};
