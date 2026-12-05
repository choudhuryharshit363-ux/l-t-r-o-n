# Vela — the voice assistant that does what you say

Vela is a browser-based AI voice assistant. Tap the orb (or press Space), say what you need, and Vela answers out loud — and actually does it:

- **Answers anything** — questions, math, translations, ideas, writing help, with Wikipedia lookups for facts
- **Weather** for any city (or wherever you are)
- **Timers** that chime and announce when they finish
- **Notes, to-dos and reminders** that are saved and come back on your next visit
- **Opens things** — websites, Google / YouTube / Maps / News / Amazon searches, music and directions
- **Drafts messages** — opens your email, SMS or phone app with the message ready to send
- **Hands-free mode** keeps listening after every reply for a natural back-and-forth; type instead of talking at any time

## Tech

- **Frontend:** React 19 + Vite, plain CSS. Speech uses the browser's Web Speech API (recognition + synthesis), so there are no audio uploads.
- **Backend:** a [Netlify Server](https://docs.netlify.com) (`netlify/server/index.ts`) serving `/api/*`.
- **AI:** Anthropic Claude (`claude-haiku-5-5`) via Netlify AI Gateway with tool use — no API key to manage.
- **Data:** Netlify Database (managed Postgres) with Drizzle ORM for saved notes. Weather comes from Open-Meteo, facts from Wikipedia (both keyless).

## Run locally

Requires Node 24+ and the Netlify CLI.

```bash
npm install
netlify dev --port 8889
```

Open http://localhost:8889. Voice input works best in Chrome, Edge or Safari; allow microphone access when asked.

### Database changes

Edit `db/schema.ts`, then generate a migration (it's applied automatically on deploy):

```bash
npx drizzle-kit generate --name describe_the_change
```

## Ideas for what's next

- Accounts so notes follow you across devices (today they're tied to a browser)
- Reminder notifications at the due time (browser push + a scheduled function)
- Streaming replies and a neural TTS voice for lower latency and a richer sound
- A wake word ("Hey Vela") and more integrations — calendar, email, smart home — through connected services
