# Test results

Status: automated live smoke test and manual browser test passed on 2026-12-15 against the released SDK.

- Recipe: `agora-soniox-omnio-nextjs`
- SDK: `agora-agents` 2.18.0 from the registry (npm, `^2.18.0`; lockfile resolves `agora-agents@2.18.0` from npm)
- Agora CLI: 0.2.10 installed; the CLI setup flow was not run in this pass

## Automated checks

Run on 2026-12-15 after `rm -rf node_modules && pnpm install`:

| Command | Result |
| --- | --- |
| `pnpm run lint` | pass |
| `pnpm run typecheck` | pass |
| `pnpm run verify:api` | pass |
| `pnpm run build` | pass |
| `pnpm run verify` | pass |

## Agora CLI setup

Not run in this pass.

## Manual browser test

Manual browser test by the maintainer on 2026-12-15 with a real microphone: **pass**.

## Known limitation: latency metrics

Agora's Soniox integration does not publish latency metrics (RTM `message.metrics`) yet, so the latency panel stays empty. This is expected and not a demo bug.

## Live session

Automated end-to-end smoke test on 2026-12-15: **pass**.

- SDK tested: `agora-agents` 2.18.0 from npm.
- Setup: the server was started locally and driven through its HTTP API. A headless RTC test client played a recorded question in place of a microphone. `NEXT_SONIOX_MODEL` was unset, so the SDK default model applied.
- The agent started through the `/api/invite-agent` endpoint (HTTP 200) and reached `RUNNING` on the preview endpoint.
- Audio: 38 audible greeting frames and 175 audible reply frames.
- History contained the greeting "Hi, I'm Emma. How can I help?", the caller's question, and an assistant reply.
- Routing: the `/join` request went to the preview host with `agora-feature: avatar-actions`, `vendor: soniox`, the Soniox Omnio URL, model `omnio-v1` (SDK default), and voice `Emma`. It had no `turn_detection`, no `input_audio_transcription`, and no `mllm.enable` (15/15 body checks). Stop went to the preview host with `agora-feature: avatar-actions`.
- Stop through the `/api/stop-conversation` endpoint returned HTTP 200, and the agent reached `STOPPED`.
- Not covered by the automated run: the browser UI, a real microphone, RTM transcripts in the browser, and mute during an utterance (the manual browser test covered the UI and microphone path).

## 2026-12-22: move to SDK v3

The entries above were recorded against `agora-agents` 2.18.0; that version is kept on the `v2` branch. This branch uses `agora-agents` `^3.0.0` (lockfile 3.0.0): each start is an ephemeral session with the `agora-feature: avatar-actions` header, stop is `client.sessions.stop` by session ID, and the token route uses `generateClientToken`. `pnpm run verify:api` now asserts the v3 start and stop requests.
