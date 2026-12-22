> **When to Read This:** Load this document when you are changing how tokens are built, renewed, or distributed between RTC and RTM clients.

# Token Model

## The One Token Rule

This recipe issues **one** token string per request that carries both RTC and RTM privileges. The builder used is `generateClientToken` from `agora-agents`. It signs RTC and RTM only; the token carries no Conversational AI REST privilege. An RTC-only token does not authorize RTM login and will silently break RTM.

## Token Build

`app/api/generate-agora-token/route.ts` (shape):

```ts
const EXPIRATION_TIME_IN_SECONDS = 3600;
const uid = parsedUidFromQuery > 0 ? parsedUidFromQuery : generateUid();
const channelName = parsedChannelFromQuery || generateChannelName();
// channel over 64 bytes or uid over 2147483647 -> 400

// RTC + RTM only: the browser joins the channel and reads agent events over RTM,
// but this token cannot call the Conversational AI REST API.
const token = generateClientToken({
  appId: APP_ID,
  appCertificate: APP_CERTIFICATE,
  channelName,
  uid,
  tokenExpire: EXPIRATION_TIME_IN_SECONDS,
});

return NextResponse.json({ token, uid: uid.toString(), channel: channelName });
```

Notes:

- `uid` is stringified in the response but the browser parses it numerically before calling `useJoin`.
- `uid=0`, negative UIDs, and missing UIDs all generate a non-zero UID. Agora RTC accepts `0` as auto-assign, but RTM login needs the token subject to match a concrete non-zero user ID.
- `channel` is generated server-side when the caller omits it. The browser uses whatever the route returns.
- `channel` over 64 UTF-8 bytes or `uid` over 2147483647 returns `400` (`isChannelTooLong` / `isUidTooLarge` in `lib/agora.ts`).
- `EXPIRATION_TIME_IN_SECONDS` is 1 hour — keep it aligned with the `maxDuration: 3600` value in `invite-agent/route.ts`.

## Initial Distribution

```
Browser (LandingPage)
  └─▶ GET /api/generate-agora-token
        └─▶ { token, uid, channel }
              ├─▶ useJoin(uid, token, channel)   ← RTC
              └─▶ rtmClient.login({ token })      ← RTM (same token string)
```

## Token Renewal Sequence

RTC fires `token-privilege-will-expire` roughly 30s before expiry. The handler does NOT renew with a single token — it fetches two:

```ts
async function handleTokenWillExpire(joinedUid: UID) {
  if (!joinedUid) return; // skip if RTC never reported a uid
  const [rtcRes, rtmRes] = await Promise.all([
    fetch(`/api/generate-agora-token?uid=${joinedUid}&channel=${agoraData.channel}`),
    fetch(`/api/generate-agora-token?uid=${agoraData.uid}&channel=${agoraData.channel}`),
  ]);
  const rtcJson = await rtcRes.json();
  const rtmJson = await rtmRes.json();
  await client.renewToken(rtcJson.token);
  await rtmClient.renewToken(rtmJson.token);
}
```

Why two fetches?

- The browser may have joined RTC with a server-assigned UID different from the one used at RTM login (RTM logs in with the original `agoraData.uid`).
- Renewing RTC and RTM separately keeps each client's identity stable across renewal.

## Verification Coverage

`scripts/verify-api-contracts.ts` calls the real `generateClientToken`, decodes the AccessToken2 service list and asserts:

- `200` status.
- Response includes `token`, `uid`, `channel`, and `uid=0` returns a generated non-zero UID.
- The token carries only the RTC and RTM services (no ConvoAI service), signed for the returned UID.
- Over-limit channel or uid returns `400`; both limits exactly are accepted.

If you change the builder or expiry, update the harness.

## Failure Modes

| Symptom                                                          | Cause                                                                          |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| RTM login throws `INVALID_TOKEN`                                 | Token built with RTC-only builder.                                              |
| RTC disconnects ~1 hour into a call with no renewal              | `handleTokenWillExpire` not wired or returned early because `joinedUid` was 0. |
| RTM keeps working but RTC drops                                  | Only RTC `renewToken` failed; check `rtcRes` JSON for `error`.                  |
| `500 Agora credentials are not set`                              | `NEXT_AGORA_APP_CERTIFICATE` missing or empty in server env.                    |

## Security Considerations

- The certificate never leaves the server. The route returns the signed token only.
- The route does not authenticate the caller — see `08_security.md`.
- Token expiry is the only revocation mechanism; if you need session-level revocation, surface a "stop-conversation" call to clients and rely on `/api/stop-conversation` to terminate the agent.

## See Also

- [Back to Setup](../01_setup.md)
- [Back to Interfaces](../06_interfaces.md)
- [Back to Security](../08_security.md)
