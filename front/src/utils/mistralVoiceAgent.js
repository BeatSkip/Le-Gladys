// Live conversation with a Mistral voice agent (Voxtral realtime STT, an LLM
// and Voxtral TTS hosted by Mistral, media over LiveKit/WebRTC).
//
// The API key never reaches the browser: Gladys creates the session
// (POST /api/v1/service/mistral/voice/session) with the house tools (lights,
// scenes, sensors...) declared as function tools, and the browser runs each
// tool call through Gladys (POST .../tool), so the agent acts with the rights
// of the signed-in user. The SDK is loaded on demand: it stays out of the
// main bundle for the users who never open a conversation.

/**
 * @description Start a live voice conversation.
 * @param {object} params - Parameters.
 * @param {object} params.httpClient - Gladys HTTP client.
 * @param {string} [params.roomName] - Room the user is talking from.
 * @param {Function} [params.onTranscript] - Called with { role, content, final, id }.
 * @param {Function} [params.onStateChange] - Called with the agent state (listening, thinking, speaking...).
 * @param {Function} [params.onToolCall] - Called with the name of a tool the agent runs.
 * @param {Function} [params.onDisconnected] - Called once when the conversation ends.
 * @param {Function} [params.onError] - Called with an error reported by the agent.
 * @returns {Promise<object>} Resolve with { close, setMuted } once connected.
 * @example
 * const conversation = await startMistralVoiceConversation({ httpClient, roomName: 'Kitchen' });
 * await conversation.close();
 */
export async function startMistralVoiceConversation({
  httpClient,
  roomName,
  onTranscript = () => {},
  onStateChange = () => {},
  onToolCall = () => {},
  onDisconnected = () => {},
  onError = () => {}
}) {
  const { initSession } = await import('@mistralai/mistralai/extra/voice-agents/browser.js');

  const created = await httpClient.post('/api/v1/service/mistral/voice/session', {
    room_name: roomName || undefined
  });
  const sessionUrl = `/api/v1/service/mistral/voice/session/${encodeURIComponent(created.id)}`;

  // the tools are declared by Gladys when it creates the session: the browser
  // only forwards each call, by name
  const functionHandlers = {};
  (created.toolNames || []).forEach(name => {
    functionHandlers[name] = async args => {
      onToolCall(name);
      const response = await httpClient.post(`${sessionUrl}/tool`, { name, arguments: args || {} });
      return response && response.result !== undefined ? response.result : response;
    };
  });

  let deleted = false;
  const deleteSession = async () => {
    if (deleted) {
      return;
    }
    deleted = true;
    try {
      await httpClient.delete(sessionUrl);
    } catch (e) {
      // the session expires by itself on Mistral's side
      console.error(e);
    }
  };

  let session;
  try {
    session = await initSession({
      createSession: async () => ({
        id: created.id,
        participantToken: created.participantToken,
        serverUrl: created.serverUrl,
        createdAt: created.createdAt ? new Date(created.createdAt) : new Date(),
        expiresAt: created.expiresAt ? new Date(created.expiresAt) : new Date(Date.now() + 10 * 60 * 1000)
      }),
      deleteSession,
      functionHandlers
    });
  } catch (e) {
    await deleteSession();
    throw e;
  }

  let ended = false;
  session.on('transcript', event => onTranscript(event));
  session.on('agent_state_changed', event => onStateChange(event.state));
  session.on('error', event => onError(event));
  session.on('disconnected', event => {
    if (!ended) {
      ended = true;
      onDisconnected(event && event.reason);
    }
  });

  // a failed connect closes (and deletes) the session itself
  await session.connect();

  return {
    close: async () => {
      if (!ended) {
        ended = true;
        await session.close();
        onDisconnected('user_interrupt');
      }
      await deleteSession();
    },
    setMuted: muted => session.setInputEnabled(!muted)
  };
}
