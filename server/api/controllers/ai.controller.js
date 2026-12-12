const asyncMiddleware = require('../middlewares/asyncMiddleware');
const { getAudioBufferFromRequest, getAudioContentTypeFromRequest } = require('../utils/getAudioBufferFromRequest');

module.exports = function AiController(gladys) {
  /**
   * @api {post} /api/v1/ai/chat Send a raw OpenAI-compatible request to the selected AI provider (admin tool)
   * @apiName aiChat
   * @apiGroup AI
   */
  async function aiChat(req, res) {
    res.json(await gladys.ai.aiChat(req.body));
  }

  /**
   * @api {get} /api/v1/ai/debug-context Get the context the assistant would send for the current user
   * @apiName getAiChatDebugContext
   * @apiGroup AI
   */
  async function getAiChatDebugContext(req, res) {
    res.json(await gladys.ai.getAiChatDebugContext(req.user.id));
  }

  /**
   * @api {get} /api/v1/ai/models List the models of the selected AI provider
   * @apiName getAiChatModels
   * @apiGroup AI
   */
  async function getAiChatModels(req, res) {
    res.json(await gladys.ai.getAiChatModels());
  }

  /**
   * @api {post} /api/v1/stt Transcribe an audio clip with the active speech-to-text provider
   * @apiName stt
   * @apiGroup AI
   */
  async function stt(req, res) {
    const result = await gladys.stt.transcribe({
      audio: getAudioBufferFromRequest(req),
      contentType: getAudioContentTypeFromRequest(req),
      language: req.user.language,
    });
    res.json(result);
  }

  /**
   * @api {get} /api/v1/stt/provider Get the speech-to-text providers
   * @apiName getSttProviders
   * @apiGroup AI
   */
  async function getSttProviderConfiguration(req, res) {
    res.json(await gladys.stt.getProviderConfiguration());
  }

  /**
   * @api {post} /api/v1/stt/provider Select the speech-to-text provider
   * @apiName setSttProvider
   * @apiGroup AI
   */
  async function setSttProvider(req, res) {
    res.json(await gladys.stt.setActiveProvider(req.body.provider));
  }

  /**
   * @api {post} /api/v1/voice Voice assistant turn: transcription, answer and spoken answer URL
   * @apiName processVoice
   * @apiGroup AI
   */
  async function processVoice(req, res) {
    const response = await gladys.ai.processVoiceMessage({
      audio: getAudioBufferFromRequest(req),
      contentType: getAudioContentTypeFromRequest(req),
      user: req.user,
    });
    res.json(response);
  }

  /**
   * @api {post} /api/v1/tts/speak Get a speech URL for a text with the active TTS provider
   * @apiName getSpeechUrl
   * @apiGroup AI
   */
  async function getSpeechUrl(req, res) {
    res.json(await gladys.tts.getSpeechUrl({ text: req.body.text, language: req.user.language }));
  }

  /**
   * @api {post} /api/v1/ai/weekly-digest/send Send the weekly digest now
   * @apiName sendWeeklyDigest
   * @apiGroup AI
   */
  async function sendWeeklyDigest(req, res) {
    res.json(await gladys.ai.sendWeeklyDigest({ force: true }));
  }

  /**
   * @api {post} /api/v1/ai/weekly-digest/reschedule Reschedule the weekly digest after a settings change
   * @apiName rescheduleWeeklyDigest
   * @apiGroup AI
   */
  async function rescheduleWeeklyDigest(req, res) {
    await gladys.ai.scheduleWeeklyDigest();
    res.json({ success: true });
  }

  return Object.freeze({
    aiChat: asyncMiddleware(aiChat),
    getAiChatDebugContext: asyncMiddleware(getAiChatDebugContext),
    getAiChatModels: asyncMiddleware(getAiChatModels),
    stt: asyncMiddleware(stt),
    getSttProviderConfiguration: asyncMiddleware(getSttProviderConfiguration),
    setSttProvider: asyncMiddleware(setSttProvider),
    processVoice: asyncMiddleware(processVoice),
    getSpeechUrl: asyncMiddleware(getSpeechUrl),
    sendWeeklyDigest: asyncMiddleware(sendWeeklyDigest),
    rescheduleWeeklyDigest: asyncMiddleware(rescheduleWeeklyDigest),
  });
};
