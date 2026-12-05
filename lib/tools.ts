import type Anthropic from "@anthropic-ai/sdk";
import { and, desc, eq } from "drizzle-orm";
import { db } from "../db/index.js";
import { notes } from "../db/schema.js";

/** An action the browser carries out after the reply (open a tab, start a timer…). */
export type ClientAction =
  | { type: "set_timer"; seconds: number; label: string }
  | { type: "open_url"; url: string; label: string }
  | { type: "compose"; channel: "email" | "sms" | "call"; to: string; subject?: string; body?: string };

export const tools: Anthropic.Tool[] = [
  {
    name: "get_weather",
    description: "Current weather and the next 3 days of forecast for a city or place name.",
    input_schema: {
      type: "object",
      properties: { location: { type: "string", description: "City or place, e.g. 'Paris' or 'Austin, Texas'" } },
      required: ["location"],
    },
  },
  {
    name: "lookup_knowledge",
    description:
      "Look up a factual topic, person, place or event on Wikipedia and get a short summary. Use for facts you are unsure about or that may have changed.",
    input_schema: {
      type: "object",
      properties: { topic: { type: "string" } },
      required: ["topic"],
    },
  },
  {
    name: "save_note",
    description: "Save a note, to-do item or reminder for the user so it persists between visits.",
    input_schema: {
      type: "object",
      properties: {
        kind: { type: "string", enum: ["note", "todo", "reminder"] },
        content: { type: "string", description: "The text to save, concise and clean." },
        due: { type: "string", description: "Optional when, for reminders, e.g. 'tomorrow 9am'." },
      },
      required: ["kind", "content"],
    },
  },
  {
    name: "list_notes",
    description: "List the user's saved notes, to-dos and reminders (with ids).",
    input_schema: {
      type: "object",
      properties: { kind: { type: "string", enum: ["note", "todo", "reminder", "all"] } },
    },
  },
  {
    name: "update_note",
    description: "Mark a saved item done/undone, or delete it. Call list_notes first if you don't know the id.",
    input_schema: {
      type: "object",
      properties: {
        id: { type: "integer" },
        action: { type: "string", enum: ["complete", "reopen", "delete"] },
      },
      required: ["id", "action"],
    },
  },
  {
    name: "set_timer",
    description: "Start a countdown timer in the app. It rings and speaks when finished.",
    input_schema: {
      type: "object",
      properties: {
        seconds: { type: "integer", minimum: 1, maximum: 86400 },
        label: { type: "string", description: "Short label, e.g. 'Pasta'" },
      },
      required: ["seconds"],
    },
  },
  {
    name: "open_website",
    description:
      "Open something in a new browser tab. Use 'url' for a specific website, or 'search' + 'engine' to search Google, YouTube (also for playing music/videos), Google Maps (directions, places), Google Images, Google News, Amazon, or Wikipedia.",
    input_schema: {
      type: "object",
      properties: {
        url: { type: "string", description: "Full https URL of a site, e.g. https://github.com" },
        search: { type: "string", description: "Search query" },
        engine: { type: "string", enum: ["google", "youtube", "maps", "images", "news", "amazon", "wikipedia"] },
      },
    },
  },
  {
    name: "compose_message",
    description: "Open the user's email app, SMS app or phone dialer with a drafted message. The user sends it themselves.",
    input_schema: {
      type: "object",
      properties: {
        channel: { type: "string", enum: ["email", "sms", "call"] },
        to: { type: "string", description: "Email address or phone number (may be empty if unknown)" },
        subject: { type: "string" },
        body: { type: "string" },
      },
      required: ["channel"],
    },
  },
];

const SEARCH_URLS: Record<string, (q: string) => string> = {
  google: (q) => `https://www.google.com/search?q=${q}`,
  youtube: (q) => `https://www.youtube.com/results?search_query=${q}`,
  maps: (q) => `https://www.google.com/maps/search/${q}`,
  images: (q) => `https://www.google.com/search?tbm=isch&q=${q}`,
  news: (q) => `https://news.google.com/search?q=${q}`,
  amazon: (q) => `https://www.amazon.com/s?k=${q}`,
  wikipedia: (q) => `https://en.wikipedia.org/w/index.php?search=${q}`,
};

const WEATHER_CODES: Record<number, string> = {
  0: "clear sky", 1: "mainly clear", 2: "partly cloudy", 3: "overcast", 45: "fog", 48: "freezing fog",
  51: "light drizzle", 53: "drizzle", 55: "heavy drizzle", 61: "light rain", 63: "rain", 65: "heavy rain",
  66: "freezing rain", 67: "heavy freezing rain", 71: "light snow", 73: "snow", 75: "heavy snow", 77: "snow grains",
  80: "rain showers", 81: "rain showers", 82: "violent rain showers", 85: "snow showers", 86: "heavy snow showers",
  95: "thunderstorm", 96: "thunderstorm with hail", 99: "severe thunderstorm with hail",
};

async function fetchJson(url: string) {
  const res = await fetch(url, {
    headers: { "user-agent": "VelaVoiceAssistant/1.0", accept: "application/json" },
    signal: AbortSignal.timeout(6000),
  });
  if (!res.ok) throw new Error(`Upstream ${res.status}`);
  return res.json() as Promise<any>;
}

async function getWeather(location: string) {
  const geo = await fetchJson(
    `https://geocoding-api.open-meteo.com/v1/search?count=1&name=${encodeURIComponent(location.split(",")[0].trim())}`,
  );
  const place = geo.results?.[0];
  if (!place) return { error: `Couldn't find a place called ${location}.` };
  const wx = await fetchJson(
    `https://api.open-meteo.com/v1/forecast?latitude=${place.latitude}&longitude=${place.longitude}` +
      `&current=temperature_2m,apparent_temperature,relative_humidity_2m,wind_speed_10m,weather_code` +
      `&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max,weather_code&forecast_days=4&timezone=auto`,
  );
  return {
    place: [place.name, place.admin1, place.country].filter(Boolean).join(", "),
    current: {
      temperature_c: wx.current.temperature_2m,
      feels_like_c: wx.current.apparent_temperature,
      humidity_pct: wx.current.relative_humidity_2m,
      wind_kmh: wx.current.wind_speed_10m,
      conditions: WEATHER_CODES[wx.current.weather_code] ?? "unknown",
    },
    forecast: wx.daily.time.slice(1).map((d: string, i: number) => ({
      date: d,
      high_c: wx.daily.temperature_2m_max[i + 1],
      low_c: wx.daily.temperature_2m_min[i + 1],
      rain_chance_pct: wx.daily.precipitation_probability_max[i + 1],
      conditions: WEATHER_CODES[wx.daily.weather_code[i + 1]] ?? "unknown",
    })),
  };
}

async function lookupKnowledge(topic: string) {
  const search = await fetchJson(
    `https://en.wikipedia.org/w/api.php?action=query&list=search&format=json&srlimit=1&srsearch=${encodeURIComponent(topic)}`,
  );
  const title = search.query?.search?.[0]?.title;
  if (!title) return { error: "Nothing found." };
  const summary = await fetchJson(
    `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/ /g, "_"))}`,
  );
  return { title: summary.title, summary: summary.extract, url: summary.content_urls?.desktop?.page };
}

function safeUrl(raw: string): string | null {
  try {
    const u = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : null;
  } catch {
    return null;
  }
}

/**
 * Runs one tool call. Server tools return data for the model; client tools push an action
 * for the browser and tell the model it's handled.
 */
export async function runTool(
  name: string,
  input: any,
  ctx: { deviceId: string; actions: ClientAction[]; touched: { notes: boolean } },
): Promise<unknown> {
  switch (name) {
    case "get_weather":
      return getWeather(String(input.location ?? ""));
    case "lookup_knowledge":
      return lookupKnowledge(String(input.topic ?? ""));
    case "save_note": {
      const kind = ["note", "todo", "reminder"].includes(input.kind) ? input.kind : "note";
      const [row] = await db
        .insert(notes)
        .values({ deviceId: ctx.deviceId, kind, content: String(input.content).slice(0, 1000), dueAt: input.due ?? null })
        .returning();
      ctx.touched.notes = true;
      return { saved: true, id: row.id };
    }
    case "list_notes": {
      const where =
        input.kind && input.kind !== "all"
          ? and(eq(notes.deviceId, ctx.deviceId), eq(notes.kind, input.kind))
          : eq(notes.deviceId, ctx.deviceId);
      const rows = await db.select().from(notes).where(where).orderBy(desc(notes.createdAt)).limit(50);
      return rows.map((r) => ({ id: r.id, kind: r.kind, content: r.content, due: r.dueAt, done: r.done }));
    }
    case "update_note": {
      const match = and(eq(notes.id, Number(input.id)), eq(notes.deviceId, ctx.deviceId));
      if (input.action === "delete") await db.delete(notes).where(match);
      else await db.update(notes).set({ done: input.action === "complete" }).where(match);
      ctx.touched.notes = true;
      return { ok: true };
    }
    case "set_timer": {
      const seconds = Math.max(1, Math.min(86400, Math.round(Number(input.seconds) || 60)));
      ctx.actions.push({ type: "set_timer", seconds, label: String(input.label || "Timer") });
      return { started: true, seconds };
    }
    case "open_website": {
      let url: string | null = null;
      let label = "";
      if (input.search) {
        const engine = SEARCH_URLS[input.engine] ? input.engine : "google";
        url = SEARCH_URLS[engine](encodeURIComponent(input.search));
        label = `${engine === "google" ? "Search" : engine[0].toUpperCase() + engine.slice(1)}: ${input.search}`;
      } else if (input.url) {
        url = safeUrl(String(input.url));
        label = url ? new URL(url).hostname.replace(/^www\./, "") : "";
      }
      if (!url) return { error: "Need a valid url or a search query." };
      ctx.actions.push({ type: "open_url", url, label });
      return { opened: true };
    }
    case "compose_message": {
      const channel = ["email", "sms", "call"].includes(input.channel) ? input.channel : "email";
      ctx.actions.push({ channel, type: "compose", to: String(input.to ?? ""), subject: input.subject, body: input.body });
      return { opened: true, note: "The user will review and send it themselves." };
    }
    default:
      return { error: `Unknown tool ${name}` };
  }
}
