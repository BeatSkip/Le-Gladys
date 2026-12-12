const logger = require('../../../utils/logger');

const randomIntFromInterval = (min, max) => {
  // min and max included
  return Math.floor(Math.random() * (max - min + 1) + min);
};

/**
 * @description Init Enedis scheduled sync.
 * @returns {null} Return when scheduled.
 * @example
 * init();
 */
function init() {
  // Enedis publishes the data of a day the next morning (around 08:00): Conso
  // API asks for one sync a day, between 06:00 and 10:00 at an unusual minute,
  // so every instance picks a random time in the 08:00-09:59 range (and a
  // second chance in the evening when the morning data was late).
  if (!this.syncEnedisJob) {
    const rSecond = randomIntFromInterval(0, 59);
    const rMinute = randomIntFromInterval(1, 58);
    const rHour = randomIntFromInterval(8, 9);
    this.syncEnedisJob = this.gladys.scheduler.scheduleJob(`${rSecond} ${rMinute} ${rHour},19 * * *`, () => {
      if (!this.consoApi.token) {
        logger.debug('Enedis: no Conso API token configured, skipping scheduled sync.');
        return null;
      }
      return this.sync(false);
    });
  }

  return null;
}

module.exports = {
  init,
};
