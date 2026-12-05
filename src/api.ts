export type ClientAction =
  | { type: "set_timer"; seconds: number; label: string }
  | { type: "open_url"; url: string; label: string }
  | { type: "compose"; channel: "email" | "sms" | "call"; to: string; subject?: string; body?: string };

export type Note = {
  id: number;
  kind: "note" | "todo" | "reminder";
  content: string;
  dueAt: string | null;
  done: boolean;
  createdAt: string;
};

export type ChatTurn = { role: "user" | "assistant"; content: string };

function deviceId() {
  const KEY = "vela-device-id";
  let id = localStorage.getItem(KEY);
  if (!id) {
    id = crypto.randomUUID();
    localStorage.setItem(KEY, id);
  }
  return id;
}

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: { "content-type": "application/json", "x-device-id": deviceId(), ...init.headers },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data as T;
}

export function askAssistant(messages: ChatTurn[]) {
  return call<{ reply: string; actions: ClientAction[]; notesChanged: boolean }>("/api/assistant", {
    method: "POST",
    body: JSON.stringify({
      messages,
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      localTime: new Date().toLocaleString(undefined, { dateStyle: "full", timeStyle: "short" }),
    }),
  });
}

export const listNotes = () => call<{ notes: Note[] }>("/api/notes").then((r) => r.notes);
export const setNoteDone = (id: number, done: boolean) =>
  call(`/api/notes/${id}`, { method: "PATCH", body: JSON.stringify({ done }) });
export const deleteNote = (id: number) => call(`/api/notes/${id}`, { method: "DELETE" });

export function composeHref(a: Extract<ClientAction, { type: "compose" }>) {
  const to = encodeURIComponent(a.to || "");
  if (a.channel === "call") return `tel:${to}`;
  if (a.channel === "sms") return `sms:${to}${a.body ? `?&body=${encodeURIComponent(a.body)}` : ""}`;
  const q = new URLSearchParams();
  if (a.subject) q.set("subject", a.subject);
  if (a.body) q.set("body", a.body);
  return `mailto:${to}?${q.toString().replace(/\+/g, "%20")}`;
}
