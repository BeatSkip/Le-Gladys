import dayjs from 'dayjs';

import { version as GLADYS_VERSION } from '../../../../package.json';
import { uuid, daysAgo, minutesAgo } from './helpers';

// Demo fixtures for the system, backups, remote access, sessions and background jobs pages.
const system = {
  'get /api/v1/ai/models': {
    models: [
      { id: 'mistral-medium-latest', name: 'Mistral Medium' },
      { id: 'mistral-small-latest', name: 'Mistral Small' },
      { id: 'magistral-medium-latest', name: 'Magistral Medium' }
    ]
  },
  'get /api/v1/backup': [1, 2, 3].map(daysOld => ({
    name: `gladys-backup-${dayjs(daysAgo(daysOld)).format('YYYY-MM-DD-HH-mm-ss')}.tar.gz.enc`,
    size: 2024000100 - daysOld * 8412000,
    created_at: daysAgo(daysOld),
    encrypted: true
  })),
  'get /api/v1/backup/settings': {
    enabled: true,
    retention_count: 7,
    encrypted: true,
    last_success_at: daysAgo(1),
    last_error: null,
    folder: '/var/lib/gladysassistant/backups/archives'
  },
  'get /api/v1/variable/GLADYS_PUBLIC_URL': {
    value: 'https://home.example.com'
  },
  'get /api/v1/ping': {},
  'get /api/v1/system/info': {
    hostname: 'Raspberry Pi 4',
    type: 'Linux',
    platform: 'linux',
    arch: 'x64',
    release: '18.5.0',
    uptime: 662555,
    loadavg: [1.908203125, 3.01513671875, 3.64013671875],
    totalmem: 17179869184,
    freemem: 492482560,
    cpus: [
      {
        model: 'ARM Cortex-A72',
        speed: 1800,
        times: {
          user: 34606730,
          nice: 0,
          sys: 24855850,
          idle: 100527470,
          irq: 0
        }
      },
      {
        model: 'ARM Cortex-A72',
        speed: 1800,
        times: {
          user: 22568450,
          nice: 0,
          sys: 10605290,
          idle: 126800520,
          irq: 0
        }
      },
      {
        model: 'ARM Cortex-A72',
        speed: 1800,
        times: {
          user: 34765800,
          nice: 0,
          sys: 20890230,
          idle: 104318270,
          irq: 0
        }
      },
      {
        model: 'ARM Cortex-A72',
        speed: 1800,
        times: {
          user: 18691910,
          nice: 0,
          sys: 8683980,
          idle: 132598350,
          irq: 0
        }
      }
    ],
    network_interfaces: {},
    nodejs_version: 'v24.4.1',
    // The version of the branch the demo was built from, so the system page
    // never announces a release from years ago
    gladys_version: `v${GLADYS_VERSION}`,
    is_docker: true,
    new_release_available: false
  },
  // the demo runs in the browser: its "server" clock is the clock of this device
  'get /api/v1/system/clock': () => ({ server_time: new Date().toISOString() }),
  'get /api/v1/system/clock/sync': {
    available: true,
    can_ntp: true,
    ntp_enabled: true,
    ntp_synchronized: true,
    in_container: false
  },
  'get /api/v1/system/disk': {
    filesystem: '/dev/disk1s1',
    size: 499313172480,
    used: 464613756928,
    available: 28587036672,
    capacity: 0.953000005,
    mountpoint: '/'
  },
  'get /api/v1/system/container': [
    {
      name: '/gladys',
      state: 'running',
      id: '9e5f09775f897624deb1eb2ec8688c1b300d81bc3727fc71ae3290d3d8f71fa9',
      created_at: 1561506899
    }
  ],
  'get /api/v1/session': [
    {
      useragent:
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15',
      minutesOld: 35
    },
    {
      useragent:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1',
      minutesOld: 220
    },
    {
      useragent:
        'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36',
      minutesOld: 1500
    },
    {
      useragent:
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
      minutesOld: 4300
    }
  ].map(({ useragent, minutesOld }, index) => ({
    id: uuid(`session-${index}`),
    token_type: 'refresh_token',
    scope: ['dashboard:write', 'dashboard:read'],
    valid_until: dayjs()
      .add(30, 'day')
      .toISOString(),
    last_seen: minutesAgo(minutesOld),
    revoked: false,
    useragent,
    created_at: minutesAgo(minutesOld),
    updated_at: minutesAgo(minutesOld)
  })),
  'get /api/v1/setup': {
    account_configured: true
  },
  'get /api/v1/job': [
    {
      id: 'f69252f4-1216-4021-8fc0-83234da71a4a',
      type: 'monthly-device-state-aggregate',
      status: 'success',
      progress: 100,
      data: {},
      created_at: dayjs()
        .subtract(1, 'hour')
        .toISOString()
    },
    {
      id: 'b2d590aa-40d7-435a-910a-cf370dde06a9',
      type: 'daily-device-state-aggregate',
      status: 'success',
      progress: 98,
      data: {},
      created_at: dayjs()
        .subtract(1, 'hour')
        .toISOString()
    },
    {
      id: 'd1e7ee47-229c-4b9f-bbaa-201db860cc25',
      type: 'hourly-device-state-aggregate',
      status: 'success',
      progress: 100,
      data: {},
      created_at: dayjs()
        .subtract(1, 'hour')
        .toISOString()
    },
    {
      id: '06411e01-a909-4531-9246-2e935c16ba69',
      type: 'monthly-device-state-aggregate',
      status: 'success',
      progress: 100,
      data: {},
      created_at: dayjs()
        .subtract(2, 'hour')
        .toISOString()
    },
    {
      id: '10469873-569a-4dfb-b35c-4468c26542a4',
      type: 'daily-device-state-aggregate',
      status: 'success',
      progress: 100,
      data: {},
      created_at: dayjs()
        .subtract(2, 'hour')
        .toISOString()
    },
    {
      id: '5307b306-8d95-41e3-9ec6-a5c29d386c9b',
      type: 'hourly-device-state-aggregate',
      status: 'success',
      progress: 100,
      data: {},
      created_at: dayjs()
        .subtract(2, 'hour')
        .toISOString()
    },
    {
      id: 'c3da516f-3565-4b00-be82-ddd00fe39a12',
      type: 'monthly-device-state-aggregate',
      status: 'success',
      progress: 100,
      data: {},
      created_at: dayjs()
        .subtract(3, 'hour')
        .toISOString()
    },
    {
      id: '5ca896b5-e810-48f5-bfb6-f3039a6776c5',
      type: 'daily-device-state-aggregate',
      status: 'success',
      progress: 100,
      data: {},
      created_at: dayjs()
        .subtract(3, 'hour')
        .toISOString()
    },
    {
      id: 'ae916efe-6209-49cb-a2fc-323f3ab5f91d',
      type: 'hourly-device-state-aggregate',
      status: 'success',
      progress: 100,
      data: {},
      created_at: dayjs()
        .subtract(3, 'hour')
        .toISOString()
    }
  ]
};

export default system;
