const asyncMiddleware = require('../../../api/middlewares/asyncMiddleware');

module.exports = function MistralController({
  getPublicConfiguration,
  saveConfiguration,
  testConnection,
  voiceSessions,
  documents,
  readElectricityBill,
}) {
  /**
   * @api {get} /api/v1/service/mistral/config Get the Mistral configuration (the API key is never returned)
   * @apiName getConfig
   * @apiGroup Mistral
   */
  async function getConfig(req, res) {
    res.json(await getPublicConfiguration());
  }

  /**
   * @api {post} /api/v1/service/mistral/config Save the Mistral configuration
   * @apiName saveConfig
   * @apiGroup Mistral
   */
  async function saveConfig(req, res) {
    res.json(await saveConfiguration(req.body || {}));
  }

  /**
   * @api {post} /api/v1/service/mistral/test Check the API key and list models and voices
   * @apiName test
   * @apiGroup Mistral
   */
  async function test(req, res) {
    res.json(await testConnection());
  }

  /**
   * @api {post} /api/v1/service/mistral/voice/session Open a realtime voice agent session
   * @apiName createVoiceSession
   * @apiGroup Mistral
   * @apiBody {string} [room_name] Room the device stands in.
   */
  async function createVoiceSession(req, res) {
    const roomName = req.body && typeof req.body.room_name === 'string' ? req.body.room_name.slice(0, 100) : undefined;
    res.json(await voiceSessions.createSession(req.user, { roomName }));
  }

  /**
   * @api {post} /api/v1/service/mistral/voice/session/:session_id/tool Run a tool asked by the voice agent
   * @apiName runVoiceTool
   * @apiGroup Mistral
   * @apiBody {string} name Function name.
   * @apiBody {object} arguments Function arguments.
   */
  async function runVoiceTool(req, res) {
    const { name, arguments: args } = req.body || {};
    res.json(await voiceSessions.executeTool(req.user, req.params.session_id, String(name || ''), args));
  }

  /**
   * @api {delete} /api/v1/service/mistral/voice/session/:session_id Close a voice agent session
   * @apiName closeVoiceSession
   * @apiGroup Mistral
   */
  async function closeVoiceSession(req, res) {
    await voiceSessions.closeSession(req.user, req.params.session_id);
    res.json({ success: true });
  }

  /**
   * @api {get} /api/v1/service/mistral/documents List the house documents
   * @apiName listDocuments
   * @apiGroup Mistral
   */
  async function listDocuments(req, res) {
    res.json(await documents.list());
  }

  /**
   * @api {post} /api/v1/service/mistral/documents Upload a house document
   * @apiName uploadDocument
   * @apiGroup Mistral
   * @apiBody {string} name File name.
   * @apiBody {string} data_url File as a base64 data URL.
   */
  async function uploadDocument(req, res) {
    res.json(await documents.upload({ name: req.body.name, dataUrl: req.body.data_url }));
  }

  /**
   * @api {delete} /api/v1/service/mistral/documents/:document_id Delete a house document
   * @apiName deleteDocument
   * @apiGroup Mistral
   */
  async function deleteDocument(req, res) {
    await documents.remove(req.params.document_id);
    res.json({ success: true });
  }

  /**
   * @api {post} /api/v1/service/mistral/ocr/electricity-bill Extract contract details from an electricity bill
   * @apiName readElectricityBill
   * @apiGroup Mistral
   * @apiBody {string} data_url Bill as a base64 data URL (PDF or image).
   */
  async function readBill(req, res) {
    res.json(await readElectricityBill(req.body.data_url));
  }

  return {
    'get /api/v1/service/mistral/config': {
      authenticated: true,
      admin: true,
      controller: asyncMiddleware(getConfig),
    },
    'post /api/v1/service/mistral/config': {
      authenticated: true,
      admin: true,
      controller: asyncMiddleware(saveConfig),
    },
    'post /api/v1/service/mistral/test': {
      authenticated: true,
      admin: true,
      controller: asyncMiddleware(test),
    },
    'post /api/v1/service/mistral/voice/session': {
      authenticated: true,
      controller: asyncMiddleware(createVoiceSession),
    },
    'post /api/v1/service/mistral/voice/session/:session_id/tool': {
      authenticated: true,
      controller: asyncMiddleware(runVoiceTool),
    },
    'delete /api/v1/service/mistral/voice/session/:session_id': {
      authenticated: true,
      controller: asyncMiddleware(closeVoiceSession),
    },
    'get /api/v1/service/mistral/documents': {
      authenticated: true,
      admin: true,
      controller: asyncMiddleware(listDocuments),
    },
    'post /api/v1/service/mistral/documents': {
      authenticated: true,
      admin: true,
      documentJsonBody: true,
      controller: asyncMiddleware(uploadDocument),
    },
    'delete /api/v1/service/mistral/documents/:document_id': {
      authenticated: true,
      admin: true,
      controller: asyncMiddleware(deleteDocument),
    },
    'post /api/v1/service/mistral/ocr/electricity-bill': {
      authenticated: true,
      admin: true,
      largeJsonBody: true,
      controller: asyncMiddleware(readBill),
    },
  };
};
