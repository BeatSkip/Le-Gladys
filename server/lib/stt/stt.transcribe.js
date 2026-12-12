const { NotFoundError } = require('../../utils/coreErrors');

/**
 * @description Transcribe an audio clip with the active speech-to-text provider.
 * No silent fallback: when the selected provider is gone, the transcription
 * fails (choosing where the voice of the house goes is a privacy decision).
 * @param {object} params - Parameters.
 * @param {Buffer} params.audio - Audio bytes.
 * @param {string} [params.contentType] - MIME type.
 * @param {string} [params.language] - Language of the speaker.
 * @returns {Promise<{text: string, provider: string}>} Transcription.
 * @example
 * await stt.transcribe({ audio, contentType: 'audio/webm', language: 'fr' });
 */
async function transcribe({ audio, contentType = 'application/octet-stream', language = null }) {
  const provider = await this.getActiveProvider();
  if (!provider) {
    throw new NotFoundError('NO_STT_PROVIDER');
  }
  const providerService = this.service.getService(provider);
  if (!providerService || !providerService.stt || typeof providerService.stt.transcribe !== 'function') {
    throw new NotFoundError(`STT provider "${provider}" is not available`);
  }
  const result = await providerService.stt.transcribe({ audio, contentType, language });
  const text = result && typeof result.text === 'string' ? result.text.trim() : '';
  return { text, provider };
}

module.exports = {
  transcribe,
};
