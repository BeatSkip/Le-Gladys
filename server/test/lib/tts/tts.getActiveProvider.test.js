const { expect } = require('chai');

const { buildTts, registerFakeTtsProvider } = require('./testUtils.test');
const { SYSTEM_VARIABLE_NAMES } = require('../../../utils/constants');

describe('tts.getActiveProvider', () => {
  it('should return null when no provider exists', async () => {
    const { tts } = buildTts();
    expect(await tts.getActiveProvider()).to.equal(null);
  });

  it('should default to the first available provider when none is stored', async () => {
    const { tts, stateManager } = buildTts();
    registerFakeTtsProvider(stateManager, 'mistral');
    expect(await tts.getActiveProvider()).to.equal('mistral');
  });

  it('should return the stored provider', async () => {
    const { tts, variableStore } = buildTts();
    variableStore.set(SYSTEM_VARIABLE_NAMES.TTS_ACTIVE_PROVIDER, 'ext-piper-tts');
    expect(await tts.getActiveProvider()).to.equal('ext-piper-tts');
  });
});
