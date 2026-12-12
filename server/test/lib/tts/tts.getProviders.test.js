const { expect } = require('chai');

const { buildTts, registerFakeTtsProvider } = require('./testUtils.test');

describe('tts.getProviders', () => {
  it('should list no provider when no service exposes tts.synthesize', () => {
    const { tts } = buildTts();
    expect(tts.getProviders()).to.deep.equal([]);
  });

  it('should list every service exposing tts.synthesize, and only those', () => {
    const { tts, stateManager } = buildTts();
    registerFakeTtsProvider(stateManager, 'ext-piper-tts');
    // a device service without the tts capability is not a provider
    stateManager.setState('service', 'philips-hue', { device: {} });
    // a service exposing a non-callable tts.synthesize is not a provider
    stateManager.setState('service', 'broken-service', { tts: { synthesize: 'not-a-function' } });
    expect(tts.getProviders()).to.deep.equal([{ provider: 'ext-piper-tts' }]);
  });
});
