const local = {
  localApiUrl: process.env.LOCAL_API_URL || 'http://localhost:1443',
  webSocketUrl: process.env.WEBSOCKET_URL || 'ws://localhost:1443',
  demoMode: process.env.DEMO_MODE === 'true',
  demoRequestTime: process.env.DEMO_REQUEST_TIME || 0
};

const prod = {
  localApiUrl: process.env.LOCAL_API_URL || window.location.origin,
  webSocketUrl: process.env.WEBSOCKET_URL,
  demoMode: process.env.DEMO_MODE === 'true',
  demoRequestTime: process.env.DEMO_REQUEST_TIME || 0
};

const config = process.env.NODE_ENV === 'production' ? prod : local;

export default config;
