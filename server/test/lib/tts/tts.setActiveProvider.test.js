const { expect } = require('chai');

const { buildTts, registerFakeTtsProvider } = require('./testUtils.test');
const { Error422 } = require('../../../utils/httpErrors');
const { SYSTEM_VARIABLE_NAMES } = require('../../../utils/constants');

describe('tts.setActiveProvider', () => {
  it('should persist a valid provider and return the new configuration', async () => {
    const { tts, stateManager, variableStore } = buildTts();
    registerFakeTtsProvider(stateManager, 'ext-piper-tts');
    const configuration = await tts.setActiveProvider('ext-piper-tts');
    expect(configuration).to.deep.equal({
      active: 'ext-piper-tts',
      // no t_service row nor manifest name here: raw fallback
      providers: [
        { provider: 'ext-piper-tts', name: 'ext-piper-tts', selector: 'ext-piper-tts', status: null },
      ],
    });
    expect(variableStore.get(SYSTEM_VARIABLE_NAMES.TTS_ACTIVE_PROVIDER)).to.equal('ext-piper-tts');
  });

  it('should refuse a provider that is not available', async () => {
    const { tts, variable } = buildTts();
    await expect(tts.setActiveProvider('ext-gone-tts')).to.be.rejectedWith(Error422);
    expect(variable.setValue.callCount).to.equal(0);
  });
});
