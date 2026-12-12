// Service variables (stored per service, see gladys.variable.getValue(name, serviceId))
const VARIABLES = {
  API_KEY: 'MISTRAL_API_KEY',
  // EU by default: api.mistral.ai is hosted in the EU. A self-hosted or
  // dedicated deployment exposes the same API under another base URL.
  API_URL: 'MISTRAL_API_URL',
  CHAT_MODEL: 'MISTRAL_CHAT_MODEL',
  ROUTER_MODEL: 'MISTRAL_ROUTER_MODEL',
  VISION_MODEL: 'MISTRAL_VISION_MODEL',
  OCR_MODEL: 'MISTRAL_OCR_MODEL',
  STT_MODEL: 'MISTRAL_STT_MODEL',
  TTS_MODEL: 'MISTRAL_TTS_MODEL',
  TTS_VOICE: 'MISTRAL_TTS_VOICE',
  VOICE_AGENT_STT_MODEL: 'MISTRAL_VOICE_AGENT_STT_MODEL',
  VOICE_AGENT_LLM_MODEL: 'MISTRAL_VOICE_AGENT_LLM_MODEL',
  WEB_SEARCH_ENABLED: 'MISTRAL_WEB_SEARCH_ENABLED',
  LIBRARY_ID: 'MISTRAL_LIBRARY_ID',
};

const DEFAULT_API_URL = 'https://api.mistral.ai';

// Model ids are settings, not constants: Voxtral 3 is a public preview and
// its ids are still moving. These are only the defaults of a fresh install.
const DEFAULT_MODELS = {
  [VARIABLES.CHAT_MODEL]: 'mistral-small-latest',
  [VARIABLES.ROUTER_MODEL]: 'ministral-8b-latest',
  [VARIABLES.VISION_MODEL]: 'mistral-small-latest',
  [VARIABLES.OCR_MODEL]: 'mistral-ocr-latest',
  [VARIABLES.STT_MODEL]: 'voxtral-mini-transcribe-3',
  [VARIABLES.TTS_MODEL]: 'voxtral-mini-tts-3-0',
  [VARIABLES.VOICE_AGENT_STT_MODEL]: 'voxtral-mini-transcribe-realtime-3',
  [VARIABLES.VOICE_AGENT_LLM_MODEL]: 'mistral-small-latest',
};

// Preset voices by language, used when no voice is configured. The text
// language drives the pronunciation, the voice only the timbre.
const DEFAULT_VOICES = {
  en: 'gb_jane_neutral',
  fr: 'fr_marie_neutral',
};
const FALLBACK_VOICE = DEFAULT_VOICES.en;

// Fields of an OpenAI-compatible chat request that the Mistral chat
// completion endpoint accepts. Anything else (purpose, categories…) is a
// Gladys routing hint and is dropped: Mistral refuses unknown fields.
const CHAT_REQUEST_FIELDS = [
  'model',
  'messages',
  'tools',
  'tool_choice',
  'max_tokens',
  'temperature',
  'top_p',
  'response_format',
  'parallel_tool_calls',
  'stop',
  'random_seed',
];

const TIMEOUTS_MS = {
  CHAT: 120 * 1000,
  INTENT_CLASSIFICATION: 20 * 1000,
  TTS: 30 * 1000,
  STT: 60 * 1000,
  TOOL: 60 * 1000,
  OCR: 120 * 1000,
  DEFAULT: 15 * 1000,
};

// Names of the function tools the Mistral provider adds to the Gladys
// tool-calling loop (executed by the provider, not by MCP).
const PROVIDER_TOOLS = {
  WEB_SEARCH: 'mistral_web_search',
  HOUSE_DOCUMENTS: 'mistral_house_documents',
};

const MAX_DOCUMENT_SIZE_BYTES = 50 * 1024 * 1024;
const MAX_AUDIO_SIZE_BYTES = 25 * 1024 * 1024;

// Voice agent sessions: a user may keep at most this many open sessions,
// a stale one is forgotten after its Mistral expiry (or this TTL).
const VOICE_SESSION_MAX_PER_USER = 3;
const VOICE_SESSION_FALLBACK_TTL_MS = 60 * 60 * 1000;

module.exports = {
  VARIABLES,
  DEFAULT_API_URL,
  DEFAULT_MODELS,
  DEFAULT_VOICES,
  FALLBACK_VOICE,
  CHAT_REQUEST_FIELDS,
  TIMEOUTS_MS,
  PROVIDER_TOOLS,
  MAX_DOCUMENT_SIZE_BYTES,
  MAX_AUDIO_SIZE_BYTES,
  VOICE_SESSION_MAX_PER_USER,
  VOICE_SESSION_FALLBACK_TTL_MS,
};
