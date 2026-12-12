const DEFAULT_BASE_URL = 'https://www.api-couleur-tempo.fr/api';
const REQUEST_TIMEOUT_MS = 15 * 1000;
// today/tomorrow are polled by every dashboard box: the colour of tomorrow is
// published once a day around 11:00, a few minutes of cache is plenty
const DAY_CACHE_TTL_MS = 10 * 60 * 1000;

const COLOURS_BY_CODE = {
  1: 'blue',
  2: 'white',
  3: 'red',
};

/**
 * @description Tempo season of a date: a season runs from September 1st to
 * August 31st ("2025-2026").
 * @param {string} date - Date as YYYY-MM-DD.
 * @returns {string} The season.
 * @example
 * getSeason('2026-01-15'); // '2025-2026'
 */
function getSeason(date) {
  const [year, month] = date.split('-').map((part) => parseInt(part, 10));
  return month >= 9 ? `${year}-${year + 1}` : `${year - 1}-${year}`;
}

/**
 * @description List the Tempo seasons covering a period.
 * @param {string} from - First day (YYYY-MM-DD).
 * @param {string} to - Last day (YYYY-MM-DD).
 * @returns {Array<string>} The seasons, oldest first.
 * @example
 * getSeasonsBetween('2024-12-01', '2026-01-15'); // ['2024-2025', '2025-2026']
 */
function getSeasonsBetween(from, to) {
  const firstYear = parseInt(getSeason(from).split('-')[0], 10);
  const lastYear = parseInt(getSeason(to).split('-')[0], 10);
  const seasons = [];
  for (let year = firstYear; year <= lastYear; year += 1) {
    seasons.push(`${year}-${year + 1}`);
  }
  return seasons;
}

/**
 * @description Convert a day of the public API into a Gladys colour.
 * @param {object} day - The API day { dateJour, codeJour }.
 * @returns {string} 'blue', 'white', 'red' or 'unknown'.
 * @example
 * toColour({ dateJour: '2026-01-15', codeJour: 3 }); // 'red'
 */
function toColour(day) {
  return (day && COLOURS_BY_CODE[day.codeJour]) || 'unknown';
}

/**
 * @description Client of the public Tempo calendar (api-couleur-tempo.fr,
 * which republishes the RTE Tempo colours, no account needed).
 * @param {object} [options] - Options.
 * @param {string} [options.baseUrl] - API base URL.
 * @param {Function} [options.fetchImpl] - Fetch implementation (tests).
 * @example
 * const client = new TempoClient();
 */
function TempoClient({ baseUrl = DEFAULT_BASE_URL, fetchImpl } = {}) {
  this.baseUrl = baseUrl;
  this.fetchImpl = fetchImpl;
  this.dayCache = new Map();
}

TempoClient.prototype.request = async function request(path) {
  const fetchImpl = this.fetchImpl || global.fetch;
  const response = await fetchImpl(`${this.baseUrl}${path}`, {
    headers: { Accept: 'application/json', 'User-Agent': 'Gladys-Assistant' },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!response.ok) {
    throw new Error(`TEMPO_API_ERROR_${response.status}`);
  }
  return response.json();
};

/**
 * @description Colours of today and tomorrow ('unknown' until published).
 * @returns {Promise<object>} Resolve with { today, tomorrow }.
 * @example
 * const { today, tomorrow } = await client.getTodayAndTomorrow();
 */
TempoClient.prototype.getTodayAndTomorrow = async function getTodayAndTomorrow() {
  const cached = this.dayCache.get('today-tomorrow');
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value;
  }
  const [today, tomorrow] = await Promise.all([this.request('/jourTempo/today'), this.request('/jourTempo/tomorrow')]);
  const value = { today: toColour(today), tomorrow: toColour(tomorrow) };
  // an unknown tomorrow is refreshed sooner than a published one
  this.dayCache.set('today-tomorrow', { value, expiresAt: Date.now() + DAY_CACHE_TTL_MS });
  return value;
};

/**
 * @description Known colours of every day from a date to today (or tomorrow
 * when already published).
 * @param {string} from - First day (YYYY-MM-DD).
 * @param {string} to - Today (YYYY-MM-DD), used to know the seasons to fetch.
 * @returns {Promise<Array<object>>} Resolve with [{ date: 'YYYY-MM-DD', value: 'blue' }].
 * @example
 * const days = await client.getDaysSince('2025-12-01', '2026-01-15');
 */
TempoClient.prototype.getDaysSince = async function getDaysSince(from, to) {
  const query = getSeasonsBetween(from, to)
    .map((season) => `periode%5B%5D=${encodeURIComponent(season)}`)
    .join('&');
  const days = await this.request(`/joursTempo?${query}`);
  return (Array.isArray(days) ? days : [])
    .filter((day) => typeof day.dateJour === 'string' && day.dateJour >= from)
    .map((day) => ({ date: day.dateJour, value: toColour(day) }))
    .filter((day) => day.value !== 'unknown');
};

module.exports = {
  TempoClient,
  getSeason,
  getSeasonsBetween,
  toColour,
};
