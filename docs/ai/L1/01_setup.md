# 01 Setup

> Environment setup, commands, and safe verification flow for this recipe.

## Runtime Requirements

- Node.js `>=22` (`package.json` engines field).
- `pnpm` package manager.
- Agora CLI (`agora`) for project binding and environment bootstrap.
- Agora project with Conversational AI enabled.

Install the Agora CLI from the [Agora CLI repository](https://github.com/AgoraIO-Community/cli), then verify with `agora --help`.

## Install and Bootstrap

1. Install dependencies.
2. Bind an Agora project.
3. Write `.env.local`.
4. Verify setup before running.

```bash
agora init my-soniox-agent --recipe agora-soniox-omnio-nextjs   # clone + writes .env.local with the Agora keys
cd my-soniox-agent
# add NEXT_SONIOX_API_KEY to .env.local
pnpm install
agora project doctor --deep
```

Manual path:

1. `git clone https://github.com/AgoraIO-Community/agora-soniox-omnio-nextjs` and `cd agora-soniox-omnio-nextjs`
2. `cp env.local.example .env.local`
3. `agora project env write .env.local` (run `agora project use <project>` first, or pass `--project <name-or-id>`), or `agora quickstart env write .`
4. Fill in `NEXT_SONIOX_API_KEY`.

Run `cp` first: `agora project env write` on a clone without an env file writes only the two Agora keys.

## Required Environment Variables

- `NEXT_PUBLIC_AGORA_APP_ID`: Agora project App ID.
- `NEXT_AGORA_APP_CERTIFICATE`: Agora App Certificate (server only).
- `NEXT_SONIOX_API_KEY`: Soniox Omnio API key (server only).
- `NEXT_SONIOX_VOICE` (optional): Omnio voice, default `Emma` (server only).
- `NEXT_SONIOX_MODEL` (optional): Omnio model; unset uses the SDK default `omnio-v1` (server only).

Agent behavior defaults live in code. `agora-agents` is installed from npm (`^3.0.0`; add it with `agora-agents@3`, since a bare `npm install agora-agents` still gets 2.x while 3.0.0 is on the `next` dist-tag). Soniox Omnio is an Early Access (EAP) provider: each start is an ephemeral session and the SDK adds the `agora-feature: avatar-actions` header automatically. The SDK v2 version lives on the `v2` branch.

## Primary Commands

```bash
pnpm run dev
pnpm run lint
pnpm run typecheck
pnpm run verify:api
pnpm run build
pnpm run verify
```

## Verification Safety

Safe without live session:

- `pnpm run lint`
- `pnpm run typecheck`
- `pnpm run verify:api`
- `pnpm run build`

Requires env/project binding:

- `pnpm run doctor`
- `pnpm run verify`

## Local Run Notes

- App + API routes run at `http://localhost:3000`.
- Session starts from `QuickstartPreCallCard` (`Try it now`) and bootstraps token + RTM + invite flow.
- If transcript or agent join fails, first run `agora project doctor --deep`.

## CI Expectations

- Build workflow badge exists in root `README.md`.
- Pre-ship expectation: `pnpm run verify` passes.
- Route contract tests are executed by `scripts/verify-api-contracts.ts`.

## Troubleshooting Matrix

| Symptom | Probable Cause | First Check | Fix Path |
| --- | --- | --- | --- |
| Agent never joins | Invite route or env mismatch | `pnpm run doctor` and invite route logs | Verify the shared agent UID and invite payload |
| Transcript missing | RTM token capability missing | Token route implementation | Ensure `generateClientToken` remains unchanged |
| Invite returns 400 or 403 from Agora | Project not entitled to the Soniox Omnio EAP feature (`avatar-actions`), or invalid input | `/api/invite-agent` response and logs | Ask Agora to enable the feature; check channel (64 bytes max) and `requester_id` (2147483647 max) |
| `verify` fails at doctor | Project not bound | `agora project use` output | Re-bind project and rewrite `.env.local` |
| Mic publishes but no agent response | Agent start failed | UI warning (`agentJoinError`) | Inspect `/api/invite-agent` response |

## Local-Only vs Deploy-Specific

Local:

- Uses `.env.local` created by `agora init` or `agora project env write`.
- Uses the default Next.js Turbopack development server via `next dev`.
- Best for flow debugging and transcript behavior checks.

Vercel:

- Requires environment vars configured per environment scope.
- Keep `NEXT_AGORA_APP_CERTIFICATE` private server variable.
- Use `pnpm run build` locally before pushing deployment changes.

## Setup Change Checklist

When setup docs/config change:

1. Update `README.md` environment/commands sections.
2. Update `env.local.example` if variable set changes.
3. Update `docs/ai/L1/01_setup.md` and `L0_repo_card.md` `Last Reviewed`.
4. Run at least `pnpm run typecheck` and `pnpm run verify:api`.

## Related Deep Dives

- [conversation_lifecycle.md](L2/conversation_lifecycle.md) — Full start/join/teardown sequence.
- [transcript_pipeline.md](L2/transcript_pipeline.md) — RTM transcript/event pipeline internals.
