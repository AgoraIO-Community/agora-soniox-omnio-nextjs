import { Agent } from 'agora-agents';
import { RtcTokenBuilder } from 'agora-token';
import { NextRequest } from 'next/server';

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) {
    throw new Error(message);
  }
}

function getJson(response: Response) {
  return response.json() as Promise<Record<string, unknown>>;
}

process.env.NEXT_PUBLIC_AGORA_APP_ID = '0123456789abcdef0123456789abcdef';
process.env.NEXT_AGORA_APP_CERTIFICATE = 'fedcba9876543210fedcba9876543210';
process.env.NEXT_SONIOX_API_KEY = 'test-soniox-key';
// Unset model: the SDK default (omnio-v1) must apply.
delete process.env.NEXT_SONIOX_MODEL;

async function verifyGenerateAgoraTokenRoute() {
  const { GET: generateAgoraToken } =
    await import('../app/api/generate-agora-token/route');
  const originalBuildTokenWithRtm = RtcTokenBuilder.buildTokenWithRtm;
  let tokenBuilderArgs: unknown[] | null = null;

  RtcTokenBuilder.buildTokenWithRtm = ((...args: unknown[]) => {
    tokenBuilderArgs = args;
    return 'mock-rtc-rtm-token';
  }) as typeof RtcTokenBuilder.buildTokenWithRtm;

  try {
    const request = new NextRequest(
      'http://localhost:3000/api/generate-agora-token?uid=4321&channel=test-channel',
    );
    const response = await generateAgoraToken(request);
    const body = await getJson(response);

    assert(
      response.status === 200,
      'GET /api/generate-agora-token should return 200',
    );
    assert(
      body.token === 'mock-rtc-rtm-token',
      'GET /api/generate-agora-token should return the built token',
    );
    assert(
      body.uid === '4321',
      'GET /api/generate-agora-token should preserve the requested uid',
    );
    assert(
      body.channel === 'test-channel',
      'GET /api/generate-agora-token should preserve the requested channel',
    );

    assert(
      Array.isArray(tokenBuilderArgs),
      'GET /api/generate-agora-token should call buildTokenWithRtm',
    );
    assert(
      tokenBuilderArgs?.[2] === 'test-channel',
      'buildTokenWithRtm should use the requested channel',
    );
    assert(
      tokenBuilderArgs?.[3] === '4321',
      'buildTokenWithRtm should receive the requested uid as account string',
    );
  } finally {
    RtcTokenBuilder.buildTokenWithRtm = originalBuildTokenWithRtm;
  }
}

async function verifyGenerateAgoraTokenReplacesZeroUid() {
  const { GET: generateAgoraToken } =
    await import('../app/api/generate-agora-token/route');
  const originalBuildTokenWithRtm = RtcTokenBuilder.buildTokenWithRtm;
  let tokenBuilderArgs: unknown[] | null = null;

  RtcTokenBuilder.buildTokenWithRtm = ((...args: unknown[]) => {
    tokenBuilderArgs = args;
    return 'mock-rtc-rtm-token';
  }) as typeof RtcTokenBuilder.buildTokenWithRtm;

  try {
    const request = new NextRequest(
      'http://localhost:3000/api/generate-agora-token?uid=0&channel=test-channel',
    );
    const response = await generateAgoraToken(request);
    const body = await getJson(response);

    assert(
      response.status === 200,
      'GET /api/generate-agora-token?uid=0 should return 200',
    );
    assert(
      typeof body.uid === 'string' && body.uid !== '0',
      'GET /api/generate-agora-token?uid=0 should generate an RTM-safe uid',
    );
    assert(
      Array.isArray(tokenBuilderArgs) && tokenBuilderArgs[3] === body.uid,
      'buildTokenWithRtm should mint the token for the generated uid',
    );
  } finally {
    RtcTokenBuilder.buildTokenWithRtm = originalBuildTokenWithRtm;
  }
}

async function verifyInviteAgentValidation() {
  const { POST: inviteAgent } = await import('../app/api/invite-agent/route');
  const request = new NextRequest('http://localhost:3000/api/invite-agent', {
    body: JSON.stringify({ channel_name: 'missing-requester' }),
    method: 'POST',
  });
  const response = await inviteAgent(request);
  const body = await getJson(response);

  assert(
    response.status === 400,
    'POST /api/invite-agent should reject missing fields',
  );
  assert(
    body.error === 'channel_name and requester_id are required',
    'POST /api/invite-agent should explain validation failure',
  );
}

async function verifyInviteAgentSuccess() {
  const { POST: inviteAgent } = await import('../app/api/invite-agent/route');
  const originalCreateSession = Agent.prototype.createSession;
  let capturedSessionConfig: {
    channel?: string;
    agentUid?: string;
    remoteUids?: string[];
  } | null = null;

  Agent.prototype.createSession = ((sessionConfig: unknown) => {
    capturedSessionConfig = sessionConfig as {
      channel?: string;
      agentUid?: string;
      remoteUids?: string[];
    };
    return {
      start: async () => 'mock-agent-id',
    };
  }) as unknown as typeof Agent.prototype.createSession;

  try {
    const request = new NextRequest('http://localhost:3000/api/invite-agent', {
      body: JSON.stringify({
        requester_id: 'user-4321',
        channel_name: 'test-channel',
      }),
      method: 'POST',
    });
    const response = await inviteAgent(request);
    const body = await getJson(response);

    assert(
      response.status === 200,
      'POST /api/invite-agent should return 200 on success',
    );
    assert(
      body.agent_id === 'mock-agent-id',
      'POST /api/invite-agent should return the started agent id',
    );
    assert(
      body.state === 'RUNNING',
      'POST /api/invite-agent should return RUNNING state',
    );
    assert(
      capturedSessionConfig !== null,
      'POST /api/invite-agent should call createSession',
    );
    const sessionConfig = capturedSessionConfig as {
      channel?: string;
      agentUid?: string;
      remoteUids?: string[];
    };

    assert(
      sessionConfig.channel === 'test-channel',
      'POST /api/invite-agent should pass the requested channel to createSession',
    );
    assert(
      sessionConfig.agentUid === '123456',
      'POST /api/invite-agent should use the shared default agent UID',
    );
    assert(
      JSON.stringify(sessionConfig.remoteUids) ===
        JSON.stringify(['user-4321']),
      'POST /api/invite-agent should scope the session to the requesting user',
    );
  } finally {
    Agent.prototype.createSession = originalCreateSession;
  }
}

async function verifyInviteAgentJoinBody() {
  const { POST: inviteAgent } = await import('../app/api/invite-agent/route');
  const originalFetch = globalThis.fetch;
  let joinUrl: string | null = null;
  let joinHeaders: Headers | null = null;
  let joinBody: Record<string, unknown> | null = null;

  globalThis.fetch = (async (input: unknown, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url.endsWith('/join')) {
      joinUrl = url;
      joinHeaders = new Headers(
        input instanceof Request ? input.headers : init?.headers,
      );
      const raw =
        input instanceof Request ? await input.clone().text() : init?.body;
      joinBody = JSON.parse(String(raw));
    }
    return new Response(
      JSON.stringify({ agent_id: 'join-agent-id', status: 'RUNNING' }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  }) as typeof fetch;

  try {
    const request = new NextRequest('http://localhost:3000/api/invite-agent', {
      body: JSON.stringify({
        requester_id: 'user-4321',
        channel_name: 'test-channel',
      }),
      method: 'POST',
    });
    const response = await inviteAgent(request);
    assert(
      response.status === 200,
      `POST /api/invite-agent should return 200 (got ${response.status})`,
    );
    assert(joinUrl !== null, 'invite-agent should POST to /join');
    assert(
      (joinUrl as unknown as string).includes('-preview.ai.agora.io'),
      `invite-agent should join via the preview endpoint (got ${joinUrl})`,
    );
    assert(
      (joinHeaders as Headers | null)?.get('agora-feature') === 'avatar-actions',
      'invite-agent join should send agora-feature: avatar-actions',
    );

    const props = (joinBody as unknown as { properties?: Record<string, JsonObject> })
      ?.properties;
    assert(props, 'join body should have properties');
    for (const key of ['asr', 'llm', 'tts']) {
      assert(!(key in props), `join properties should not contain ${key}`);
    }
    assert(
      props.advanced_features?.enable_rtm === true,
      'join properties should enable RTM',
    );

    const mllm = props.mllm;
    assert(mllm, 'join properties should contain mllm');
    // GREETING and EMMA_PROMPT are not exported; assert they are non-empty.
    assert(
      typeof mllm.greeting_message === 'string' && mllm.greeting_message,
      'mllm.greeting_message should be a non-empty string',
    );
    const system = mllm.messages?.[0];
    assert(
      Array.isArray(mllm.messages) &&
        mllm.messages.length === 1 &&
        system?.role === 'system' &&
        typeof system.content === 'string' &&
        system.content,
      'mllm.messages should be one non-empty system message',
    );
    const expected = {
      vendor: 'soniox',
      url: 'wss://interactions-rt.soniox.com/v1/interactions-websocket',
      api_key: 'test-soniox-key',
      greeting_message: mllm.greeting_message,
      messages: [{ role: 'system', content: system.content }],
      params: {
        model: 'omnio-v1',
        voice: 'Emma',
      },
    };
    assert(
      JSON.stringify(sortKeys(mllm)) === JSON.stringify(sortKeys(expected)),
      `mllm body mismatch: ${JSON.stringify(mllm)}`,
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
}

type JsonObject = {
  [key: string]: any; // eslint-disable-line @typescript-eslint/no-explicit-any
};

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, v]) => [k, sortKeys(v)]),
    );
  }
  return value;
}

async function verifyStopConversationValidation() {
  const { POST: stopConversation } =
    await import('../app/api/stop-conversation/route');
  const request = new NextRequest(
    'http://localhost:3000/api/stop-conversation',
    {
      body: JSON.stringify({}),
      method: 'POST',
    },
  );
  const response = await stopConversation(request);
  const body = await getJson(response);

  assert(
    response.status === 400,
    'POST /api/stop-conversation should reject missing agent_id',
  );
  assert(
    body.error === 'agent_id is required',
    'POST /api/stop-conversation should explain validation failure',
  );
}

async function verifyStopConversationSuccess() {
  const { POST: stopConversation } =
    await import('../app/api/stop-conversation/route');
  const originalFetch = globalThis.fetch;
  let capturedUrl: string | null = null;
  let capturedHeaders: Headers | null = null;

  globalThis.fetch = (async (input: unknown, init?: RequestInit) => {
    capturedUrl = input instanceof Request ? input.url : String(input);
    capturedHeaders = new Headers(
      input instanceof Request ? input.headers : init?.headers,
    );
    return new Response('{}', {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  }) as typeof fetch;

  try {
    const request = new NextRequest(
      'http://localhost:3000/api/stop-conversation',
      {
        body: JSON.stringify({ agent_id: 'mock-agent-id' }),
        method: 'POST',
      },
    );
    const response = await stopConversation(request);
    const body = await getJson(response);

    assert(
      response.status === 200,
      'POST /api/stop-conversation should return 200 on success',
    );
    assert(
      body.success === true,
      'POST /api/stop-conversation should return success',
    );
    assert(
      typeof capturedUrl === 'string' &&
        (capturedUrl as string).includes('-preview.ai.agora.io') &&
        (capturedUrl as string).includes('mock-agent-id') &&
        (capturedUrl as string).includes('/leave'),
      `POST /api/stop-conversation should call the preview endpoint for the agent (got ${capturedUrl})`,
    );
    const headers = capturedHeaders as Headers | null;
    assert(
      headers?.get('agora-feature') === 'avatar-actions',
      'POST /api/stop-conversation should send agora-feature: avatar-actions',
    );
    assert(
      headers?.get('authorization')?.startsWith('agora token=') === true,
      'POST /api/stop-conversation should send a ConvoAI REST token',
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
}

async function main() {
  await verifyGenerateAgoraTokenRoute();
  await verifyGenerateAgoraTokenReplacesZeroUid();
  await verifyInviteAgentValidation();
  await verifyInviteAgentSuccess();
  await verifyInviteAgentJoinBody();
  await   await verifyStopConversationValidation();
  await verifyStopConversationSuccess();

  console.log('API contract checks passed');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
