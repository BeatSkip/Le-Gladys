const { getProviders, getActiveProvider, setActiveProvider, getProviderConfiguration } = require('./stt.providers');
const { transcribe } = require('./stt.transcribe');

// Speech-to-text, the mirror of lib/tts: a pluggable provider (any service
// exposing stt.transcribe), selected per instance by an administrator.
const Stt = function Stt(variable, service, stateManager) {
  this.variable = variable;
  this.service = service;
  this.stateManager = stateManager;
};

Stt.prototype.getProviders = getProviders;
Stt.prototype.getActiveProvider = getActiveProvider;
Stt.prototype.setActiveProvider = setActiveProvider;
Stt.prototype.getProviderConfiguration = getProviderConfiguration;
Stt.prototype.transcribe = transcribe;

module.exports = Stt;
