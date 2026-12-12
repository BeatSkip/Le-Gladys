const { expect } = require('chai');
const sinon = require('sinon').createSandbox();

const { MistralVoiceSessions } = require('../../../services/mistral/lib/mistral.voice');
const { ForbiddenError, NotFoundError, TooManyRequests } = require('../../../utils/coreErrors');

const alice = { id: 'alice', language: 'fr' };
const bob = { id: 'bob', language: 'en' };

/**
 * @description Build a voice session registry with fake dependencies.
 * @param {object} [overrides] - Dependency overrides.
 * @returns {object} Registry, client and tool callback.
 * @example
 * const { voice } = build();
 */
function build(overrides = {}) {
  let counter = 0;
  const client = {
    createVoiceSession: sinon.fake(async () => {
      counter += 1;
      return {
        id: `sess${counter}`,
        participant_token: 'token',
        server_url: 'wss://media.example',
        created_at: '2026-12-12T10:00:00Z',
        expires_at: new Date(Date.now() + 60000).toISOString(),
      };
    }),
    closeVoiceSession: sinon.fake.resolves(null),
  };
  const lightCb = sinon.fake.resolves({ success: true });
  const deps = {
    getClient: () => client,
    getMcpTools: sinon.fake.resolves([{ intent: 'device.set', cb: lightCb }]),
    toolNameFromIntent: (intent) => intent.replace('.', '_'),
    mcpToolsToChatApiFormat: (tools) =>
      tools.map((tool) => ({
        type: 'function',
        function: { name: tool.intent.replace('.', '_'), parameters: { type: 'object', properties: {} } },
      })),
    formatToolResult: (result) => JSON.stringify(result),
    buildInstructions: sinon.fake.resolves('You are Gladys.'),
    getSessionConfig: sinon.fake.resolves({
      llmModel: 'mistral-small-latest',
      sttModel: 'voxtral-mini-transcribe-realtime-3',
      ttsModel: 'voxtral-mini-tts-3-0',
      voiceId: 'fr_marie_neutral',
      webSearchEnabled: true,
      libraryId: 'lib1',
      contextBias: ['Kitchen'],
    }),
    ...overrides,
  };
  return { voice: new MistralVoiceSessions(deps), client, lightCb, deps };
}

describe('Mistral voice sessions', () => {
  it('should open a session with the home tools, built-in tools and room context', async () => {
    const { voice, client } = build();
    const session = await voice.createSession(alice, { roomName: 'Kitchen' });
    expect(session).to.include({ id: 'sess1', participantToken: 'token', serverUrl: 'wss://media.example' });
    expect(session.toolNames).to.deep.equal(['device_set']);
    const body = client.createVoiceSession.firstCall.args[0];
    expect(body.instructions).to.contain('You are Gladys.');
    expect(body.instructions).to.contain('"Kitchen"');
    expect(body.stt).to.deep.equal({
      model: 'voxtral-mini-transcribe-realtime-3',
      language: 'fr',
      context_bias: ['Kitchen'],
    });
    expect(body.tts).to.deep.equal({ model: 'voxtral-mini-tts-3-0', voice_id: 'fr_marie_neutral' });
    expect(body.turn).to.deep.equal({ allow_interruptions: true });
    expect(body.tools.map((tool) => tool.type)).to.deep.equal(['function', 'web_search', 'document_library']);
    expect(body.tools[2].library_ids).to.deep.equal(['lib1']);
  });

  it('should run a tool for the owner of the session', async () => {
    const { voice, lightCb } = build();
    const { id } = await voice.createSession(alice);
    const result = await voice.executeTool(alice, id, 'device_set', { value: 1 });
    expect(result).to.deep.equal({ result: '{"success":true}' });
    expect(lightCb.firstCall.args[0]).to.deep.equal({ value: 1 });
  });

  it('should refuse a tool call from another user', async () => {
    const { voice, lightCb } = build();
    const { id } = await voice.createSession(alice);
    try {
      await voice.executeTool(bob, id, 'device_set', {});
      expect.fail('should have thrown');
    } catch (e) {
      expect(e).to.be.instanceOf(ForbiddenError);
    }
    expect(lightCb.called).to.equal(false);
  });

  it('should refuse an unknown session', async () => {
    const { voice } = build();
    try {
      await voice.executeTool(alice, 'nope', 'device_set', {});
      expect.fail('should have thrown');
    } catch (e) {
      expect(e).to.be.instanceOf(NotFoundError);
    }
  });

  it('should give a tool failure back to the agent instead of throwing', async () => {
    const { voice } = build({
      getMcpTools: sinon.fake.resolves([{ intent: 'device.set', cb: sinon.fake.rejects(new Error('offline')) }]),
    });
    const { id } = await voice.createSession(alice);
    const result = await voice.executeTool(alice, id, 'device_set', {});
    expect(result.result).to.contain('offline');
  });

  it('should cap the number of open sessions per user', async () => {
    const { voice } = build();
    await voice.createSession(alice);
    await voice.createSession(alice);
    await voice.createSession(alice);
    try {
      await voice.createSession(alice);
      expect.fail('should have thrown');
    } catch (e) {
      expect(e).to.be.instanceOf(TooManyRequests);
    }
    // another user is not affected
    await voice.createSession(bob);
  });

  it('should close a session on Mistral and forget it', async () => {
    const { voice, client } = build();
    const { id } = await voice.createSession(alice);
    await voice.closeSession(alice, id);
    expect(client.closeVoiceSession.firstCall.args[0]).to.equal(id);
    try {
      await voice.executeTool(alice, id, 'device_set', {});
      expect.fail('should have thrown');
    } catch (e) {
      expect(e).to.be.instanceOf(NotFoundError);
    }
  });
});
