/**
 * @description Start streaming.
 * @param {string} cameraSelector - The camera to stream.
 * @param {number} segmentDuration - The duration of one segment in seconds.
 * @returns {Promise} Resolve when stream started.
 * @example
 * startStreaming(device);
 */
async function startStreamingIfNotStarted(cameraSelector, segmentDuration) {
  const liveStreamingStarted = this.liveStreamsStarting.get(cameraSelector);
  if (liveStreamingStarted) {
    return liveStreamingStarted;
  }
  try {
    const liveStreamStartingPromise = this.startStreaming(cameraSelector, segmentDuration);
    this.liveStreamsStarting.set(cameraSelector, liveStreamStartingPromise);
    const result = await liveStreamStartingPromise;
    this.liveStreamsStarting.delete(cameraSelector);
    return result;
  } catch (e) {
    this.liveStreamsStarting.delete(cameraSelector);
    throw e;
  }
}

module.exports = {
  startStreamingIfNotStarted,
};
