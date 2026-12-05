import Anthropic from "@anthropic-ai/sdk";
import type { Config, Context } from "@netlify/server";
import { and, desc, eq } from "drizzle-orm";
import { db } from "../../db/index.js";
import { notes } from "../../db/schema.js";
import { type ClientAction, runTool, tools } from "../../lib/tools.js";

const anthropic = new Anthropic();
const MODEL = "claude-haiku-5-5";
const MAX_STEPS = 6;

type ChatTurn = { role: "user" | "assistant"; content: string };

function systemPrompt(opts: { now: string; timezone: string; city?: string }) {
  return `You are Vela, a warm, quick-witted voice assistant running in the user's browser.
Your replies are SPOKEN ALOUD, so:
- Answer in 1–3 short, natural sentences. No markdown, lists, emojis, URLs or code blocks.
- Say numbers and units the way a person would ("about twelve degrees", not "12°C").
- Use the user's likely units for their location when it's obvious.

You can actually do things — use your tools instead of saying you can't:
- Weather anywhere, quick factual lookups, notes / to-dos / reminders that persist, countdown timers,
  opening websites, searching Google, YouTube (play music or videos), Maps (directions, places), news and shopping,
  and drafting emails, texts or calls.
- For math, conversions, translations, writing, ideas, advice, jokes and general knowledge, just answer directly.
- When you open something or start a timer, confirm briefly ("Opening YouTube for lo-fi beats.").
- If a request is truly impossible from a browser (e.g. controlling smart lights), say so in one sentence and offer the closest thing you can do.

Context: the user's local time is ${opts.now} (${opts.timezone})${opts.city ? `, and they appear to be near ${opts.city}` : ""}.
When they ask about weather "here" or "outside" without a place, use that location.`;
}

function json(data: unknown, status = 200) {
  return Response.json(data, { status });
}

function deviceIdFrom(req: Request, url: URL) {
  const id = req.headers.get("x-device-id") ?? url.searchParams.get("device") ?? "";
  return /^[a-zA-Z0-9-]{8,64}$/.test(id) ? id : null;
}

async function handleAssistant(req: Request, context: Context, deviceId: string) {
  const body = (await req.json().catch(() => null)) as {
    messages?: ChatTurn[];
    timezone?: string;
    localTime?: string;
  } | null;
  const history = (body?.messages ?? [])
    .filter((m) => (m.role === "user" || m.role === "assistant") && typeof m.content === "string" && m.content.trim())
    .slice(-16)
    .map((m) => ({ role: m.role, content: m.content.slice(0, 4000) }));
  // The API needs the conversation to start with a user turn.
  while (history.length && history[0].role !== "user") history.shift();
  if (!history.length || history[history.length - 1].role !== "user") {
    return json({ error: "Say something first." }, 400);
  }

  const messages: Anthropic.MessageParam[] = history;
  const actions: ClientAction[] = [];
  const touched = { notes: false };
  const system = systemPrompt({
    now: body?.localTime || new Date().toUTCString(),
    timezone: body?.timezone || context.geo?.timezone || "UTC",
    city: [context.geo?.city, context.geo?.country?.name].filter(Boolean).join(", ") || undefined,
  });

  let reply = "";
  for (let step = 0; step < MAX_STEPS; step++) {
    const res = await anthropic.messages.create({ model: MODEL, max_tokens: 600, system, tools, messages });
    const text = res.content
      .filter((b): b is Anthropic.TextBlock => b.type === "text")
      .map((b) => b.text)
      .join(" ")
      .trim();
    if (text) reply = text;

    const calls = res.content.filter((b): b is Anthropic.ToolUseBlock => b.type === "tool_use");
    if (res.stop_reason !== "tool_use" || !calls.length) break;

    messages.push({ role: "assistant", content: res.content as Anthropic.ContentBlockParam[] });
    const results = await Promise.all(
      calls.map(async (call): Promise<Anthropic.ToolResultBlockParam> => {
        try {
          const out = await runTool(call.name, call.input, { deviceId, actions, touched });
          return { type: "tool_result", tool_use_id: call.id, content: JSON.stringify(out) };
        } catch (err) {
          console.error(`Tool ${call.name} failed`, err);
          return { type: "tool_result", tool_use_id: call.id, content: "That tool failed. Apologise briefly.", is_error: true };
        }
      }),
    );
    messages.push({ role: "user", content: results });
  }

  return json({ reply: reply || "Done.", actions, notesChanged: touched.notes });
}

export default async (req: Request, context: Context) => {
  const url = new URL(req.url);
  const deviceId = deviceIdFrom(req, url);
  if (!deviceId) return json({ error: "Missing device id" }, 400);

  try {
    if (url.pathname === "/api/assistant" && req.method === "POST") {
      return await handleAssistant(req, context, deviceId);
    }

    if (url.pathname === "/api/notes" && req.method === "GET") {
      const rows = await db
        .select()
        .from(notes)
        .where(eq(notes.deviceId, deviceId))
        .orderBy(desc(notes.createdAt))
        .limit(100);
      return json({ notes: rows });
    }

    const match = url.pathname.match(/^\/api\/notes\/(\d+)$/);
    if (match) {
      const where = and(eq(notes.id, Number(match[1])), eq(notes.deviceId, deviceId));
      if (req.method === "DELETE") {
        await db.delete(notes).where(where);
        return json({ ok: true });
      }
      if (req.method === "PATCH") {
        const { done } = (await req.json().catch(() => ({}))) as { done?: boolean };
        const [row] = await db.update(notes).set({ done: Boolean(done) }).where(where).returning();
        return row ? json({ note: row }) : json({ error: "Not found" }, 404);
      }
    }

    return json({ error: "Not found" }, 404);
  } catch (err) {
    console.error("Request failed", err);
    return json({ error: "Something went wrong on my end. Try again in a moment." }, 500);
  }
};

export const config: Config = { path: "/api/*" };
