# AGENTS.md — Vela voice assistant

## Architecture

- **Static SPA** (Vite + React) built to `dist/`. Single screen: `src/App.tsx`.
- **Netlify Server** at `netlify/server/index.ts` owns `/api/*` (config `path: "/api/*"`). Do NOT add an SPA catch-all redirect (`/* /index.html 200`) — it would swallow API traffic. Only one `index.*` file may live in `netlify/server/`; put helpers elsewhere (see `lib/`).
- **AI:** `@anthropic-ai/sdk` with a default constructor (Netlify AI Gateway injects credentials). Model `claude-haiku-5-5` for voice latency. Only use models listed in the netlify-ai-gateway skill.
- **Agent loop** (`handleAssistant`): up to 6 tool-use steps, non-streaming, returns `{ reply, actions, notesChanged }`. Keep it under the server's 20 s header timeout.
- **Tools** (`lib/tools.ts`):
  - Server-executed: `get_weather` (Open-Meteo), `lookup_knowledge` (Wikipedia), `save_note`, `list_notes`, `update_note` (Netlify Database).
  - Client-executed: `set_timer`, `open_website`, `compose_message`. The server only validates and pushes a `ClientAction`; the browser runs it (`runActions` in `App.tsx`) and also renders a clickable action card, since popup blockers can stop `window.open` after an async request.
  - Never accept arbitrary URLs to fetch server-side — server tools only call fixed hosts.

## Data

- `db/schema.ts` (Drizzle, `drizzle-orm@beta` / `drizzle-kit@beta`), client in `db/index.ts`, migrations in `netlify/database/migrations/` (generated with `npx drizzle-kit generate --name <name>`; never hand-edit or apply them).
- Notes are scoped by an anonymous `device_id` (UUID in `localStorage`, sent as the `x-device-id` header). There are no user accounts yet.
- Timers and conversation history are intentionally ephemeral (client state only).

## Frontend

- `src/speech.ts` — Web Speech API hooks (`useSpeechRecognition`, `useSpeechSynthesis`) and a Web Audio `chime()`.
- `src/api.ts` — fetch wrappers and shared types (keep `ClientAction` in sync with `lib/tools.ts`).
- `src/styles.css` — all styling; CSS variables in `:root` (ink / cream / ember palette, Instrument Serif + Hanken Grotesk + JetBrains Mono).
- Status machine: `idle → listening → thinking → speaking → idle` (hands-free mode restarts listening after speaking).

## Conventions

- TypeScript, ESM, `.js` extensions in relative server imports.
- Replies are spoken: the system prompt forbids markdown and asks for 1–3 sentences. Preserve that when changing prompts.
- Don't run build/dev commands in agent sessions; the platform builds on deploy.
