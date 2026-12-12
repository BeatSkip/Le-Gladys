const fse = require('fs-extra');
const logger = require('../../../utils/logger');

/**
 * @description Stop streaming.
 * @param {string} cameraSelector - The camera to stream.
 * @returns {Promise} Resolve when stream stopped.
 * @example
 * stopStreaming('my-camera');
 */
async function stopStreaming(cameraSelector) {
  const liveStream = this.liveStreams.get(cameraSelector);
  if (!liveStream) {
    return;
  }
  // First, remove the live stream from the Map
  this.liveStreams.delete(cameraSelector);
  const { liveStreamingProcess, fullFolderPath, watchAbortController } = liveStream;
  // The stream is still starting: it has no ffmpeg process and no temp folder yet.
  // Removing its entry above is what stops it; startStreaming checks the entry is
  // still its own before spawning ffmpeg.
  const streamStarted = liveStreamingProcess !== undefined;
  if (streamStarted) {
    // Abort the file watcher
    if (watchAbortController.abort) {
      watchAbortController.abort();
    }
    // Kill the ffmpeg process
    try {
      liveStreamingProcess.kill();
    } catch (e) {
      logger.debug(e);
    }
    // Delete the temp folder
    await fse.remove(fullFolderPath);
  }
  // We clear the interval that checks every X seconds if a live is active
  if (this.liveStreams.size === 0 && this.checkIfLiveActiveInterval) {
    clearInterval(this.checkIfLiveActiveInterval);
    this.checkIfLiveActiveInterval = null;
  }
}

module.exports = {
  stopStreaming,
};
