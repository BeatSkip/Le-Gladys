// Injected at build time from the root package.json (vite.config.mjs), the
// same field the server reads at startup.
const FRONT_VERSION = process.env.GLADYS_FRONT_VERSION;

export const getFrontVersion = () => FRONT_VERSION;
