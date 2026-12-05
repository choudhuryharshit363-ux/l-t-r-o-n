import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import {
  type ChatTurn,
  type ClientAction,
  type Note,
  askAssistant,
  composeHref,
  deleteNote,
  listNotes,
  setNoteDone,
} from "./api";
import { chime, useSpeechRecognition, useSpeechSynthesis } from "./speech";

type Status = "idle" | "listening" | "thinking" | "speaking";
type Message = ChatTurn & { id: string; actions?: ClientAction[]; error?: boolean };
type Timer = { id: string; label: string; total: number; endsAt: number; done: boolean };

const SUGGESTIONS = [
  "What's the weather like in Tokyo?",
  "Set a timer for 10 minutes for pasta",
  "Play some lo-fi beats on YouTube",
  "Remind me to call mum tomorrow at 6",
  "Who invented the telephone?",
  "Give me directions to the nearest coffee shop",
];

const STATUS_COPY: Record<Status, string> = {
  idle: "Tap the orb and speak",
  listening: "Listening…",
  thinking: "Thinking…",
  speaking: "Speaking…",
};

const uid = () => Math.random().toString(36).slice(2, 10);

function formatClock(ms: number) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return h ? `${h}:${pad(m)}:${pad(sec)}` : `${pad(m)}:${pad(sec)}`;
}

function useStoredToggle(key: string, initial: boolean) {
  const [value, setValue] = useState(() => {
    const v = localStorage.getItem(key);
    return v === null ? initial : v === "1";
  });
  useEffect(() => localStorage.setItem(key, value ? "1" : "0"), [key, value]);
  return [value, setValue] as const;
}

export default function App() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [status, setStatus] = useState<Status>("idle");
  const [draft, setDraft] = useState("");
  const [voiceReplies, setVoiceReplies] = useStoredToggle("vela-voice", true);
  const [handsFree, setHandsFree] = useStoredToggle("vela-handsfree", false);
  const [timers, setTimers] = useState<Timer[]>([]);
  const [now, setNow] = useState(Date.now());
  const [notes, setNotes] = useState<Note[] | null>(null);
  const [notesError, setNotesError] = useState(false);
  const [tab, setTab] = useState<"all" | "todo" | "reminder" | "note">("all");
  const logRef = useRef<HTMLDivElement>(null);
  const messagesRef = useRef<Message[]>([]);
  messagesRef.current = messages;

  const tts = useSpeechSynthesis();
  const sendRef = useRef<(text: string) => void>(() => {});
  const stt = useSpeechRecognition((text) => sendRef.current(text));

  const refreshNotes = useCallback(() => {
    listNotes()
      .then((n) => {
        setNotes(n);
        setNotesError(false);
      })
      .catch(() => setNotesError(true));
  }, []);

  useEffect(refreshNotes, [refreshNotes]);

  useEffect(() => {
    if (stt.listening) setStatus("listening");
    else setStatus((s) => (s === "listening" ? "idle" : s));
  }, [stt.listening]);

  useEffect(() => {
    logRef.current?.scrollTo({ top: logRef.current.scrollHeight, behavior: "smooth" });
  }, [messages, status]);

  // Timer ticking + completion.
  useEffect(() => {
    if (!timers.some((t) => !t.done)) return;
    const i = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(i);
  }, [timers]);

  useEffect(() => {
    const finished = timers.filter((t) => !t.done && t.endsAt <= now);
    if (!finished.length) return;
    setTimers((ts) => ts.map((t) => (finished.some((f) => f.id === t.id) ? { ...t, done: true } : t)));
    chime();
    if (voiceReplies) tts.speak(`Your ${finished[0].label.toLowerCase()} timer is done.`);
  }, [now, timers, voiceReplies, tts]);

  const runActions = useCallback((actions: ClientAction[]) => {
    for (const a of actions) {
      if (a.type === "set_timer") {
        setTimers((ts) => [
          ...ts,
          { id: uid(), label: a.label, total: a.seconds * 1000, endsAt: Date.now() + a.seconds * 1000, done: false },
        ]);
        setNow(Date.now());
      } else if (a.type === "open_url") {
        window.open(a.url, "_blank", "noopener");
      } else if (a.type === "compose") {
        window.location.href = composeHref(a);
      }
    }
  }, []);

  const send = useCallback(
    async (raw: string) => {
      const text = raw.trim();
      if (!text) return;
      tts.cancel();
      const userMsg: Message = { id: uid(), role: "user", content: text };
      const history = [...messagesRef.current.filter((m) => !m.error), userMsg];
      setMessages((m) => [...m, userMsg]);
      setStatus("thinking");

      try {
        const res = await askAssistant(history.map(({ role, content }) => ({ role, content })));
        setMessages((m) => [...m, { id: uid(), role: "assistant", content: res.reply, actions: res.actions }]);
        runActions(res.actions);
        if (res.notesChanged) refreshNotes();
        const after = () => {
          setStatus("idle");
          if (handsFree) setTimeout(() => stt.start(), 250);
        };
        if (voiceReplies && tts.supported) {
          setStatus("speaking");
          tts.speak(res.reply, after);
        } else after();
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Something went wrong.";
        setMessages((m) => [...m, { id: uid(), role: "assistant", content: msg, error: true }]);
        setStatus("idle");
      }
    },
    [tts, stt, voiceReplies, handsFree, runActions, refreshNotes],
  );
  sendRef.current = send;

  const toggleMic = useCallback(() => {
    if (stt.listening) return stt.stop();
    if (status === "thinking") return;
    tts.cancel();
    if (stt.supported) stt.start();
    else document.getElementById("vela-input")?.focus();
  }, [stt, tts, status]);

  // Space = talk, Escape = stop everything.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement)?.closest("input, textarea, button");
      if (e.code === "Space" && !typing) {
        e.preventDefault();
        toggleMic();
      } else if (e.key === "Escape") {
        stt.cancel();
        tts.cancel();
        setStatus((s) => (s === "thinking" ? s : "idle"));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toggleMic, stt, tts]);

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (status === "thinking") return;
    send(draft);
    setDraft("");
  };

  const lastReply = [...messages].reverse().find((m) => m.role === "assistant");
  const caption = stt.listening
    ? stt.interim || "Go ahead, I'm listening"
    : status === "thinking"
      ? messages[messages.length - 1]?.content
      : lastReply?.content;

  const visibleNotes = (notes ?? []).filter((n) => tab === "all" || n.kind === tab);
  const activeTimers = timers.filter((t) => !t.done || now - t.endsAt < 60_000);

  return (
    <div className={`app state-${status}`}>
      <div className="grain" aria-hidden />
      <header className="topbar">
        <div className="brand">
          <span className="brand-dot" aria-hidden />
          <span className="brand-name">Vela</span>
          <span className="brand-tag">voice assistant</span>
        </div>
        <div className="toggles">
          <Toggle label="Voice replies" on={voiceReplies} onChange={setVoiceReplies} />
          <Toggle label="Hands-free" on={handsFree} onChange={setHandsFree} hint="Keeps listening after each reply" />
        </div>
      </header>

      <main className="layout">
        <section className="stage" aria-live="polite">
          <p className="eyebrow">
            <span className={`pulse pulse-${status}`} /> {STATUS_COPY[status]}
          </p>
          <h1 className="headline">
            Say it. <em>Vela does it.</em>
          </h1>

          <button
            className="orb-wrap"
            onClick={toggleMic}
            aria-label={stt.listening ? "Stop listening" : "Start talking"}
            disabled={status === "thinking"}
          >
            <span className="orb-ring r1" />
            <span className="orb-ring r2" />
            <span className="orb-ring r3" />
            <span className="orb">
              <span className="orb-core" />
              <span className="orb-sheen" />
            </span>
            <span className="orb-icon" aria-hidden>
              {stt.listening ? <StopIcon /> : <MicIcon />}
            </span>
          </button>

          <p className={`caption ${caption ? "" : "caption-empty"}`}>
            {caption ? `“${caption}”` : "Weather, timers, notes, music, directions, quick answers — just ask."}
          </p>
          {status === "thinking" && (
            <div className="thinking-dots" aria-label="Thinking">
              <span />
              <span />
              <span />
            </div>
          )}

          {(stt.error || !stt.supported) && (
            <p className="notice">
              {stt.error ??
                "Voice input isn't available in this browser — try Chrome, Edge or Safari. You can still type below."}
            </p>
          )}

          <form className="composer" onSubmit={onSubmit}>
            <input
              id="vela-input"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="…or type a request"
              autoComplete="off"
            />
            <button type="submit" disabled={!draft.trim() || status === "thinking"}>
              Send
            </button>
          </form>
          <p className="kbd-hint">
            <kbd>Space</kbd> to talk · <kbd>Esc</kbd> to stop
          </p>
        </section>

        <aside className="side">
          <section className="panel log-panel">
            <div className="panel-head">
              <h2>Conversation</h2>
              {messages.length > 0 && (
                <button className="ghost" onClick={() => setMessages([])}>
                  Clear
                </button>
              )}
            </div>
            <div className="log" ref={logRef}>
              {messages.length === 0 ? (
                <div className="empty">
                  <p>Try one of these to get started:</p>
                  <div className="chips">
                    {SUGGESTIONS.map((s) => (
                      <button key={s} className="chip" onClick={() => send(s)}>
                        {s}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                messages.map((m) => (
                  <div key={m.id} className={`bubble ${m.role} ${m.error ? "error" : ""}`}>
                    <p>{m.content}</p>
                    {m.actions?.map((a, i) => <ActionCard key={i} action={a} />)}
                    {m.role === "assistant" && !m.error && tts.supported && (
                      <button className="replay" onClick={() => tts.speak(m.content)} aria-label="Replay">
                        ↻ replay
                      </button>
                    )}
                  </div>
                ))
              )}
              {status === "thinking" && <div className="bubble assistant skeleton" />}
            </div>
          </section>

          {activeTimers.length > 0 && (
            <section className="panel">
              <div className="panel-head">
                <h2>Timers</h2>
              </div>
              <ul className="timers">
                {activeTimers.map((t) => {
                  const left = t.endsAt - now;
                  const pct = t.done ? 100 : Math.min(100, ((t.total - left) / t.total) * 100);
                  return (
                    <li key={t.id} className={t.done ? "done" : ""}>
                      <div className="timer-row">
                        <span className="timer-label">{t.label}</span>
                        <span className="timer-clock">{t.done ? "Done" : formatClock(left)}</span>
                        <button
                          className="ghost x"
                          onClick={() => setTimers((ts) => ts.filter((x) => x.id !== t.id))}
                          aria-label="Remove timer"
                        >
                          ×
                        </button>
                      </div>
                      <div className="bar">
                        <span style={{ transform: `scaleX(${pct / 100})` }} />
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          <section className="panel">
            <div className="panel-head">
              <h2>Memory</h2>
              <div className="tabs" role="tablist">
                {(["all", "todo", "reminder", "note"] as const).map((k) => (
                  <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>
                    {k === "all" ? "All" : k === "todo" ? "To-dos" : k === "reminder" ? "Reminders" : "Notes"}
                  </button>
                ))}
              </div>
            </div>
            {notes === null && !notesError ? (
              <div className="note-skel">
                <span />
                <span />
              </div>
            ) : notesError ? (
              <p className="muted">Couldn't load your saved items. <button className="ghost" onClick={refreshNotes}>Retry</button></p>
            ) : visibleNotes.length === 0 ? (
              <p className="muted">
                Nothing saved yet. Say <em>“add milk to my to-do list”</em> or <em>“remind me to stretch at 4pm”</em>.
              </p>
            ) : (
              <ul className="notes">
                {visibleNotes.map((n) => (
                  <li key={n.id} className={n.done ? "done" : ""}>
                    <button
                      className="check"
                      aria-label={n.done ? "Mark not done" : "Mark done"}
                      onClick={async () => {
                        setNotes((ns) => ns?.map((x) => (x.id === n.id ? { ...x, done: !x.done } : x)) ?? ns);
                        await setNoteDone(n.id, !n.done).catch(refreshNotes);
                      }}
                    >
                      {n.done ? "✓" : ""}
                    </button>
                    <div className="note-body">
                      <span className="note-text">{n.content}</span>
                      <span className="note-meta">
                        <span className={`kind kind-${n.kind}`}>{n.kind}</span>
                        {n.dueAt && <span>· {n.dueAt}</span>}
                      </span>
                    </div>
                    <button
                      className="ghost x"
                      aria-label="Delete"
                      onClick={async () => {
                        setNotes((ns) => ns?.filter((x) => x.id !== n.id) ?? ns);
                        await deleteNote(n.id).catch(refreshNotes);
                      }}
                    >
                      ×
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </aside>
      </main>
    </div>
  );
}

function ActionCard({ action }: { action: ClientAction }) {
  if (action.type === "set_timer") {
    return (
      <div className="action">
        <span className="action-kind">Timer</span>
        <span>
          {action.label} · {formatClock(action.seconds * 1000)}
        </span>
      </div>
    );
  }
  if (action.type === "open_url") {
    return (
      <a className="action link" href={action.url} target="_blank" rel="noopener noreferrer">
        <span className="action-kind">Open</span>
        <span>{action.label}</span>
        <span className="arrow">↗</span>
      </a>
    );
  }
  const label = action.channel === "call" ? "Call" : action.channel === "sms" ? "Text" : "Email";
  return (
    <a className="action link" href={composeHref(action)}>
      <span className="action-kind">{label}</span>
      <span>{action.to || action.subject || "Draft ready"}</span>
      <span className="arrow">↗</span>
    </a>
  );
}

function Toggle({ label, on, onChange, hint }: { label: string; on: boolean; onChange: (v: boolean) => void; hint?: string }) {
  return (
    <button className={`toggle ${on ? "on" : ""}`} onClick={() => onChange(!on)} aria-pressed={on} title={hint}>
      <span className="track">
        <span className="knob" />
      </span>
      {label}
    </button>
  );
}

const MicIcon = () => (
  <svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
    <rect x="9" y="3" width="6" height="11" rx="3" />
    <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
  </svg>
);
const StopIcon = () => (
  <svg viewBox="0 0 24 24" width="26" height="26" fill="currentColor">
    <rect x="6.5" y="6.5" width="11" height="11" rx="2.5" />
  </svg>
);
