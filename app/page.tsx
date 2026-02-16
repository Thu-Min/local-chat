'use client';

import { ChangeEvent, KeyboardEvent, useEffect, useMemo, useRef, useState } from 'react';
import { MarkdownMessage } from '@/components/markdown-message';

const STORAGE_KEY = 'local-personal-chat-v1';
const MODEL_NAME = 'llama3.2';
const DEFAULT_SYSTEM_PROMPT =
  'You are a concise, practical assistant. Prioritize local-first solutions and clear steps.';

type ChatRole = 'user' | 'assistant';

type ChatMessage = {
  id: string;
  role: ChatRole;
  content: string;
};

type StoredChatState = {
  systemPrompt: string;
  messages: ChatMessage[];
  temperature: number;
  topP: number;
  maxTokens: number;
};

function makeId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function toStoredState(raw: unknown): StoredChatState | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }

  const data = raw as Partial<StoredChatState>;

  const messages = Array.isArray(data.messages)
    ? data.messages
        .filter(
          (item): item is ChatMessage =>
            !!item &&
            typeof item === 'object' &&
            (item.role === 'user' || item.role === 'assistant') &&
            typeof item.content === 'string'
        )
        .map((item) => ({
          id: typeof item.id === 'string' && item.id ? item.id : makeId(),
          role: item.role,
          content: item.content
        }))
    : [];

  return {
    systemPrompt:
      typeof data.systemPrompt === 'string' && data.systemPrompt.trim()
        ? data.systemPrompt
        : DEFAULT_SYSTEM_PROMPT,
    messages,
    temperature: clamp(typeof data.temperature === 'number' ? data.temperature : 0.7, 0, 2),
    topP: clamp(typeof data.topP === 'number' ? data.topP : 0.9, 0, 1),
    maxTokens: clamp(typeof data.maxTokens === 'number' ? data.maxTokens : 512, 1, 4096)
  };
}

async function parseError(response: Response) {
  const fallback = `Request failed (${response.status}).`;
  const contentType = response.headers.get('content-type') ?? '';

  if (!contentType.includes('application/json')) {
    const text = await response.text();
    return text || fallback;
  }

  try {
    const data = (await response.json()) as {
      error?: string;
      details?: string;
      troubleshooting?: string[];
    };

    const parts: string[] = [];
    if (data.error) {
      parts.push(data.error);
    }
    if (data.details) {
      parts.push(data.details);
    }
    if (Array.isArray(data.troubleshooting) && data.troubleshooting.length > 0) {
      parts.push(`Troubleshooting: ${data.troubleshooting.join(' ')}`);
    }

    return parts.join(' ') || fallback;
  } catch {
    return fallback;
  }
}

export default function HomePage() {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [systemPrompt, setSystemPrompt] = useState(DEFAULT_SYSTEM_PROMPT);
  const [temperature, setTemperature] = useState(0.7);
  const [topP, setTopP] = useState(0.9);
  const [maxTokens, setMaxTokens] = useState(512);
  const [input, setInput] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [hydrated, setHydrated] = useState(false);

  const historyRef = useRef<HTMLDivElement | null>(null);
  const importRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      if (stored) {
        const parsed = JSON.parse(stored);
        const state = toStoredState(parsed);
        if (state) {
          setMessages(state.messages);
          setSystemPrompt(state.systemPrompt);
          setTemperature(state.temperature);
          setTopP(state.topP);
          setMaxTokens(state.maxTokens);
        }
      }
    } catch {
      // Ignore invalid local data and continue with defaults.
    } finally {
      setHydrated(true);
    }
  }, []);

  useEffect(() => {
    if (!hydrated) {
      return;
    }

    const state: StoredChatState = {
      systemPrompt,
      messages,
      temperature,
      topP,
      maxTokens
    };

    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  }, [hydrated, systemPrompt, messages, temperature, topP, maxTokens]);

  useEffect(() => {
    if (!historyRef.current) {
      return;
    }

    historyRef.current.scrollTop = historyRef.current.scrollHeight;
  }, [messages, isLoading]);

  const canSend = useMemo(() => input.trim().length > 0 && !isLoading, [input, isLoading]);

  const handleNewChat = () => {
    setMessages([]);
    setError(null);
  };

  const handleExport = () => {
    const state: StoredChatState = {
      systemPrompt,
      messages,
      temperature,
      topP,
      maxTokens
    };

    const blob = new Blob([JSON.stringify(state, null, 2)], {
      type: 'application/json;charset=utf-8'
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    a.href = url;
    a.download = `chat-export-${stamp}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImport = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';

    if (!file) {
      return;
    }

    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const state = toStoredState(parsed);

      if (!state) {
        throw new Error('Invalid chat JSON format.');
      }

      setSystemPrompt(state.systemPrompt);
      setMessages(state.messages);
      setTemperature(state.temperature);
      setTopP(state.topP);
      setMaxTokens(state.maxTokens);
      setError(null);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to import chat JSON.';
      setError(msg);
    }
  };

  const streamAssistant = async (userText: string) => {
    const userMessage: ChatMessage = { id: makeId(), role: 'user', content: userText };
    const assistantMessage: ChatMessage = { id: makeId(), role: 'assistant', content: '' };

    const nextMessages = [...messages, userMessage];

    setMessages((prev) => [...prev, userMessage, assistantMessage]);
    setInput('');
    setError(null);
    setIsLoading(true);

    let assistantText = '';

    try {
      const response = await fetch('/api/chat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          messages: nextMessages.map(({ role, content }) => ({ role, content })),
          system: systemPrompt,
          temperature,
          top_p: topP,
          max_tokens: maxTokens
        })
      });

      if (!response.ok) {
        throw new Error(await parseError(response));
      }

      if (!response.body) {
        throw new Error('No streaming body returned from /api/chat.');
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      const applyToken = (token: string) => {
        assistantText += token;
        setMessages((prev) =>
          prev.map((message) =>
            message.id === assistantMessage.id ? { ...message, content: assistantText } : message
          )
        );
      };

      while (true) {
        const { done, value } = await reader.read();

        if (done) {
          break;
        }

        buffer += decoder.decode(value, { stream: true });
        const events = buffer.split('\n\n');
        buffer = events.pop() ?? '';

        for (const event of events) {
          const dataLine = event
            .split('\n')
            .map((line) => line.trim())
            .find((line) => line.startsWith('data: '));

          if (!dataLine) {
            continue;
          }

          const raw = dataLine.slice(6);
          if (!raw) {
            continue;
          }

          const payload = JSON.parse(raw) as {
            token?: string;
            done?: boolean;
            error?: string;
            troubleshooting?: string[];
          };

          if (payload.error) {
            const tips = Array.isArray(payload.troubleshooting)
              ? ` Troubleshooting: ${payload.troubleshooting.join(' ')}`
              : '';
            throw new Error(`${payload.error}${tips}`.trim());
          }

          if (payload.token) {
            applyToken(payload.token);
          }

          if (payload.done) {
            // End marker from server stream.
          }
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Chat request failed.';
      setError(msg);
      setMessages((prev) => {
        if (assistantText.trim()) {
          return prev;
        }
        return prev.filter((message) => message.id !== assistantMessage.id);
      });
    } finally {
      setIsLoading(false);
    }
  };

  const onSend = async () => {
    const text = input.trim();
    if (!text || isLoading) {
      return;
    }

    await streamAssistant(text);
  };

  const onInputKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      void onSend();
    }
  };

  return (
    <main className="h-screen p-3 md:p-5">
      <div className="mx-auto grid h-full max-w-7xl grid-cols-1 overflow-hidden rounded-xl border border-slate-300 bg-white/90 shadow-xl lg:grid-cols-[minmax(0,1fr)_350px]">
        <section className="flex min-h-0 flex-col border-b border-slate-200 lg:border-b-0 lg:border-r">
          <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-4 py-3">
            <div>
              <h1 className="text-lg font-semibold">Personal Chat</h1>
              <p className="text-sm text-slate-600">Runs locally, calls Ollama on your machine.</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleNewChat}
                className="rounded border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-100"
              >
                New chat
              </button>
              <button
                type="button"
                onClick={handleExport}
                className="rounded border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-100"
              >
                Export chat
              </button>
              <button
                type="button"
                onClick={() => importRef.current?.click()}
                className="rounded border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-100"
              >
                Import chat
              </button>
              <input
                ref={importRef}
                type="file"
                accept="application/json"
                className="hidden"
                onChange={handleImport}
              />
            </div>
          </header>

          <div ref={historyRef} className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
            {!hydrated ? (
              <div className="text-sm text-slate-500">Loading local chat state...</div>
            ) : messages.length === 0 ? (
              <div className="text-sm text-slate-500">
                No messages yet. Ask something to start chatting with {MODEL_NAME}.
              </div>
            ) : (
              messages.map((message) => (
                <article
                  key={message.id}
                  className={
                    message.role === 'user'
                      ? 'ml-auto max-w-[85%] rounded-2xl bg-slate-800 px-4 py-3 text-slate-50'
                      : 'mr-auto max-w-[85%] rounded-2xl border border-slate-200 bg-white px-4 py-3 text-slate-800'
                  }
                >
                  <div className="mb-2 text-xs font-medium uppercase tracking-wide opacity-70">
                    {message.role}
                  </div>
                  <div className="prose prose-slate prose-sm max-w-none">
                    <MarkdownMessage content={message.content || '...'} />
                  </div>
                </article>
              ))
            )}
          </div>

          <footer className="border-t border-slate-200 bg-slate-50 p-4">
            {error ? (
              <div className="mb-3 rounded border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-700">
                {error}
              </div>
            ) : null}
            <div className="flex items-end gap-3">
              <textarea
                value={input}
                onChange={(event) => setInput(event.target.value)}
                onKeyDown={onInputKeyDown}
                placeholder="Type your message..."
                rows={3}
                className="min-h-[76px] flex-1 resize-y rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none ring-slate-300 focus:ring"
              />
              <button
                type="button"
                onClick={() => void onSend()}
                disabled={!canSend}
                className="h-10 rounded-lg bg-slate-800 px-4 text-sm font-medium text-white hover:bg-slate-700 disabled:cursor-not-allowed disabled:bg-slate-400"
              >
                {isLoading ? 'Streaming...' : 'Send'}
              </button>
            </div>
          </footer>
        </section>

        <aside className="min-h-0 overflow-y-auto bg-slate-950 p-4 text-slate-100">
          <h2 className="mb-4 text-base font-semibold">Settings</h2>

          <label className="mb-2 block text-sm font-medium text-slate-200" htmlFor="modelName">
            Model
          </label>
          <input
            id="modelName"
            value={MODEL_NAME}
            readOnly
            className="mb-4 w-full rounded border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-300"
          />

          <label className="mb-2 block text-sm font-medium text-slate-200" htmlFor="systemPrompt">
            System prompt
          </label>
          <textarea
            id="systemPrompt"
            value={systemPrompt}
            onChange={(event) => setSystemPrompt(event.target.value)}
            rows={6}
            className="mb-4 w-full rounded border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-100 outline-none ring-slate-700 focus:ring"
          />

          <div className="mb-4">
            <div className="mb-2 flex items-center justify-between text-sm">
              <label htmlFor="temperature">Temperature</label>
              <span>{temperature.toFixed(2)}</span>
            </div>
            <input
              id="temperature"
              type="range"
              min={0}
              max={2}
              step={0.05}
              value={temperature}
              onChange={(event) => setTemperature(Number(event.target.value))}
              className="w-full"
            />
          </div>

          <div className="mb-4">
            <div className="mb-2 flex items-center justify-between text-sm">
              <label htmlFor="topP">Top P</label>
              <span>{topP.toFixed(2)}</span>
            </div>
            <input
              id="topP"
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={topP}
              onChange={(event) => setTopP(Number(event.target.value))}
              className="w-full"
            />
          </div>

          <div className="mb-4">
            <label className="mb-2 block text-sm" htmlFor="maxTokens">
              Max tokens
            </label>
            <input
              id="maxTokens"
              type="number"
              min={1}
              max={4096}
              value={maxTokens}
              onChange={(event) => setMaxTokens(clamp(Number(event.target.value || '1'), 1, 4096))}
              className="w-full rounded border border-slate-700 bg-slate-900 px-3 py-2 text-sm"
            />
          </div>

          <p className="rounded border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-slate-300">
            Local-only mode: your browser talks to <code>/api/chat</code>, and the server route proxies to Ollama at
            <code> http://127.0.0.1:11434</code>.
          </p>
        </aside>
      </div>
    </main>
  );
}
