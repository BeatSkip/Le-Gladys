const logger = require('../../utils/logger');
const db = require('../../models');
const { EVENTS, WEBSOCKET_MESSAGE_TYPES } = require('../../utils/constants');
const { Error403, Error429 } = require('../../utils/httpErrors');
const { NotFoundError } = require('../../utils/coreErrors');

/**
 * @description Extract transcription text from an STT provider response.
 * @param {object|string} sttResponse - STT API response.
 * @returns {string} Transcription text.
 * @example
 * extractTranscriptionFromSttResponse({ text: 'bonjour' });
 */
function extractTranscriptionFromSttResponse(sttResponse) {
  if (!sttResponse) {
    return '';
  }
  if (typeof sttResponse === 'string') {
    return sttResponse.trim();
  }
  const text = sttResponse.text ?? sttResponse.transcription ?? sttResponse.transcript ?? '';
  return typeof text === 'string' ? text.trim() : '';
}

/**
 * @public
 * @description Process a voice message: STT, AI reply, websocket updates and TTS URL.
 * @param {object} options - Request options.
 * @param {Buffer} options.audio - Raw audio buffer.
 * @param {string} [options.contentType='application/octet-stream'] - Audio MIME type from the client.
 * @param {object} options.user - Authenticated Gladys user.
 * @returns {Promise<{transcription: string, answer: string, ttsUrl: string|null}>} Voice processing result.
 * @example
 * processVoiceMessage({ audio: buffer, contentType: 'audio/wav', user });
 */
async function processVoiceMessage({ audio, contentType = 'application/octet-stream', user }) {
  const userId = user.id;

  const emitVoiceWebsocket = (type, payload) => {
    if (this.event?.emit) {
      this.event.emit(EVENTS.WEBSOCKET.SEND, {
        type,
        userId,
        payload,
      });
    }
  };

  emitVoiceWebsocket(WEBSOCKET_MESSAGE_TYPES.VOICE_ASSISTANT.PROCESSING, { processing: true });

  try {
    const sttResponse = await this.stt.transcribe({ audio, contentType, language: user.language });
    const transcription = extractTranscriptionFromSttResponse(sttResponse);

    if (!transcription) {
      throw new Error('EMPTY_TRANSCRIPTION');
    }

    emitVoiceWebsocket(WEBSOCKET_MESSAGE_TYPES.VOICE_ASSISTANT.TRANSCRIPTION, { text: transcription });

    const message = {
      text: transcription,
      source: 'dashboard',
      language: user.language,
      source_user_id: userId,
      user,
      created_at: new Date(),
    };

    const previousQuestions = await this.message.getPreviousQuestionsForUser(userId);

    await db.Message.create({
      text: transcription,
      sender_id: userId,
      receiver_id: null,
      is_read: true,
    });
    const aiResult = await this.forwardMessageToAiChat({
      message,
      previousQuestions,
      context: { user },
    });
    const answer = aiResult?.answer ?? '';

    if (answer) {
      emitVoiceWebsocket(WEBSOCKET_MESSAGE_TYPES.VOICE_ASSISTANT.RESPONSE, { text: answer });
    }

    let ttsUrl = null;
    if (answer) {
      // A TTS failure must not discard the transcription and the answer:
      // the voice assistant degrades to a text-only reply.
      try {
        const ttsResponse = await this.tts.getSpeechUrl({ text: answer, language: user.language });
        ttsUrl = ttsResponse?.url ?? null;
      } catch (e) {
        logger.warn(e);
      }
    }

    return {
      transcription,
      answer,
      ttsUrl,
    };
  } catch (e) {
    logger.warn(e);
    if (e instanceof NotFoundError) {
      // no speech-to-text provider configured on this instance
      emitVoiceWebsocket(WEBSOCKET_MESSAGE_TYPES.VOICE_ASSISTANT.ERROR, {
        error: 'not_configured',
        message: e.message,
      });
      throw e;
    }
    if (e instanceof Error403) {
      emitVoiceWebsocket(WEBSOCKET_MESSAGE_TYPES.VOICE_ASSISTANT.ERROR, {
        error: 'forbidden',
        message: e.message,
      });
      throw e;
    }
    if (e instanceof Error429) {
      emitVoiceWebsocket(WEBSOCKET_MESSAGE_TYPES.VOICE_ASSISTANT.ERROR, {
        error: 'too_many_requests',
        message: '',
      });
      throw e;
    }
    emitVoiceWebsocket(WEBSOCKET_MESSAGE_TYPES.VOICE_ASSISTANT.ERROR, {
      error: 'unknown',
      message: e.message,
    });
    throw e;
  } finally {
    emitVoiceWebsocket(WEBSOCKET_MESSAGE_TYPES.VOICE_ASSISTANT.PROCESSING, { processing: false });
  }
}

module.exports = {
  processVoiceMessage,
  extractTranscriptionFromSttResponse,
};
