# agora-soniox-omnio-nextjs

A Next.js voice agent on Soniox Omnio, a speech-to-speech model, running on Agora Conversational AI Engine. You talk, the agent (Emma) answers in the Omnio voice, and the page shows a live transcript, agent state and per-stage latency. Latency metrics are not yet available for Soniox Omnio sessions, so the latency panel stays empty. Built with the [`agora-agents`](https://www.npmjs.com/package/agora-agents) TypeScript SDK and its `SonioxOmnio` vendor.

Built on `agora-agents` v3. Soniox Omnio is an Early Access (EAP) provider: each start is an ephemeral session, and the SDK adds the `agora-feature: avatar-actions` header for you, so you only supply credentials. Your Agora project must be entitled to the feature. The SDK v2 version of this recipe lives on the `v2` branch.

## Requirements

- Node.js 22+ and pnpm 10+.
- The [Agora CLI](https://github.com/AgoraIO-Community/cli) (optional, but the fastest path).
- An Agora project with an App ID, an App Certificate and Conversational AI enabled ([Agora Console](https://console.agora.io)).
- A Soniox API key with access to Soniox Omnio.

## Quick start

```bash
agora init my-soniox-agent --recipe agora-soniox-omnio-nextjs
cd my-soniox-agent
```

`agora init` clones this repo, binds an Agora project and writes `.env.local` with `NEXT_PUBLIC_AGORA_APP_ID` and `NEXT_AGORA_APP_CERTIFICATE`. Add the Soniox values to `.env.local`:

```bash
NEXT_SONIOX_API_KEY=<your Soniox API key>
```

Then:

```bash
pnpm install
pnpm run dev
```

Open the URL that `pnpm run dev` prints, allow microphone access, and start the conversation.

### Manual setup

```bash
git clone https://github.com/AgoraIO-Community/agora-soniox-omnio-nextjs
cd agora-soniox-omnio-nextjs
cp env.local.example .env.local
agora project use <your-project>     # or pass --project <name-or-id> below
agora project env write .env.local   # or: agora quickstart env write .
pnpm install
```

Copy the example first: `agora project env write` updates the two Agora keys in place and keeps the Soniox lines. On a clone without an existing `.env.local` it writes only the Agora keys. Then fill in the Soniox value (`NEXT_SONIOX_API_KEY`) in `.env.local`.

Run `pnpm run dev`. If the agent does not join or transcripts are missing, run `agora project doctor --deep`.

## Environment variables

Defined in [`env.local.example`](./env.local.example).

| Variable | Required | Scope | Description |
| --- | :---: | --- | --- |
| `NEXT_PUBLIC_AGORA_APP_ID` | yes | client + server | Agora App ID. |
| `NEXT_AGORA_APP_CERTIFICATE` | yes | server only | Agora App Certificate. |
| `NEXT_SONIOX_API_KEY` | yes | server only | Soniox API key. |
| `NEXT_SONIOX_VOICE` | no | server only | Omnio voice. Default `Emma`. |
| `NEXT_SONIOX_MODEL` | no | server only | Omnio model. Unset uses the SDK default, `omnio-v1`. |

## How it works

- The browser requests an RTC + RTM token from `/api/generate-agora-token`, logs in to RTM and joins the channel.
- `POST /api/invite-agent` starts an ephemeral session (`POST /v1/projects/{appid}/sessions/ephemeral`) with `SonioxOmnio` and returns the session ID as `agent_id`. The system prompt and greeting live on the `Agent` (`instructions`, `greeting`).
- Audio flows over RTC. Transcripts, agent state, metrics and errors arrive over RTM.
- `POST /api/stop-conversation` stops the session by ID with `client.sessions.stop` (`POST /v1/projects/{appid}/sessions/{id}:stop`). No feature header is needed to stop.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./system-architecture-dark.svg">
  <img src="./system-architecture.svg" alt="System architecture">
</picture>

## Customize

- Prompt and greeting: `EMMA_PROMPT` and `GREETING` in [`app/api/invite-agent/route.ts`](./app/api/invite-agent/route.ts).
- Voice and model: `NEXT_SONIOX_VOICE` and `NEXT_SONIOX_MODEL`.
- Language: Omnio answers in the caller's language. To keep the whole call in one language, pass `singleLanguage: true` and/or `initialLanguage: 'en'` to `SonioxOmnio` in the invite route.
- Other Soniox session fields, for example `timezone`, `recognition_context`, `max_duration_ms` or `voice_isolation_enabled`, can be passed through `params: { ... }` on `SonioxOmnio`; see the [Soniox Omnio configuration docs](https://docs.soniox.com/omnio/configuration).
The SDK detects Soniox Omnio as an Early Access provider and adds the `agora-feature: avatar-actions` header to the start request. You set no host or header.

## Muting and turn detection

Muting sends about 1.5 s of silence before it releases the microphone. Omnio decides that you are done speaking when it hears silence, and stopping the track instantly leaves the turn open, so the agent never answers if you mute mid-sentence. The delay is `MUTE_RELEASE_DELAY_MS` in [`components/ConversationComponent.tsx`](./components/ConversationComponent.tsx). The SDK sends no turn detection config.

## Verify

```bash
pnpm run lint
pnpm run typecheck
pnpm run verify:api
pnpm run build
```

`pnpm run verify` runs `pnpm run doctor` and then these. `doctor` needs the required values in `.env.local`. `verify:api` mocks `fetch` and makes no network calls to Agora or Soniox. It checks the exact v3 start request (ephemeral URL, `agora-feature` header, pipeline, no turn detection, lifecycle, no v2 fields), RTC limits, token services and stop by session ID.

## Troubleshooting

- Agent does not join, or transcripts are missing: run `agora project doctor --deep`.
- RTM login fails: keep `generateClientToken` from `agora-agents` in the token route. It signs RTC and RTM; an RTC-only token cannot log in to RTM.
- Start returns 400 or 403 from Agora: check that your Agora project is entitled to the Soniox Omnio Early Access feature (`avatar-actions`). A 400 can also be an invalid request rejected by the SDK, or a channel name over 64 bytes or a `requester_id` over 2147483647.
- Agent joins but never speaks: check `NEXT_SONIOX_API_KEY` and that `NEXT_SONIOX_VOICE` and `NEXT_SONIOX_MODEL` are valid (or unset).
- Transcript speakers inverted: check the `uid === "0"` remap in [`components/ConversationComponent.tsx`](./components/ConversationComponent.tsx).

## Deploy

Set `NEXT_PUBLIC_AGORA_APP_ID`, `NEXT_AGORA_APP_CERTIFICATE` and `NEXT_SONIOX_API_KEY` (and optionally `NEXT_SONIOX_VOICE`, `NEXT_SONIOX_MODEL`) in your host, for example Vercel, or build the included `Dockerfile`.

## More docs

- [AGENTS.md](./AGENTS.md)
- [docs/ai/RECIPE.md](./docs/ai/RECIPE.md)
- [docs/ai/L0_repo_card.md](./docs/ai/L0_repo_card.md)
- [CONTRIBUTING.md](./CONTRIBUTING.md)

Licensed under [MIT](./LICENSE).
