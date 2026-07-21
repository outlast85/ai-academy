"use client";

import { useEffect, useRef, useState } from "react";
import { MessageBubble } from "./MessageBubble";
import { BackgroundForm } from "./BackgroundForm";

type Msg = { role: string; content: string };
type SseEvent =
  | { type: "delta"; text: string }
  | { type: "done"; replies: string[]; phase: string }
  | { type: "error"; message: string };

export function ChatPanel({
  slug,
  initialMessages,
  autoStart,
  needsBackground,
}: {
  slug: string;
  initialMessages: Msg[];
  autoStart: boolean;
  needsBackground: boolean;
}) {
  const [messages, setMessages] = useState<Msg[]>(initialMessages);
  const [draft, setDraft] = useState("");
  // null = idle; "" or text = a turn is streaming (input locked — also our
  // concurrency guard: one in-flight turn per session).
  const [streaming, setStreaming] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [phase, setPhase] = useState<string | null>(null);
  const [askBackground, setAskBackground] = useState(needsBackground);
  const started = useRef(false);
  const bottomRef = useRef<HTMLDivElement>(null);

  async function runTurn(body: { slug: string; start?: true; message?: string }) {
    setStreaming("");
    setError(null);
    try {
      const res = await fetch("/api/tutor/turn", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok || !res.body) throw new Error(`http ${res.status}`);
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const frames = buffer.split("\n\n");
        buffer = frames.pop() ?? "";
        for (const frame of frames) {
          if (!frame.startsWith("data: ")) continue;
          const event = JSON.parse(frame.slice(6)) as SseEvent;
          if (event.type === "delta") {
            setStreaming((t) => (t ?? "") + event.text);
          } else if (event.type === "done") {
            // The streamed text was a preview; these are the authoritative
            // replies (deterministic MCQs/score lines never streamed).
            setMessages((m) => [...m, ...event.replies.map((content) => ({ role: "tutor", content }))]);
            setPhase(event.phase);
          } else {
            setError(event.message);
          }
        }
      }
    } catch {
      setError("החיבור נכשל. נסו שוב.");
    } finally {
      setStreaming(null);
    }
  }

  useEffect(() => {
    if (autoStart && !askBackground && !started.current) {
      started.current = true;
      void runTurn({ slug, start: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoStart, askBackground]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, streaming]);

  function send() {
    const text = draft.trim();
    if (!text || streaming !== null) return;
    setMessages((m) => [...m, { role: "user", content: text }]);
    setDraft("");
    void runTurn({ slug, message: text });
  }

  if (askBackground) return <BackgroundForm onDone={() => setAskBackground(false)} />;

  return (
    <div className="flex h-[70vh] flex-col">
      <div className="flex-1 space-y-3 overflow-y-auto pb-4">
        {messages.map((m, i) => (
          <MessageBubble key={i} role={m.role} content={m.content} />
        ))}
        {streaming !== null && (
          <MessageBubble role="tutor" content={streaming.length > 0 ? streaming : "…"} />
        )}
        {error && <p className="text-sm text-red-400">{error}</p>}
        {phase === "unit_done" && (
          <button
            onClick={() => window.location.reload()}
            className="rounded-lg bg-white px-4 py-2 text-sm font-medium text-zinc-900"
          >
            ממשיכים ליחידה הבאה
          </button>
        )}
        <div ref={bottomRef} />
      </div>
      <div className="flex gap-2 border-t border-zinc-800 pt-3">
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && send()}
          disabled={streaming !== null}
          placeholder="כתבו הודעה…"
          aria-label="הודעה"
          className="flex-1 rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 outline-none focus:border-zinc-500 disabled:opacity-50"
        />
        <button
          onClick={send}
          disabled={streaming !== null || draft.trim() === ""}
          className="rounded-lg bg-white px-4 py-2 font-medium text-zinc-900 disabled:opacity-50"
        >
          שליחה
        </button>
      </div>
    </div>
  );
}
