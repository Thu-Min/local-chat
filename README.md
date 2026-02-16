# Local Personal Chat (Next.js + Ollama llama3.2)

A local-only chat app built with Next.js App Router, TypeScript, and Tailwind CSS.

- Frontend never calls Ollama directly.
- Browser calls `/api/chat`.
- Server route proxies requests to local Ollama: `http://127.0.0.1:11434/api/chat`.
- Assistant tokens stream to the UI in real time.

## Requirements

- Node.js 18+
- Ollama running locally
- `llama3.2` model available

Example Ollama setup:

```bash
ollama serve
ollama pull llama3.2
```

## Run Commands

Install:

```bash
npm install
```

Dev:

```bash
npm run dev
```

Build:

```bash
npm run build
```

Start (production):

```bash
npm run start
```

Open [http://localhost:3000](http://localhost:3000).

## Features

- Chat UI with markdown rendering
- Code blocks + copy button
- Persistent local chat state via `localStorage`
  - system prompt
  - message history
  - generation settings (temperature, top_p, max tokens)
- New chat (clear history)
- Export chat to JSON
- Import chat from JSON
- Streaming response from Ollama through Next.js route
- Clear local troubleshooting errors when Ollama is unavailable

## How The Proxy Works

1. UI sends a `POST` to `/api/chat` with:
   - `messages`
   - `system`
   - `temperature`
   - `top_p`
   - `max_tokens`
2. Route handler builds Ollama payload:
   - `model: "llama3.2"`
   - `messages: [{ role: "system", content: system }, ...messages]`
   - `options: { temperature, top_p, num_predict: max_tokens }`
   - `stream: true`
3. Route reads Ollama's streaming NDJSON and forwards it as `text/event-stream`.
4. Browser reads stream chunks and appends assistant tokens live.

## Troubleshooting

If chat errors mention connection problems:

- Start Ollama: `ollama serve`
- Verify local endpoint: `http://127.0.0.1:11434`
- Confirm model exists: `ollama list`
- Pull model if missing: `ollama pull llama3.2`
