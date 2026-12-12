const { Blob } = require('buffer');
const logger = require('../../../utils/logger');
const { Error400, Error429 } = require('../../../utils/httpErrors');
const { ExternalIntegrationUnavailableError, ServiceNotConfiguredError } = require('../../../utils/coreErrors');
const { DEFAULT_API_URL, TIMEOUTS_MS } = require('./constants');

const MAX_LOGGED_ERROR_LENGTH = 500;

/**
 * @description Error raised by the Mistral API, with the HTTP status kept for the callers.
 */
class MistralApiError extends Error {
  constructor(status, message) {
    super(message);
    this.name = 'MistralApiError';
    this.status = status;
  }
}

/**
 * @description Translate a failed Mistral call into the errors the Gladys AI
 * pipeline already knows how to answer: 429 → "rate limited", auth or
 * network failures → "provider unavailable", a refused payload → 400.
 * The API key is never part of the message.
 * @param {Error} e - Error thrown by fetch or built from the response.
 * @param {string} operation - Name of the operation, for the logs.
 * @returns {Error} Error to throw.
 * @example
 * throw toGladysError(new MistralApiError(429, 'rate limited'), 'chat');
 */
function toGladysError(e, operation) {
  if (e instanceof MistralApiError) {
    logger.warn(`Mistral ${operation} failed: status=${e.status} ${String(e.message).slice(0, MAX_LOGGED_ERROR_LENGTH)}`);
    if (e.status === 429) {
      return new Error429('MISTRAL_RATE_LIMITED');
    }
    if (e.status === 401 || e.status === 403) {
      return new ExternalIntegrationUnavailableError('MISTRAL_UNAUTHORIZED');
    }
    if (e.status === 400 || e.status === 404 || e.status === 422) {
      return new Error400(`MISTRAL_REQUEST_REFUSED: ${String(e.message).slice(0, MAX_LOGGED_ERROR_LENGTH)}`);
    }
    return new ExternalIntegrationUnavailableError('MISTRAL_UNAVAILABLE');
  }
  logger.warn(`Mistral ${operation} failed: ${e && e.message}`);
  return new ExternalIntegrationUnavailableError('MISTRAL_UNAVAILABLE');
}

/**
 * @description Minimal Mistral REST client. Built on the global fetch of
 * Node 24: no SDK on the server side, the few endpoints Gladys uses are
 * plain JSON or multipart calls.
 * @param {object} options - Options.
 * @param {string} options.apiKey - Mistral API key.
 * @param {string} [options.baseUrl] - API base URL (EU by default).
 * @param {Function} [options.fetchImpl] - Fetch implementation (tests).
 * @example
 * const client = new MistralClient({ apiKey: 'xxx' });
 */
function MistralClient({ apiKey, baseUrl = DEFAULT_API_URL, fetchImpl = global.fetch }) {
  if (!apiKey) {
    throw new ServiceNotConfiguredError('MISTRAL_API_KEY_MISSING');
  }
  this.apiKey = apiKey;
  this.baseUrl = String(baseUrl || DEFAULT_API_URL).replace(/\/+$/, '');
  this.fetch = fetchImpl;
}

/**
 * @description Send a request to the Mistral API.
 * @param {string} method - HTTP method.
 * @param {string} path - Path, starting with /v1.
 * @param {object} [options] - Options.
 * @param {object} [options.json] - JSON body.
 * @param {FormData} [options.form] - Multipart body.
 * @param {number} [options.timeoutMs] - Timeout.
 * @param {string} [options.operation] - Operation name, for the logs.
 * @returns {Promise<object|null>} Parsed JSON response (null on 204).
 * @example
 * await client.request('GET', '/v1/models');
 */
MistralClient.prototype.request = async function request(
  method,
  path,
  { json, form, timeoutMs = TIMEOUTS_MS.DEFAULT, operation = path } = {},
) {
  const headers = { Authorization: `Bearer ${this.apiKey}`, Accept: 'application/json' };
  let body;
  if (json !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(json);
  } else if (form !== undefined) {
    body = form;
  }
  try {
    const response = await this.fetch(`${this.baseUrl}${path}`, {
      method,
      headers,
      body,
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) {
      let message = response.statusText;
      try {
        const errorBody = await response.text();
        message = errorBody || message;
      } catch (e) {
        // keep the status text
      }
      throw new MistralApiError(response.status, message);
    }
    if (response.status === 204) {
      return null;
    }
    const text = await response.text();
    return text ? JSON.parse(text) : null;
  } catch (e) {
    throw toGladysError(e, operation);
  }
};

/**
 * @description Chat completion (OpenAI-compatible shape).
 * @param {object} body - Mistral chat completion body.
 * @param {number} [timeoutMs] - Timeout.
 * @returns {Promise<object>} Completion.
 * @example
 * await client.chatCompletion({ model: 'mistral-small-latest', messages: [] });
 */
MistralClient.prototype.chatCompletion = function chatCompletion(body, timeoutMs = TIMEOUTS_MS.CHAT) {
  return this.request('POST', '/v1/chat/completions', { json: body, timeoutMs, operation: 'chat' });
};

/**
 * @description List the models available to the API key.
 * @returns {Promise<Array<object>>} Models.
 * @example
 * await client.listModels();
 */
MistralClient.prototype.listModels = async function listModels() {
  const response = await this.request('GET', '/v1/models', { operation: 'models' });
  return (response && response.data) || [];
};

/**
 * @description Synthesize speech with Voxtral TTS.
 * @param {object} params - Parameters.
 * @param {string} params.model - TTS model id.
 * @param {string} params.input - Text to speak.
 * @param {string} params.voiceId - Voice id (preset slug or saved voice).
 * @param {string} [params.format] - Response format (mp3, wav, pcm, flac, opus).
 * @returns {Promise<Buffer>} Audio bytes.
 * @example
 * await client.speech({ model: 'voxtral-mini-tts-3-0', input: 'Hello', voiceId: 'gb_jane_neutral' });
 */
MistralClient.prototype.speech = async function speech({ model, input, voiceId, format = 'mp3' }) {
  const response = await this.request('POST', '/v1/audio/speech', {
    json: { model, input, voice_id: voiceId, response_format: format },
    timeoutMs: TIMEOUTS_MS.TTS,
    operation: 'tts',
  });
  if (!response || typeof response.audio_data !== 'string') {
    throw new ExternalIntegrationUnavailableError('MISTRAL_TTS_EMPTY_RESPONSE');
  }
  return Buffer.from(response.audio_data, 'base64');
};

/**
 * @description List the preset and saved voices.
 * @returns {Promise<Array<object>>} Voices.
 * @example
 * await client.listVoices();
 */
MistralClient.prototype.listVoices = async function listVoices() {
  const response = await this.request('GET', '/v1/audio/voices', { operation: 'voices' });
  if (Array.isArray(response)) {
    return response;
  }
  return (response && (response.data || response.items || response.voices)) || [];
};

/**
 * @description File extension to name an uploaded audio clip after its MIME type.
 * @param {string} contentType - MIME type.
 * @returns {string} Extension.
 * @example
 * extensionForAudio('audio/webm;codecs=opus'); // 'webm'
 */
function extensionForAudio(contentType) {
  const type = String(contentType || '')
    .split(';')[0]
    .trim()
    .toLowerCase();
  const map = {
    'audio/webm': 'webm',
    'audio/ogg': 'ogg',
    'audio/mpeg': 'mp3',
    'audio/mp3': 'mp3',
    'audio/mp4': 'm4a',
    'audio/x-m4a': 'm4a',
    'audio/wav': 'wav',
    'audio/x-wav': 'wav',
    'audio/flac': 'flac',
  };
  return map[type] || 'bin';
}

/**
 * @description Transcribe an audio clip with Voxtral.
 * @param {object} params - Parameters.
 * @param {string} params.model - Transcription model id.
 * @param {Buffer} params.audio - Audio bytes.
 * @param {string} [params.contentType] - MIME type of the audio.
 * @param {string} [params.language] - ISO 639-1 language, auto-detected when absent.
 * @param {Array<string>} [params.contextBias] - Words to favour (room and device names).
 * @returns {Promise<{text: string}>} Transcription.
 * @example
 * await client.transcribe({ model: 'voxtral-mini-transcribe-3', audio });
 */
MistralClient.prototype.transcribe = async function transcribe({
  model,
  audio,
  contentType = 'application/octet-stream',
  language,
  contextBias = [],
}) {
  const form = new FormData();
  form.append('model', model);
  form.append('file', new Blob([audio], { type: contentType }), `audio.${extensionForAudio(contentType)}`);
  if (language) {
    form.append('language', language);
  }
  contextBias.forEach((term) => form.append('context_bias', term));
  const response = await this.request('POST', '/v1/audio/transcriptions', {
    form,
    timeoutMs: TIMEOUTS_MS.STT,
    operation: 'stt',
  });
  return { text: (response && typeof response.text === 'string' ? response.text : '').trim() };
};

/**
 * @description Run a one-shot conversation with Mistral built-in tools
 * (web search, document library), not stored on Mistral's side.
 * @param {object} params - Parameters.
 * @param {string} params.model - Model id.
 * @param {string} params.inputs - User input.
 * @param {Array<object>} params.tools - Built-in tools.
 * @param {string} [params.instructions] - Instructions.
 * @returns {Promise<string>} Text of the assistant answer.
 * @example
 * await client.conversation({
 *   model: 'mistral-small-latest',
 *   inputs: 'Weather news',
 *   tools: [{ type: 'web_search' }],
 * });
 */
MistralClient.prototype.conversation = async function conversation({ model, inputs, tools, instructions }) {
  const response = await this.request('POST', '/v1/conversations', {
    json: { model, inputs, tools, instructions, stream: false, store: false },
    timeoutMs: TIMEOUTS_MS.TOOL,
    operation: 'conversation',
  });
  const outputs = (response && response.outputs) || [];
  return outputs
    .filter((entry) => entry && entry.type === 'message.output')
    .map((entry) => {
      if (typeof entry.content === 'string') {
        return entry.content;
      }
      return (entry.content || [])
        .map((chunk) => {
          if (chunk.type === 'text') {
            return chunk.text;
          }
          if (chunk.type === 'tool_reference' && chunk.url) {
            return ` [${chunk.title || chunk.url}](${chunk.url})`;
          }
          return '';
        })
        .join('');
    })
    .join('\n')
    .trim();
};

/**
 * @description OCR a document, optionally extracting a structured annotation.
 * @param {object} params - Parameters.
 * @param {string} params.model - OCR model id.
 * @param {string} params.dataUrl - Document as a data URL (PDF or image).
 * @param {object} [params.annotationSchema] - JSON schema of the document annotation.
 * @param {string} [params.annotationPrompt] - Instructions for the annotation.
 * @returns {Promise<{markdown: string, annotation: object|null}>} OCR result.
 * @example
 * await client.ocr({ model: 'mistral-ocr-latest', dataUrl: 'data:application/pdf;base64,...' });
 */
MistralClient.prototype.ocr = async function ocr({ model, dataUrl, annotationSchema, annotationPrompt }) {
  const isPdf = dataUrl.startsWith('data:application/pdf');
  const body = {
    model,
    document: isPdf ? { type: 'document_url', document_url: dataUrl } : { type: 'image_url', image_url: dataUrl },
    include_blocks: false,
    include_image_base64: false,
  };
  if (annotationSchema) {
    body.document_annotation_format = {
      type: 'json_schema',
      json_schema: { name: 'document_annotation', schema: annotationSchema, strict: true },
    };
    if (annotationPrompt) {
      body.document_annotation_prompt = annotationPrompt;
    }
  }
  const response = await this.request('POST', '/v1/ocr', { json: body, timeoutMs: TIMEOUTS_MS.OCR, operation: 'ocr' });
  const markdown = ((response && response.pages) || []).map((page) => page.markdown || '').join('\n\n');
  let annotation = null;
  if (response && response.document_annotation) {
    try {
      annotation =
        typeof response.document_annotation === 'string'
          ? JSON.parse(response.document_annotation)
          : response.document_annotation;
    } catch (e) {
      logger.warn(`Mistral OCR: unreadable document annotation (${e.message})`);
    }
  }
  return { markdown, annotation };
};

/**
 * @description Create a document library.
 * @param {string} name - Library name.
 * @param {string} [description] - Library description.
 * @returns {Promise<object>} Library.
 * @example
 * await client.createLibrary('Gladys house documents');
 */
MistralClient.prototype.createLibrary = function createLibrary(name, description) {
  return this.request('POST', '/v1/libraries', { json: { name, description }, operation: 'library.create' });
};

/**
 * @description List the documents of a library.
 * @param {string} libraryId - Library id.
 * @returns {Promise<Array<object>>} Documents.
 * @example
 * await client.listLibraryDocuments('lib-id');
 */
MistralClient.prototype.listLibraryDocuments = async function listLibraryDocuments(libraryId) {
  const response = await this.request('GET', `/v1/libraries/${encodeURIComponent(libraryId)}/documents`, {
    operation: 'library.documents',
  });
  return (response && (response.data || response.items)) || [];
};

/**
 * @description Upload a document to a library.
 * @param {string} libraryId - Library id.
 * @param {object} file - File.
 * @param {Buffer} file.buffer - Bytes.
 * @param {string} file.name - File name.
 * @param {string} file.contentType - MIME type.
 * @returns {Promise<object>} Document.
 * @example
 * await client.uploadLibraryDocument('lib-id', { buffer, name: 'boiler.pdf', contentType: 'application/pdf' });
 */
MistralClient.prototype.uploadLibraryDocument = function uploadLibraryDocument(
  libraryId,
  { buffer, name, contentType },
) {
  const form = new FormData();
  form.append('file', new Blob([buffer], { type: contentType }), name);
  return this.request('POST', `/v1/libraries/${encodeURIComponent(libraryId)}/documents`, {
    form,
    timeoutMs: TIMEOUTS_MS.TOOL,
    operation: 'library.upload',
  });
};

/**
 * @description Delete a document from a library.
 * @param {string} libraryId - Library id.
 * @param {string} documentId - Document id.
 * @returns {Promise<null>} Nothing.
 * @example
 * await client.deleteLibraryDocument('lib-id', 'doc-id');
 */
MistralClient.prototype.deleteLibraryDocument = function deleteLibraryDocument(libraryId, documentId) {
  return this.request(
    'DELETE',
    `/v1/libraries/${encodeURIComponent(libraryId)}/documents/${encodeURIComponent(documentId)}`,
    { operation: 'library.delete' },
  );
};

/**
 * @description Create a realtime voice agent session (media hosted by Mistral).
 * @param {object} body - Session request (snake_case, see /v1/audio/sessions).
 * @returns {Promise<object>} Session: id, participant token, server URL, expiry.
 * @example
 * await client.createVoiceSession({ instructions: 'You are Gladys.' });
 */
MistralClient.prototype.createVoiceSession = function createVoiceSession(body) {
  return this.request('POST', '/v1/audio/sessions', { json: body, operation: 'voice.create' });
};

/**
 * @description Close a realtime voice agent session.
 * @param {string} sessionId - Session id.
 * @returns {Promise<null>} Nothing.
 * @example
 * await client.closeVoiceSession('sess-id');
 */
MistralClient.prototype.closeVoiceSession = function closeVoiceSession(sessionId) {
  return this.request('DELETE', `/v1/audio/sessions/${encodeURIComponent(sessionId)}`, {
    operation: 'voice.close',
  });
};

module.exports = {
  MistralClient,
  MistralApiError,
  toGladysError,
  extensionForAudio,
};
