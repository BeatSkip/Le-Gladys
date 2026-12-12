const { expect } = require('chai');
const sinon = require('sinon').createSandbox();

const { MistralClient, extensionForAudio } = require('../../../services/mistral/lib/mistral.client');
const { Error400, Error429 } = require('../../../utils/httpErrors');
const { ExternalIntegrationUnavailableError, ServiceNotConfiguredError } = require('../../../utils/coreErrors');

/**
 * @description Build a fake fetch answering one response.
 * @param {number} status - HTTP status.
 * @param {object|string} body - Response body.
 * @returns {Function} Sinon fake.
 * @example
 * const fetch = fakeFetch(200, { ok: true });
 */
function fakeFetch(status, body) {
  return sinon.fake.resolves({
    ok: status >= 200 && status < 300,
    status,
    statusText: 'status',
    text: async () => (typeof body === 'string' ? body : JSON.stringify(body)),
  });
}

describe('MistralClient', () => {
  it('should refuse to be built without an API key', () => {
    expect(() => new MistralClient({ apiKey: null })).to.throw(ServiceNotConfiguredError);
  });

  it('should send a chat completion with the bearer key to the EU API', async () => {
    const fetchImpl = fakeFetch(200, { choices: [] });
    const client = new MistralClient({ apiKey: 'secret', fetchImpl });
    await client.chatCompletion({ model: 'mistral-small-latest', messages: [] });
    const [url, options] = fetchImpl.firstCall.args;
    expect(url).to.equal('https://api.mistral.ai/v1/chat/completions');
    expect(options.method).to.equal('POST');
    expect(options.headers.Authorization).to.equal('Bearer secret');
    expect(JSON.parse(options.body)).to.deep.equal({ model: 'mistral-small-latest', messages: [] });
  });

  it('should use a custom base URL without trailing slash', async () => {
    const fetchImpl = fakeFetch(200, { data: [{ id: 'm' }] });
    const client = new MistralClient({ apiKey: 'secret', baseUrl: 'https://mistral.example.com/', fetchImpl });
    const models = await client.listModels();
    expect(models).to.deep.equal([{ id: 'm' }]);
    expect(fetchImpl.firstCall.args[0]).to.equal('https://mistral.example.com/v1/models');
  });

  it('should decode the base64 audio of a speech response', async () => {
    const fetchImpl = fakeFetch(200, { audio_data: Buffer.from('mp3-bytes').toString('base64') });
    const client = new MistralClient({ apiKey: 'secret', fetchImpl });
    const audio = await client.speech({ model: 'voxtral-mini-tts-3-0', input: 'Hello', voiceId: 'gb_jane_neutral' });
    expect(audio.toString()).to.equal('mp3-bytes');
    expect(JSON.parse(fetchImpl.firstCall.args[1].body)).to.deep.equal({
      model: 'voxtral-mini-tts-3-0',
      input: 'Hello',
      voice_id: 'gb_jane_neutral',
      response_format: 'mp3',
    });
  });

  it('should send a transcription as multipart with language and context bias', async () => {
    const fetchImpl = fakeFetch(200, { text: '  turn on the kitchen light ' });
    const client = new MistralClient({ apiKey: 'secret', fetchImpl });
    const result = await client.transcribe({
      model: 'voxtral-mini-transcribe-3',
      audio: Buffer.from('audio'),
      contentType: 'audio/webm;codecs=opus',
      language: 'en',
      contextBias: ['Kitchen', 'Living room'],
    });
    expect(result).to.deep.equal({ text: 'turn on the kitchen light' });
    const form = fetchImpl.firstCall.args[1].body;
    expect(form.get('model')).to.equal('voxtral-mini-transcribe-3');
    expect(form.get('language')).to.equal('en');
    expect(form.getAll('context_bias')).to.deep.equal(['Kitchen', 'Living room']);
    expect(form.get('file').name).to.equal('audio.webm');
  });

  it('should flatten a conversation answer with its sources', async () => {
    const fetchImpl = fakeFetch(200, {
      outputs: [
        { type: 'tool.execution', name: 'web_search' },
        {
          type: 'message.output',
          content: [
            { type: 'text', text: 'The bakery opens at 7.' },
            { type: 'tool_reference', title: 'Bakery', url: 'https://bakery.example' },
          ],
        },
      ],
    });
    const client = new MistralClient({ apiKey: 'secret', fetchImpl });
    const answer = await client.conversation({ model: 'm', inputs: 'q', tools: [{ type: 'web_search' }] });
    expect(answer).to.equal('The bakery opens at 7. [Bakery](https://bakery.example)');
    expect(JSON.parse(fetchImpl.firstCall.args[1].body)).to.include({ store: false, stream: false });
  });

  it('should parse the structured annotation of an OCR', async () => {
    const fetchImpl = fakeFetch(200, {
      pages: [{ markdown: 'page 1' }, { markdown: 'page 2' }],
      document_annotation: '{"supplier":"Volt"}',
    });
    const client = new MistralClient({ apiKey: 'secret', fetchImpl });
    const result = await client.ocr({
      model: 'mistral-ocr-latest',
      dataUrl: 'data:application/pdf;base64,AAAA',
      annotationSchema: { type: 'object' },
    });
    expect(result).to.deep.equal({ markdown: 'page 1\n\npage 2', annotation: { supplier: 'Volt' } });
    const body = JSON.parse(fetchImpl.firstCall.args[1].body);
    expect(body.document).to.deep.equal({ type: 'document_url', document_url: 'data:application/pdf;base64,AAAA' });
    expect(body.document_annotation_format.type).to.equal('json_schema');
  });

  it('should map a 429 to the Gladys rate-limit error', async () => {
    const client = new MistralClient({ apiKey: 'secret', fetchImpl: fakeFetch(429, 'too many') });
    try {
      await client.listModels();
      expect.fail('should have thrown');
    } catch (e) {
      expect(e).to.be.instanceOf(Error429);
    }
  });

  it('should map a 401 to an unavailable provider, without the key in the message', async () => {
    const client = new MistralClient({ apiKey: 'secret', fetchImpl: fakeFetch(401, 'Unauthorized') });
    try {
      await client.listModels();
      expect.fail('should have thrown');
    } catch (e) {
      expect(e).to.be.instanceOf(ExternalIntegrationUnavailableError);
      expect(e.message).to.equal('MISTRAL_UNAUTHORIZED');
    }
  });

  it('should map a refused payload to a 400', async () => {
    const client = new MistralClient({ apiKey: 'secret', fetchImpl: fakeFetch(422, 'Extra inputs') });
    try {
      await client.chatCompletion({});
      expect.fail('should have thrown');
    } catch (e) {
      expect(e).to.be.instanceOf(Error400);
    }
  });

  it('should map a network failure to an unavailable provider', async () => {
    const client = new MistralClient({ apiKey: 'secret', fetchImpl: sinon.fake.rejects(new Error('ECONNRESET')) });
    try {
      await client.listModels();
      expect.fail('should have thrown');
    } catch (e) {
      expect(e).to.be.instanceOf(ExternalIntegrationUnavailableError);
      expect(e.message).to.equal('MISTRAL_UNAVAILABLE');
    }
  });

  it('should name an audio upload after its MIME type', () => {
    expect(extensionForAudio('audio/ogg; codecs=opus')).to.equal('ogg');
    expect(extensionForAudio('audio/mp4')).to.equal('m4a');
    expect(extensionForAudio('application/octet-stream')).to.equal('bin');
  });
});
