# Plan: replace Gladys Plus with Mistral (and self-hosted equivalents)

Status: **implemented** (Phases 0–4 shipped on `feat/mistral-replace-gladys-plus`). Date: 2026-12-12.

## Decisions taken

- Mistral ships as a **built-in service** (`server/services/mistral`), configured with an API key; no container needed for chat/STT/TTS.
- Voice centrepiece: **Mistral Voice Agents** (Voxtral 3 voice agent SDK, LiveKit-based) — realtime, interruptible, tool-calling, browser (WebRTC) and phone (SIP).
- In scope beyond AI: remote access + remote MCP, backups, Alexa/Google via Matter, energy data sources.
- Extras in scope: web search in chat, house document library, bill OCR → energy contract, EU / zero-retention option.
- Gladys Plus is removed entirely (code, routes, UI, i18n, CI, `@gladysassistant/gladys-gateway-js`).

## Phase 0 — Strip Gladys Plus

- Delete `server/lib/gateway/**` except logic that moves elsewhere (weekly digest → `lib/ai`, backup engine → `lib/backup`, version check → `lib/system`).
- Delete `/api/v1/gateway/*` routes; keep thin replacements under neutral names (`/api/v1/ai/*`, `/api/v1/stt`, `/api/v1/voice/*`, `/api/v1/backup/*`).
- Front: delete `components/gateway/*` (upsell, recovery codes, mobile gateway login), header trial/subscription notices, `gateway-*` routes, alexa-gateway / google-home-gateway / enedis-gateway pages, Plus i18n keys (en/fr/de/es).
- Delete `.github/workflows/gladys-plus-*`, `publish-gladys-plus-production.yml`, `front/wrangler.gladys-plus.toml`, Plus bits of `vite.config.mjs`, `Dockerfile.buildx`, `config.gladysGatewayServerUrl`.
- `AI_PROVIDER` absent now means **no AI** (was Gladys Plus); `TTS` default likewise. Messages that said "Gladys Plus required" say "configure an AI provider".
- Migration: drop Plus-only variables (`GLADYS_GATEWAY_*`).
- Tests: remove Plus tests, keep suite green.

## Phase 1 — Built-in `mistral` service

- Settings page (replaces the `openai` integration page): API key, region/ZDR toggle, model per role:
  - chat (default Mistral Small 4 / Medium), intent classification (Ministral), vision (vision-capable model), OCR, TTS voice.
  - **Model IDs are editable settings** — Voxtral 3 is public preview and IDs differ across docs.
- Generalise `aiChat` provider resolution: `AI_PROVIDER` may name a built-in service exposing `ai.chat(request)` (today only `type: "ai"` external integrations qualify). Keep "no silent fallback".
- TTS: `mistral` exposes `tts.synthesize` (Voxtral TTS) — plugs into existing `tts.getSpeechUrl` unchanged.
- **New STT provider layer** (`server/lib/stt`, mirror of `lib/tts`): `getActiveProvider`, `transcribe(audio, contentType, language)`; `mistral` exposes `stt.transcribe` (Voxtral transcribe). `processVoiceMessage` moves to it.
- Camera → AI images go through the vision model.

## Phase 2 — Voice Agents (centrepiece)

Architecture (verified against `@mistralai/mistralai` 4.1.0): **Mistral hosts the media server and the agent** — no LiveKit to self-host.

```
Browser / wall tablet                Gladys server                     Mistral
  │ 1. POST /api/v1/service/mistral/voice/session ──► POST /v1/audio/sessions
  │                                   (API key stays here; tools = the user's
  │                                    MCP tools + web_search + document_library)
  │ ◄── { id, participantToken, serverUrl, toolNames }
  │ 2. WebRTC (livekit-client, via @mistralai/mistralai/extra/voice-agents/browser) ──► Voxtral STT → LLM → Voxtral TTS
  │ 3. function tool call → POST .../voice/session/:id/tool ──► MCP tool run as the session owner
```

- Sessions are tracked server-side (`services/mistral/lib/mistral.voice.js`): a tool call is only run for the user who opened the session; max 3 open sessions per user.
- Features: barge-in (`turn.allow_interruptions`), live transcript, context bias with room/device/scene names, per-room "satellite" mode (room name injected in the instructions).
- Phone (SIP) is enterprise-only on Mistral's side: out of scope until available on the account.
- Fallback: batch pipeline (Phase 1 STT → chat → TTS) stays for scenes, Telegram voice notes and when the browser has no WebRTC.

## Phase 3 — Extras

- Web search tool in chat (Mistral built-in), admin toggle.
- House document library: upload manuals/PDFs → Mistral library; assistant answers from them; management UI in Mistral settings.
- Bill OCR: upload an electricity bill on the energy contract page → Mistral OCR → prefilled contract (user confirms).
- EU / zero-data-retention setting, stated plainly on the settings page.

## Phase 4 — Non-AI replacements

- **Remote access**: docs + settings helpers for Tailscale / Cloudflare Tunnel; local auth only.
- **Remote MCP**: existing MCP server exposed with bearer-token/OAuth auth so Mistral Vibe can add it as a custom MCP connector.
- **Webhooks / OwnTracks**: local endpoints, public through the tunnel.
- **Backups**: reuse the encrypted backup engine; targets = local dir, S3-compatible, SMB, rclone; schedule + health kept; restore from file.
- **Alexa / Google Home**: removed; docs + UI pointer to `matterbridge`.
- **Energy**: Ecowatt via RTE API (user key), Tempo via RTE/public API, Enedis via Linky TIC (zigbee2mqtt) or token-based proxy.
- **Version check**: GitHub releases of this fork.

## Order of work

Phase 0 and 1 land together (no window without AI), then 2, 3, 4. One branch per phase in `Le-Gladys`.
