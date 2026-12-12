const { expect } = require('chai');
const sinon = require('sinon').createSandbox();
const Stt = require('../../../lib/stt');
const db = require('../../../models');
const { SYSTEM_VARIABLE_NAMES } = require('../../../utils/constants');
const { NotFoundError } = require('../../../utils/coreErrors');
const { Error422 } = require('../../../utils/httpErrors');

const { fake, assert } = sinon;

describe('stt', () => {
  let services;
  let values;
  let stt;

  beforeEach(() => {
    values = {};
    services = {
      mistral: { stt: { transcribe: fake.resolves({ text: '  turn on the light  ' }) } },
      telegram: {},
    };
    const variable = {
      getValue: fake((name) => Promise.resolve(values[name] || null)),
      setValue: fake((name, value) => {
        values[name] = value;
        return Promise.resolve();
      }),
    };
    const serviceManager = { getService: (name) => services[name] };
    const stateManager = { getAllKeys: () => Object.keys(services) };
    stt = new Stt(variable, serviceManager, stateManager);
  });

  afterEach(() => {
    sinon.restore();
  });

  it('should list the services able to transcribe', () => {
    expect(stt.getProviders()).to.deep.equal([{ provider: 'mistral' }]);
  });

  it('should use the first provider when none is selected', async () => {
    expect(await stt.getActiveProvider()).to.equal('mistral');
  });

  it('should return null without provider', async () => {
    delete services.mistral;
    expect(await stt.getActiveProvider()).to.equal(null);
  });

  it('should transcribe with the active provider', async () => {
    const audio = Buffer.from('audio');
    const result = await stt.transcribe({ audio, contentType: 'audio/webm', language: 'en' });
    expect(result).to.deep.equal({ text: 'turn on the light', provider: 'mistral' });
    assert.calledWith(services.mistral.stt.transcribe, { audio, contentType: 'audio/webm', language: 'en' });
  });

  it('should fail without provider', async () => {
    delete services.mistral;
    let error;
    try {
      await stt.transcribe({ audio: Buffer.from('a') });
    } catch (e) {
      error = e;
    }
    expect(error).to.be.instanceOf(NotFoundError);
    expect(error.message).to.equal('NO_STT_PROVIDER');
  });

  it('should not fall back when the selected provider is gone', async () => {
    values[SYSTEM_VARIABLE_NAMES.STT_ACTIVE_PROVIDER] = 'whisper';
    let error;
    try {
      await stt.transcribe({ audio: Buffer.from('a') });
    } catch (e) {
      error = e;
    }
    expect(error).to.be.instanceOf(NotFoundError);
    assert.notCalled(services.mistral.stt.transcribe);
  });

  it('should refuse an unknown provider', async () => {
    let error;
    try {
      await stt.setActiveProvider('whisper');
    } catch (e) {
      error = e;
    }
    expect(error).to.be.instanceOf(Error422);
  });

  it('should save the provider and name the built-in one', async () => {
    sinon.stub(db.Service, 'findAll').resolves([]);
    const configuration = await stt.setActiveProvider('mistral');
    expect(values[SYSTEM_VARIABLE_NAMES.STT_ACTIVE_PROVIDER]).to.equal('mistral');
    expect(configuration).to.deep.equal({
      active: 'mistral',
      providers: [{ provider: 'mistral', name: 'Mistral AI', selector: 'mistral', status: null }],
    });
  });
});
