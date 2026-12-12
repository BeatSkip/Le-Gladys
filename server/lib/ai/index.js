const { EVENTS, JOB_TYPES, SYSTEM_VARIABLE_NAMES } = require('../../utils/constants');
const { eventFunctionWrapper } = require('../../utils/functionsWrapper');
const logger = require('../../utils/logger');
const { mcpToolsToChatApiFormat, toolNameFromIntent } = require('../../services/mcp/lib/mcpToolsToChatApiFormat');

const { aiChat, getActiveProvider } = require('./ai.aiChat');
const {
  forwardMessageToAiChat,
  getMcpHandler,
  formatToolResultForChat,
  buildSystemPromptWithCurrentTime,
} = require('./ai.forwardMessageToAiChat');
const { classifyAiChatToolCategories } = require('./ai.classifyAiChatToolCategories');
const { getAiChatDebugContext } = require('./ai.getAiChatDebugContext');
const { getAiChatModels, getProviderTools } = require('./ai.getAiChatModels');
const { buildWeeklyDigestData } = require('./ai.buildWeeklyDigestData');
const { sendWeeklyDigest } = require('./ai.sendWeeklyDigest');
const { scheduleWeeklyDigest } = require('./ai.scheduleWeeklyDigest');
const { processVoiceMessage } = require('./ai.processVoiceMessage');

const DEFAULT_TIMEZONE = 'Europe/Paris';

// The AI assistant of the instance: one selected provider (AI_PROVIDER, any
// service exposing ai.chat — the built-in mistral service or an external
// integration of type "ai") serves the chat loop, the intent router, the
// scene ai.ask action, the weekly digest and the voice assistant.
const Ai = function Ai(variable, event, scheduler, message, user, serviceManager, job, device, stt, tts) {
  this.variable = variable;
  this.event = event;
  this.scheduler = scheduler;
  this.message = message;
  this.user = user;
  this.serviceManager = serviceManager;
  this.job = job;
  this.device = device;
  this.stt = stt;
  this.tts = tts;
  // attached post-construction (circular with the scene manager)
  this.scene = null;
  this.weeklyDigestSchedule = null;
  this.sendWeeklyDigest = this.job.wrapper(JOB_TYPES.AI_WEEKLY_DIGEST, this.sendWeeklyDigest.bind(this));
  this.event.on(EVENTS.MESSAGE.NEW_FOR_OPEN_AI, eventFunctionWrapper(this.forwardMessageToAiChat.bind(this)));
  this.event.on(EVENTS.AI.SEND_WEEKLY_DIGEST, eventFunctionWrapper(this.sendWeeklyDigest.bind(this)));
};

/**
 * @description Start the AI module (weekly digest schedule).
 * @returns {Promise<void>} Resolves when started.
 * @example
 * await ai.init();
 */
Ai.prototype.init = async function init() {
  try {
    await this.scheduleWeeklyDigest();
  } catch (e) {
    logger.warn('Weekly digest scheduling failed during init', e);
  }
};

/**
 * @description Whether an AI provider is selected.
 * @returns {Promise<boolean>} True when configured.
 * @example
 * await ai.isConfigured();
 */
Ai.prototype.isConfigured = async function isConfigured() {
  return Boolean(await this.variable.getValue(SYSTEM_VARIABLE_NAMES.AI_PROVIDER));
};

/**
 * @description MCP tools of a user (the home tools of the assistant).
 * @param {string} userId - User id.
 * @returns {Promise<Array<object>>} Tools.
 * @example
 * await ai.getMcpTools(userId);
 */
Ai.prototype.getMcpTools = function getMcpTools(userId) {
  return getMcpHandler(this.serviceManager).getAllTools(userId);
};

/**
 * @description System prompt of the assistant with the current local time.
 * @param {object} [options] - Options.
 * @param {boolean} [options.includeSceneRules] - Include the scene creation rules.
 * @returns {Promise<string>} Prompt.
 * @example
 * await ai.buildSystemPrompt({ includeSceneRules: false });
 */
Ai.prototype.buildSystemPrompt = async function buildSystemPrompt({ includeSceneRules = false } = {}) {
  const timezone = (await this.variable.getValue(SYSTEM_VARIABLE_NAMES.TIMEZONE)) || DEFAULT_TIMEZONE;
  return buildSystemPromptWithCurrentTime(timezone, new Date(), { includeSceneRules });
};

Ai.prototype.toolNameFromIntent = toolNameFromIntent;
Ai.prototype.mcpToolsToChatApiFormat = mcpToolsToChatApiFormat;
Ai.prototype.formatToolResult = formatToolResultForChat;

Ai.prototype.aiChat = aiChat;
Ai.prototype.getActiveProvider = getActiveProvider;
Ai.prototype.forwardMessageToAiChat = forwardMessageToAiChat;
Ai.prototype.classifyAiChatToolCategories = classifyAiChatToolCategories;
Ai.prototype.getAiChatDebugContext = getAiChatDebugContext;
Ai.prototype.getAiChatModels = getAiChatModels;
Ai.prototype.getProviderTools = getProviderTools;
Ai.prototype.buildWeeklyDigestData = buildWeeklyDigestData;
Ai.prototype.sendWeeklyDigest = sendWeeklyDigest;
Ai.prototype.scheduleWeeklyDigest = scheduleWeeklyDigest;
Ai.prototype.processVoiceMessage = processVoiceMessage;

module.exports = Ai;
