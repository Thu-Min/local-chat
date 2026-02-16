import { NextResponse } from 'next/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const OLLAMA_URL = 'http://127.0.0.1:11434/api/chat';
const MODEL_NAME = 'llama3.2';

type Role = 'user' | 'assistant';

type IncomingMessage = {
  role: Role;
  content: string;
};

type ChatRequestBody = {
  messages?: IncomingMessage[];
  system?: string;
  temperature?: number;
  top_p?: number;
  max_tokens?: number;
};

function troubleshooting() {
  return [
    'Start Ollama (example: `ollama serve`).',
    'Verify Ollama is reachable on port 11434.',
    'Confirm model exists (example: `ollama list` and pull `llama3.2` if missing).'
  ];
}

export async function POST(request: Request) {
  let body: ChatRequestBody;

  try {
    body = (await request.json()) as ChatRequestBody;
  } catch {
    return NextResponse.json(
      {
        error: 'Invalid JSON body.',
        troubleshooting: troubleshooting()
      },
      { status: 400 }
    );
  }

  const messages = Array.isArray(body.messages)
    ? body.messages.filter(
        (item): item is IncomingMessage =>
          (item.role === 'user' || item.role === 'assistant') && typeof item.content === 'string'
      )
    : [];

  const system = typeof body.system === 'string' ? body.system.trim() : '';
  const temperature = typeof body.temperature === 'number' ? body.temperature : 0.7;
  const topP = typeof body.top_p === 'number' ? body.top_p : 0.9;
  const maxTokens = typeof body.max_tokens === 'number' ? body.max_tokens : 512;

  const ollamaMessages = [
    ...(system ? [{ role: 'system' as const, content: system }] : []),
    ...messages
  ];

  let ollamaResponse: Response;

  try {
    ollamaResponse = await fetch(OLLAMA_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        model: MODEL_NAME,
        messages: ollamaMessages,
        options: {
          temperature,
          top_p: topP,
          num_predict: maxTokens
        },
        stream: true
      }),
      signal: request.signal
    });
  } catch {
    return NextResponse.json(
      {
        error: 'Could not connect to Ollama at http://127.0.0.1:11434.',
        troubleshooting: troubleshooting()
      },
      { status: 503 }
    );
  }

  if (!ollamaResponse.ok) {
    const details = await ollamaResponse.text();

    return NextResponse.json(
      {
        error: `Ollama request failed (${ollamaResponse.status}).`,
        details: details.slice(0, 1000),
        troubleshooting: troubleshooting()
      },
      { status: ollamaResponse.status }
    );
  }

  if (!ollamaResponse.body) {
    return NextResponse.json(
      {
        error: 'Ollama returned an empty response body.',
        troubleshooting: troubleshooting()
      },
      { status: 502 }
    );
  }

  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  const reader = ollamaResponse.body.getReader();

  const stream = new ReadableStream({
    async start(controller) {
      let buffer = '';

      const sendEvent = (payload: Record<string, unknown>) => {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`));
      };

      const processLine = (line: string) => {
        const trimmed = line.trim();
        if (!trimmed) {
          return;
        }

        try {
          const parsed = JSON.parse(trimmed) as {
            message?: { content?: string };
            done?: boolean;
            error?: string;
          };

          if (parsed.error) {
            sendEvent({ error: parsed.error });
          }

          const token = parsed.message?.content;
          if (token) {
            sendEvent({ token });
          }

          if (parsed.done) {
            sendEvent({ done: true });
          }
        } catch {
          sendEvent({ error: 'Failed to parse streamed Ollama chunk.' });
        }
      };

      try {
        while (true) {
          const { done, value } = await reader.read();

          if (done) {
            if (buffer.trim()) {
              processLine(buffer);
            }
            break;
          }

          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop() ?? '';

          for (const line of lines) {
            processLine(line);
          }
        }

        sendEvent({ done: true });
      } catch {
        sendEvent({
          error: 'Streaming interrupted. Check that Ollama is still running.',
          troubleshooting: troubleshooting()
        });
      } finally {
        controller.close();
      }
    }
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no'
    }
  });
}
