const POLL_INTERVAL_MS = 3000;
const FIRST_POLL_DELAY_MS = 5000;
const TIMEOUT_MS = 10 * 60 * 1000;

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

// After a restore Gladys shuts down and the container restarts it: wait for the
// API to go away (or for the first delay), then for it to answer again.
export const waitForGladysRestart = async httpClient => {
  const start = Date.now();
  await sleep(FIRST_POLL_DELAY_MS);
  while (Date.now() - start < TIMEOUT_MS) {
    try {
      await httpClient.get('/api/v1/ping');
      return true;
    } catch (e) {
      await sleep(POLL_INTERVAL_MS);
    }
  }
  return false;
};
