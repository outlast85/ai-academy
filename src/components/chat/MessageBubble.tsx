import { videoUrl } from "@/lib/videoUrl";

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

// Engine-appended concept media arrive as `[[diagram:/path.svg|alt]]` or
// `[[video:/path.mp4|alt]]` markers (see renderMediaMarker). Split them out
// and render each inline; the surrounding text keeps the plain-text pipeline.
const MEDIA_RE = /\[\[(diagram|video):([^|\]]+)\|([^\]]+)\]\]/g;

function renderContent(content: string) {
  const nodes: React.ReactNode[] = [];
  let last = 0;
  let key = 0;
  for (const m of content.matchAll(MEDIA_RE)) {
    const before = content.slice(last, m.index);
    if (before) nodes.push(<span key={key++}>{renderBold(normalizeMarkdown(before))}</span>);
    if (m[1] === "video") {
      nodes.push(
        // lesson video: same chalk framing as the course-page player
        <video
          key={key++}
          controls
          preload="metadata"
          src={videoUrl(m[2])}
          aria-label={m[3]}
          className="my-3 block w-full max-w-md rounded-sm border border-chalk/25 bg-black"
        />,
      );
    } else {
      nodes.push(
        // eslint-disable-next-line @next/next/no-img-element -- static SVG in /public, no optimization needed
        <img
          key={key++}
          src={m[2]}
          alt={m[3]}
          className="my-3 block w-full max-w-md rounded-sm border border-chalk/25 bg-board/50 p-3"
        />,
      );
    }
    last = (m.index ?? 0) + m[0].length;
  }
  const rest = content.slice(last);
  if (rest) nodes.push(<span key={key++}>{renderBold(normalizeMarkdown(rest))}</span>);
  return nodes;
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
              "max-w-[85%] -rotate-1 whitespace-pre-wrap rounded-sm bg-note px-5 py-2 text-note-ink shadow-lg shadow-black/30 [unicode-bidi:plaintext]"
            : // tutor writes in chalk directly on the board; bold = yellow chalk
              "max-w-[85%] whitespace-pre-wrap font-light leading-relaxed text-chalk [unicode-bidi:plaintext] [&_strong]:font-semibold [&_strong]:text-chalk-yellow"
        }
      >
        {renderContent(content)}
      </div>
    </div>
  );
}
