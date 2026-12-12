> Part of the [external integrations living spec](../README.md) — the layout, the editing rules and the cross-repo map are there.

# B.17 Inbound webhooks through the public URL of the instance (phase 2, shipped)

Problem: third-party services push their events by webhook (Netatmo: setpoint changes in ~2-3 s instead of the 2-min poll), but a Gladys instance is not reachable from the Internet by itself. The instance is reached through an address its owner controls — `GLADYS_PUBLIC_URL` (Settings → Remote access), typically a Cloudflare Tunnel, a Tailscale Funnel or a reverse proxy in front of the Gladys port. This workstream turns that address into the inbound channel **for all integrations**, without any relay and without the core knowing any of them.

**Declaration in the manifest** — optional `webhooks` field (≤ 3), displayed at install ("will be able to receive events from the Internet through the public URL of your instance"):

```json
"webhooks": [
  { "key": "events", "label": { "en": "Netatmo events" }, "mode": "fire_and_forget" },
  { "key": "callback", "label": { "en": "Subscription callback" }, "mode": "sync" }
]
```

Two modes, because both exist in the field: **`fire_and_forget`** (default) — the third party pushes and only expects an acknowledgment (the Netatmo class); **`sync`** — the caller waits for the **integration's response** (registration challenge/response à la Strava/Microsoft Graph, application-level returns).

**Exposure side**: there is no relay to configure and no shared secret at a third party. The owner gives the instance a public HTTPS address (`GLADYS_PUBLIC_URL`) and the admin generates the Open API key of that integration in its Configuration screen. The core builds the URLs from the two, and the integration registers them with the manufacturer.

**Instance side**: the public routes are `POST|GET /api/v1/webhook/:open_api_key/:selector/:webhook_key` (`authenticated: false`, body read raw, ≤ 256 KB any content type). The Open API key is compared in constant time to the `GLADYS_OPEN_API_KEY` of that `selector`; **anything unknown — bad key, unknown selector, undeclared `webhook_key` — gets a silent empty `200`** (no leak of which selectors or keys exist). Then, per the declared mode:
- `fire_and_forget`: **immediate** `200`, asynchronous relay over the integration WS — `external-integration.webhook.received` `{ "webhook_key", "method", "query", "body", "content_type" }`, without `message_id` or ack; integration disconnected/stopped → lost without error (see doctrine below);
- `sync`: relay `external-integration.webhook.request` (same fields + `message_id`), standard 5 s command ack expected; the integration's `command-result.data` — `{ "status": 200–499, "content_type", "body" }` (body ≤ 64 KB) — is returned as-is to the third party; timeout, stopped integration or an out-of-contract answer → empty `200`.

A third party bans a webhook after a few consecutive failures (observed with Netatmo, 5 failures): the caller always gets a `200` unless the integration itself answered in `sync` mode.

**"Trigger, not data" doctrine** (to transpose into the developer docs B.12): webhook events arrive duplicated, late, out of order, and their payloads are partial or misleading. A webhook is for **triggering a refresh** via the manufacturer's API, never for applying the payload as a state — which is also what makes `fire_and_forget` losses painless: polling remains the source of truth and catches everything up.

**Key and UI (standard block, rendered by the core — the `GLADYS_PREFER_LOCAL` pattern)**: the admin lands on a "**Webhooks**" block of the Configuration screen, displayed only if the manifest declares `webhooks`. Without a public URL the block says so and links to Settings → Remote access; otherwise it shows the full URLs, a button to generate a random key and one to save a pasted key. The key is stored under the reserved config key **`GLADYS_OPEN_API_KEY`** (secret, scoped to the `service_id`, rejected for writing on the integration's `POST /config` like any `GLADYS_*` key). Generating a new key replaces the previous one: the URLs change and the integration re-registers them.

**Integration side**: `GET /api/integration/v1/webhook` → `{ "available": true|false, "webhooks": [ { "key", "mode", "url" } ] }` (URLs ready to register with the third party — the Netatmo pattern: `addwebhook` on every successful connection, best effort); event `external-integration.webhook-updated` when availability changes (public URL set or removed, key generated or changed). `available: false` (no public URL, or no key yet) → the integration degrades to poll-only. SDK: `getWebhooks()`, `onWebhook(key, cb)` — in `fire_and_forget` the callback's return is ignored; in `sync` the resolved value `{ status?, contentType?, body? }` goes into the `command-result`.

Security, stated honestly: the URL **is** the secret (unauthenticated payloads — anyone with the URL can post; authenticity verification — provider signature — belongs to the integration); the key is scoped to the inbound webhooks of that one integration, and the admin revokes it by generating a new one; an integration's events are only routed to it (selector in the URL + declared `webhook_key`); the address is the owner's own tunnel, so the exposure is theirs to grant and to close; sizes bounded in both directions.
