"use client";

import { useEffect, useRef, useState } from "react";
import { MessageBubble } from "./MessageBubble";

type Msg = { role: string; content: string };
type SseEvent =
  | { type: "delta"; text: string }
  | { type: "done"; replies: string[]; phase: string }
  | { type: "error"; message: string };

export function ChatPanel({
  slug,
  initialMessages,
  autoStart,
}: {
  slug: string;
  initialMessages: Msg[];
  autoStart: boolean;
}) {
  const [messages, setMessages] = useState<Msg[]>(initialMessages);
  const [draft, setDraft] = useState("");
  // null = idle; "" or text = a turn is streaming (input locked — also our
  // concurrency guard: one in-flight turn per session).
  const [streaming, setStreaming] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [phase, setPhase] = useState<string | null>(null);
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
    if (autoStart && !started.current) {
      started.current = true;
      void runTurn({ slug, start: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoStart]);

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

  return (
    <div className="flex h-[70vh] flex-col">
      <div className="flex-1 space-y-3 overflow-y-auto pb-4">
        {messages.map((m, i) => (
          <MessageBubble key={i} role={m.role} content={m.content} />
        ))}
        {streaming !== null && (
          // dimmed while writing: this is a live preview — the final, fully
          // ordered replies replace it at `done` (score lines come first there)
          <div className="opacity-70">
            <MessageBubble role="tutor" content={streaming.length > 0 ? streaming : "✎ …"} />
          </div>
        )}
        {error && <p className="text-sm text-[#ffb3a0]">{error}</p>}
        {phase === "unit_done" && (
          <button
            onClick={() => window.location.reload()}
            className="rounded bg-chalk-yellow px-4 py-2 text-sm font-bold text-board-deep"
          >
            ממשיכים ליחידה הבאה
          </button>
        )}
        <div ref={bottomRef} />
      </div>
      {/* the composer is a paper note resting on the board's edge */}
      <div className="flex gap-2 rounded bg-note p-2 shadow-lg shadow-black/30">
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && send()}
          disabled={streaming !== null}
          placeholder="כתבו הודעה למורה…"
          aria-label="הודעה"
          dir="auto"
          className="flex-1 bg-transparent px-3 py-2 text-note-ink outline-none placeholder:text-note-ink/50 disabled:opacity-50"
        />
        <button
          onClick={send}
          disabled={streaming !== null || draft.trim() === ""}
          className="rounded bg-board-deep px-5 py-2 font-medium text-chalk disabled:opacity-50"
        >
          שליחה
        </button>
      </div>
    </div>
  );
}
