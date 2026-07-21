// Engine replies use exactly one markdown feature: **bold** (score lines).
// Render that inline and nothing else — no markdown dependency.
function renderBold(text: string) {
  return text
    .split(/\*\*(.+?)\*\*/g)
    .map((part, i) => (i % 2 === 1 ? <strong key={i}>{part}</strong> : part));
}

export function MessageBubble({ role, content }: { role: string; content: string }) {
  const isUser = role === "user";
  return (
    // RTL page: main axis starts at the right. Tutor sits right (start),
    // student sits left (end) — mirrored WhatsApp convention.
    <div className={isUser ? "flex justify-end" : "flex justify-start"} data-role={role}>
      <div
        dir="auto"
        className={
          isUser
            ? "max-w-[85%] whitespace-pre-wrap rounded-2xl bg-white px-4 py-2.5 text-zinc-900"
            : "max-w-[85%] whitespace-pre-wrap rounded-2xl border border-zinc-800 bg-zinc-900/60 px-4 py-2.5"
        }
      >
        {renderBold(content)}
      </div>
    </div>
  );
}
