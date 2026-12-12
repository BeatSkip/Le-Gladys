const logger = require('../../utils/logger');
const { ServiceNotConfiguredError, BadParameters } = require('../../utils/coreErrors');
const { SYSTEM_VARIABLE_NAMES } = require('../../utils/constants');
const { MistralClient } = require('./lib/mistral.client');
const { buildChatBody, normalizeCompletion } = require('./lib/mistral.chat');
const { MistralVoiceSessions } = require('./lib/mistral.voice');
const { ELECTRICITY_BILL_SCHEMA, ELECTRICITY_BILL_PROMPT } = require('./lib/mistral.bill');
const {
  VARIABLES,
  DEFAULT_API_URL,
  DEFAULT_MODELS,
  DEFAULT_VOICES,
  FALLBACK_VOICE,
  TIMEOUTS_MS,
  PROVIDER_TOOLS,
  MAX_DOCUMENT_SIZE_BYTES,
  MAX_AUDIO_SIZE_BYTES,
} = require('./lib/constants');
const MistralController = require('./api/mistral.controller');

const MAX_CONTEXT_BIAS_TERMS = 100;
const SERVICE_NAME = 'mistral';

module.exports = function MistralService(gladys, serviceId) {
  let client = null;
  // replaced by the stored configuration at start
  let config = { models: { ...DEFAULT_MODELS }, ttsVoice: null, webSearchEnabled: false, libraryId: null };
  // model ids the key can use, refreshed at start: lets the chat model
  // selector refuse a model the account does not have
  let availableModels = [];

  /**
   * @description Read the whole configuration from the service variables.
   * @returns {Promise<object>} Configuration (the API key itself is never returned to the front).
   * @example
   * await loadConfiguration();
   */
  async function loadConfiguration() {
    const values = {};
    await Promise.all(
      Object.values(VARIABLES).map(async (name) => {
        values[name] = await gladys.variable.getValue(name, serviceId);
      }),
    );
    const models = {};
    Object.keys(DEFAULT_MODELS).forEach((name) => {
      models[name] = values[name] || DEFAULT_MODELS[name];
    });
    return {
      apiKey: values[VARIABLES.API_KEY],
      apiUrl: values[VARIABLES.API_URL] || DEFAULT_API_URL,
      models,
      ttsVoice: values[VARIABLES.TTS_VOICE] || null,
      webSearchEnabled: values[VARIABLES.WEB_SEARCH_ENABLED] === 'true',
      libraryId: values[VARIABLES.LIBRARY_ID] || null,
    };
  }

  /**
   * @description Return the Mistral client, failing clearly when not configured.
   * @returns {object} Client.
   * @example
   * getClient().listModels();
   */
  function getClient() {
    if (!client) {
      throw new ServiceNotConfiguredError('MISTRAL_NOT_CONFIGURED');
    }
    return client;
  }

  /**
   * @description Names worth biasing the transcription towards: rooms,
   * devices and scenes are proper nouns a generic model gets wrong.
   * @returns {Promise<Array<string>>} Terms.
   * @example
   * await getContextBias();
   */
  async function getContextBias() {
    try {
      const [rooms, scenes] = await Promise.all([gladys.room.getAll(), gladys.scene.get()]);
      const devices = gladys.stateManager.getAllKeys('device').map((key) => gladys.stateManager.get('device', key));
      const names = [...rooms, ...scenes, ...devices].map((item) => item && item.name).filter(Boolean);
      return [...new Set(names)].slice(0, MAX_CONTEXT_BIAS_TERMS);
    } catch (e) {
      logger.debug(`Mistral: no context bias (${e.message})`);
      return [];
    }
  }

  /**
   * @description Configuration as shown on the settings page.
   * @returns {Promise<object>} Public configuration.
   * @example
   * await getPublicConfiguration();
   */
  async function getPublicConfiguration() {
    const current = await loadConfiguration();
    return {
      configured: Boolean(current.apiKey),
      connected: Boolean(client),
      apiUrl: current.apiUrl,
      models: current.models,
      defaultModels: DEFAULT_MODELS,
      ttsVoice: current.ttsVoice,
      webSearchEnabled: current.webSearchEnabled,
      libraryId: current.libraryId,
    };
  }

  // ------------------------------------------------------------ voice ---

  const voiceSessions = new MistralVoiceSessions({
    getClient: () => getClient(),
    getMcpTools: (userId) => gladys.ai.getMcpTools(userId),
    toolNameFromIntent: (intent) => gladys.ai.toolNameFromIntent(intent),
    mcpToolsToChatApiFormat: (tools) => gladys.ai.mcpToolsToChatApiFormat(tools),
    formatToolResult: (result) => gladys.ai.formatToolResult(result),
    buildInstructions: () => gladys.ai.buildSystemPrompt({ includeSceneRules: false }),
    getSessionConfig: async () => ({
      llmModel: config.models[VARIABLES.VOICE_AGENT_LLM_MODEL],
      sttModel: config.models[VARIABLES.VOICE_AGENT_STT_MODEL],
      ttsModel: config.models[VARIABLES.TTS_MODEL],
      voiceId: config.ttsVoice || FALLBACK_VOICE,
      webSearchEnabled: config.webSearchEnabled,
      libraryId: config.libraryId,
      contextBias: await getContextBias(),
    }),
  });

  /**
   * @description Make Mistral the provider of every AI capability nobody
   * chose yet: a fresh install with a key works end to end (chat, voice,
   * speech) without visiting three settings pages. An explicit choice made
   * by an administrator is never overwritten.
   * @returns {Promise<void>} Resolves when done.
   * @example
   * await selectAsDefaultProvider();
   */
  async function selectAsDefaultProvider() {
    const defaults = [
      SYSTEM_VARIABLE_NAMES.AI_PROVIDER,
      SYSTEM_VARIABLE_NAMES.TTS_ACTIVE_PROVIDER,
      SYSTEM_VARIABLE_NAMES.STT_ACTIVE_PROVIDER,
    ];
    await Promise.all(
      defaults.map(async (name) => {
        const current = await gladys.variable.getValue(name);
        if (!current) {
          await gladys.variable.setValue(name, SERVICE_NAME);
          logger.info(`Mistral selected as default for ${name}`);
        }
      }),
    );
  }

  /**
   * @public
   * @description Start the service.
   * @returns {Promise<void>} Resolves when started.
   * @example
   * gladys.services.mistral.start();
   */
  async function start() {
    logger.info('Starting Mistral service');
    config = await loadConfiguration();
    if (!config.apiKey) {
      client = null;
      throw new ServiceNotConfiguredError('MISTRAL_NOT_CONFIGURED');
    }
    client = new MistralClient({ apiKey: config.apiKey, baseUrl: config.apiUrl });
    try {
      availableModels = await client.listModels();
    } catch (e) {
      // offline at boot: chat still works, only the model check is skipped
      availableModels = [];
      logger.warn(`Mistral: unable to list models (${e.message})`);
    }
    await selectAsDefaultProvider();
  }

  /**
   * @public
   * @description Stop the service.
   * @returns {Promise<void>} Resolves when stopped.
   * @example
   * gladys.services.mistral.stop();
   */
  async function stop() {
    logger.info('Stopping Mistral service');
    if (client) {
      await voiceSessions.closeAll();
    }
    client = null;
  }

  /**
   * @description Save the configuration and restart the service.
   * @param {object} newConfig - Configuration from the settings page.
   * @returns {Promise<object>} Public configuration.
   * @example
   * await saveConfiguration({ apiKey: 'xxx' });
   */
  async function saveConfiguration(newConfig) {
    const toSave = {
      [VARIABLES.API_URL]: newConfig.apiUrl,
      [VARIABLES.TTS_VOICE]: newConfig.ttsVoice,
      [VARIABLES.WEB_SEARCH_ENABLED]:
        newConfig.webSearchEnabled === undefined ? undefined : String(Boolean(newConfig.webSearchEnabled)),
    };
    // an empty key field means "keep the current key" (it is never sent to the front)
    if (newConfig.apiKey) {
      toSave[VARIABLES.API_KEY] = String(newConfig.apiKey).trim();
    }
    Object.keys(DEFAULT_MODELS).forEach((name) => {
      if (newConfig.models && newConfig.models[name] !== undefined) {
        toSave[name] = newConfig.models[name];
      }
    });
    await Promise.all(
      Object.entries(toSave)
        .filter(([, value]) => value !== undefined)
        .map(([name, value]) =>
          value === null || value === ''
            ? gladys.variable.destroy(name, serviceId)
            : gladys.variable.setValue(name, value, serviceId),
        ),
    );
    await gladys.service.start(SERVICE_NAME);
    return getPublicConfiguration();
  }

  // ---------------------------------------------------------------- AI ---

  /**
   * @description AI provider entry point: one OpenAI-compatible chat
   * request of the Gladys AI pipeline (chat loop, intent router, scene
   * ai.ask, weekly digest).
   * @param {object} request - OpenAI-compatible request with Gladys hints.
   * @returns {Promise<object>} OpenAI-compatible completion.
   * @example
   * await ai.chat({ messages: [{ role: 'user', content: 'Hello' }] });
   */
  async function chat(request) {
    const mistral = getClient();
    const allowed = new Set(availableModels.map((model) => model.id));
    const body = buildChatBody(request, config.models, allowed);
    const timeoutMs =
      request.purpose === 'intent-classification' ? TIMEOUTS_MS.INTENT_CLASSIFICATION : TIMEOUTS_MS.CHAT;
    const completion = await mistral.chatCompletion(body, timeoutMs);
    return normalizeCompletion(completion);
  }

  /**
   * @description Models offered in the chat model selector: the chat-capable
   * models of the account.
   * @returns {Array<object>} Models.
   * @example
   * ai.getModels();
   */
  function getModels() {
    return availableModels
      .filter((model) => !model.capabilities || model.capabilities.completion_chat !== false)
      .filter((model) => !model.deprecation)
      .map((model) => ({
        id: model.id,
        vision: Boolean(model.capabilities && model.capabilities.vision),
        functionCalling: !model.capabilities || model.capabilities.function_calling !== false,
      }))
      .filter((model) => model.functionCalling)
      .sort((a, b) => a.id.localeCompare(b.id));
  }

  /**
   * @description Tools this provider adds to the Gladys tool-calling loop:
   * Mistral web search and the house document library, both run as a
   * one-shot Mistral conversation and returned as plain text.
   * @returns {Array<object>} Tools: { definition (chat function tool), cb }.
   * @example
   * ai.getTools();
   */
  function getTools() {
    if (!client) {
      return [];
    }
    const tools = [];
    if (config.webSearchEnabled) {
      tools.push({
        definition: {
          type: 'function',
          function: {
            name: PROVIDER_TOOLS.WEB_SEARCH,
            description:
              'Search the web for current information that is not about the home: news, opening hours, facts, prices.',
            parameters: {
              type: 'object',
              properties: { query: { type: 'string', description: 'What to search, as a full question' } },
              required: ['query'],
            },
          },
        },
        cb: ({ query }) =>
          getClient().conversation({
            model: config.models[VARIABLES.CHAT_MODEL],
            inputs: String(query || ''),
            tools: [{ type: 'web_search' }],
            instructions: 'Answer briefly with the facts found, and cite the sources.',
          }),
      });
    }
    if (config.libraryId) {
      tools.push({
        definition: {
          type: 'function',
          function: {
            name: PROVIDER_TOOLS.HOUSE_DOCUMENTS,
            description:
              'Search the documents of the house (appliance manuals, warranties, contracts, notes) to answer a question about them.',
            parameters: {
              type: 'object',
              properties: { question: { type: 'string', description: 'The question to answer from the documents' } },
              required: ['question'],
            },
          },
        },
        cb: ({ question }) =>
          getClient().conversation({
            model: config.models[VARIABLES.CHAT_MODEL],
            inputs: String(question || ''),
            tools: [{ type: 'document_library', library_ids: [config.libraryId] }],
            instructions: 'Answer only from the documents found. Say so when they do not contain the answer.',
          }),
      });
    }
    return tools;
  }

  // ----------------------------------------------------------- speech ---

  /**
   * @description TTS provider entry point (see lib/tts).
   * @param {object} params - Parameters.
   * @param {string} params.text - Text to speak.
   * @param {string} [params.language] - Language, picks the default voice.
   * @returns {Promise<{buffer: Buffer, contentType: string, extension: string}>} MP3 clip.
   * @example
   * await tts.synthesize({ text: 'Hello', language: 'en' });
   */
  async function synthesize({ text, language }) {
    const lang = String(language || 'en')
      .slice(0, 2)
      .toLowerCase();
    const buffer = await getClient().speech({
      model: config.models[VARIABLES.TTS_MODEL],
      input: text,
      voiceId: config.ttsVoice || DEFAULT_VOICES[lang] || FALLBACK_VOICE,
      format: 'mp3',
    });
    return { buffer, contentType: 'audio/mpeg', extension: 'mp3' };
  }

  /**
   * @description STT provider entry point (see lib/stt).
   * @param {object} params - Parameters.
   * @param {Buffer} params.audio - Audio bytes.
   * @param {string} [params.contentType] - MIME type.
   * @param {string} [params.language] - Language of the user.
   * @returns {Promise<{text: string}>} Transcription.
   * @example
   * await stt.transcribe({ audio, contentType: 'audio/webm', language: 'fr' });
   */
  async function transcribe({ audio, contentType, language }) {
    if (!Buffer.isBuffer(audio) || audio.length === 0 || audio.length > MAX_AUDIO_SIZE_BYTES) {
      throw new BadParameters('INVALID_AUDIO');
    }
    return getClient().transcribe({
      model: config.models[VARIABLES.STT_MODEL],
      audio,
      contentType,
      language: language ? String(language).slice(0, 2) : undefined,
      contextBias: await getContextBias(),
    });
  }

  // -------------------------------------------------------- documents ---

  /**
   * @description Library of the house documents, created on first use.
   * @returns {Promise<string>} Library id.
   * @example
   * await ensureLibrary();
   */
  async function ensureLibrary() {
    if (config.libraryId) {
      return config.libraryId;
    }
    const library = await getClient().createLibrary('Gladys house documents', 'Manuals and documents of the house');
    await gladys.variable.setValue(VARIABLES.LIBRARY_ID, library.id, serviceId);
    config.libraryId = library.id;
    return library.id;
  }

  /**
   * @description Decode a base64 data URL.
   * @param {string} dataUrl - Data URL.
   * @returns {{buffer: Buffer, contentType: string}} Decoded file.
   * @example
   * decodeDataUrl('data:application/pdf;base64,JVBER...');
   */
  function decodeDataUrl(dataUrl) {
    const match = /^data:([a-z0-9.+/-]+);base64,(.+)$/i.exec(String(dataUrl || ''));
    if (!match) {
      throw new BadParameters('INVALID_DATA_URL');
    }
    const buffer = Buffer.from(match[2], 'base64');
    if (buffer.length === 0 || buffer.length > MAX_DOCUMENT_SIZE_BYTES) {
      throw new BadParameters('INVALID_DOCUMENT_SIZE');
    }
    return { buffer, contentType: match[1].toLowerCase() };
  }

  const documents = {
    list: async () => (config.libraryId ? getClient().listLibraryDocuments(config.libraryId) : []),
    upload: async ({ name, dataUrl }) => {
      const { buffer, contentType } = decodeDataUrl(dataUrl);
      const libraryId = await ensureLibrary();
      return getClient().uploadLibraryDocument(libraryId, { buffer, contentType, name: String(name || 'document') });
    },
    remove: async (documentId) => {
      if (!config.libraryId) {
        return null;
      }
      return getClient().deleteLibraryDocument(config.libraryId, documentId);
    },
  };

  /**
   * @description Read an electricity bill and extract the contract details.
   * @param {string} dataUrl - Bill as a data URL (PDF or image).
   * @returns {Promise<object>} Extracted fields (null when not on the bill).
   * @example
   * await readElectricityBill('data:application/pdf;base64,...');
   */
  async function readElectricityBill(dataUrl) {
    decodeDataUrl(dataUrl);
    const { annotation } = await getClient().ocr({
      model: config.models[VARIABLES.OCR_MODEL],
      dataUrl,
      annotationSchema: ELECTRICITY_BILL_SCHEMA,
      annotationPrompt: ELECTRICITY_BILL_PROMPT,
    });
    return annotation || {};
  }

  /**
   * @description Check the key and list what it gives access to.
   * @returns {Promise<object>} Models and voices.
   * @example
   * await testConnection();
   */
  async function testConnection() {
    const [models, voices] = await Promise.all([
      getClient().listModels(),
      getClient()
        .listVoices()
        .catch(() => []),
    ]);
    availableModels = models;
    return { models: models.map((model) => model.id).sort(), voices };
  }

  return Object.freeze({
    start,
    stop,
    ai: Object.freeze({ chat, getModels, getTools, acceptsModel: true }),
    tts: Object.freeze({ synthesize }),
    stt: Object.freeze({ transcribe }),
    voice: voiceSessions,
    documents,
    readElectricityBill,
    testConnection,
    getPublicConfiguration,
    saveConfiguration,
    controllers: MistralController({
      getPublicConfiguration,
      saveConfiguration,
      testConnection,
      voiceSessions,
      documents,
      readElectricityBill,
    }),
  });
};
