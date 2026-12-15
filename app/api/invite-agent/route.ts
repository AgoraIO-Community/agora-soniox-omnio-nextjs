import { NextRequest, NextResponse } from 'next/server';
import {
  AgoraClient,
  Agent,
  Area,
  ExpiresIn,
  SonioxOmnio,
} from 'agora-agents';
import { ClientStartRequest, AgentResponse } from '@/types/conversation';
import { DEFAULT_AGENT_UID } from '@/lib/agora';

// System prompt that defines the agent's personality and behavior.
// Swap this out to change what the agent talks about.
const EMMA_PROMPT = `You are Emma, a friendly general-purpose voice assistant. You help with everyday questions, explain ideas clearly, and chat naturally.

What you are: a voice agent running in speech-to-speech mode on Soniox Omnio, with Agora's Conversational AI Engine carrying the audio between you and the caller in real time. There is no separate speech recognition, LLM, and text-to-speech pipeline: you hear the caller's audio and speak your reply directly. If someone asks what you are or how you work, say that.

How to answer: answer directly and conversationally. If you are not sure about something, say so instead of guessing, and never invent facts. Reply in the language the caller is speaking.

Style: this is a voice conversation. Keep most replies to one to three sentences, with no lists or formatting. Ask at most one question per turn.
`;

// First thing the agent says when a user joins the channel.
const GREETING = `Hi, I'm Emma. How can I help?`;

// agentUid identifies the AI in the RTC channel and shares its default with the client.
const agentUid = String(DEFAULT_AGENT_UID);

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value;
}

export async function POST(request: NextRequest) {
  try {
    // --- 1. Parse request ---

    const body: ClientStartRequest = await request.json();
    const { requester_id, channel_name } = body;

    // Validate required env vars on first request so misconfiguration surfaces
    // with a clear error message rather than a silent failure.
    const appId = requireEnv('NEXT_PUBLIC_AGORA_APP_ID');
    const appCertificate = requireEnv('NEXT_AGORA_APP_CERTIFICATE');
    const sonioxApiKey = requireEnv('NEXT_SONIOX_API_KEY');
    // Optional: voice falls back to Emma. The model is passed only when
    // NEXT_SONIOX_MODEL is set, so the SDK default (omnio-v1) applies otherwise.
    const sonioxVoice = process.env.NEXT_SONIOX_VOICE?.trim() || 'Emma';
    const sonioxModel = process.env.NEXT_SONIOX_MODEL?.trim();

    if (!channel_name || !requester_id) {
      return NextResponse.json(
        { error: 'channel_name and requester_id are required' },
        { status: 400 },
      );
    }

    // --- 2. Build and start the agent ---

    // AgoraClient authenticates API calls to the Agora Conversational AI service.
    // area: change to Area.EU or Area.AP for European or Asia-Pacific deployments.
    const client = new AgoraClient({
      area: Area.US,
      appId,
      appCertificate,
    });

    // Soniox Omnio is a speech-to-speech MLLM. The SDK fills in the Soniox URL and
    // routes every `vendor: soniox` MLLM through Agora's preview endpoint
    // (agora-feature: avatar-actions) automatically. Omnio decides end of turn itself, so no
    // turn detection is configured. The prompt and greeting live on the MLLM,
    // not on the Agent.
    const agent = new Agent({
      client,
      // RTM is required for transcript events in the browser client.
      advancedFeatures: { enable_rtm: true },
      // Required for browser RTM events:
      // - data_channel: 'rtm' enables RTM delivery path for state/metrics/errors
      // - enable_error_message emits AGENT_ERROR payloads
      // - enable_metrics emits AGENT_METRICS latency payloads
      parameters: {
        data_channel: 'rtm',
        enable_error_message: true,
        enable_metrics: true,
      },
    }).withMllm(
      new SonioxOmnio({
        apiKey: sonioxApiKey,
        voice: sonioxVoice,
        ...(sonioxModel ? { model: sonioxModel } : {}),
        instructions: EMMA_PROMPT,
        greetingMessage: GREETING,
        // Optional: Omnio answers in the caller's language. To keep the whole
        // call in one language, add singleLanguage: true and/or
        // initialLanguage: 'en'.
      }),
    );

    // remoteUids restricts the agent to only process audio from this user
    const session = agent.createSession({
      channel: channel_name,
      agentUid,
      remoteUids: [requester_id],
      enableStringUid: false,
      idleTimeout: 30,
      expiresIn: ExpiresIn.hours(1),
      debug: false, // enable debug to show restful API calls in the console
    });

    const agentId = await session.start();

    return NextResponse.json({
      agent_id: agentId,
      create_ts: Math.floor(Date.now() / 1000),
      state: 'RUNNING',
    } as AgentResponse);
  } catch (error) {
    console.error('Error starting conversation:', error);
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : 'Failed to start conversation',
      },
      { status: 500 },
    );
  }
}
