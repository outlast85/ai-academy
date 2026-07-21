// The model occasionally emits stray markdown beyond **bold** (e.g. ATX
// headings, list markers) even though it's only asked for plain text.
// Normalize those per-line before rendering so raw `#`/`-` never leak to
// the student. No markdown library — kept intentionally tiny.
function normalizeMarkdown(text: string): string {
  return text
    .split("\n")
    .map((line) => line.replace(/^#{1,6}\s+/, "").replace(/^[-*]\s+/, "• "))
    .join("\n");
}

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
        // unicode-bidi:plaintext resolves direction PER LINE (Hebrew lines RTL,
        // English/code lines LTR) and keeps inline English correctly embedded
        // inside Hebrew sentences — the mixed-language layout never scrambles.
        className={
          isUser
            ? // student messages = paper notes handed to the teacher
              "max-w-[85%] -rotate-1 whitespace-pre-wrap rounded-sm bg-[#fdf7e3] px-5 py-2 text-[#4a3f28] shadow-lg shadow-black/30 [unicode-bidi:plaintext]"
            : // tutor writes in chalk directly on the board; bold = yellow chalk
              "max-w-[85%] whitespace-pre-wrap font-light leading-relaxed text-[#f2efe6] [unicode-bidi:plaintext] [&_strong]:font-semibold [&_strong]:text-[#f7d774]"
        }
      >
        {renderBold(normalizeMarkdown(content))}
      </div>
    </div>
  );
}
