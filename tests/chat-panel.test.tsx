import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";

vi.mock("@/app/learn/actions", () => ({ saveBackground: vi.fn().mockResolvedValue(undefined) }));

import { ChatPanel } from "@/components/chat/ChatPanel";
import { sseEncode } from "@/lib/sse";

function sseResponse(events: object[]) {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const e of events) controller.enqueue(encoder.encode(sseEncode(e)));
      controller.close();
    },
  });
  return { ok: true, body: stream } as Response;
}

afterEach(() => vi.unstubAllGlobals());

describe("ChatPanel", () => {
  it("renders initial history", () => {
    render(
      <ChatPanel
        slug="course"
        initialMessages={[{ role: "tutor", content: "שלום!" }]}
        autoStart={false}
        needsBackground={false}
      />,
    );
    expect(screen.getByText("שלום!")).toBeInTheDocument();
  });

  it("sending a message appends the user bubble and then the done replies", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      sseResponse([
        { type: "delta", text: "תשו" },
        { type: "done", replies: ["תשובה מלאה"], phase: "quiz_offer" },
      ]),
    );
    vi.stubGlobal("fetch", fetchMock);
    render(<ChatPanel slug="course" initialMessages={[]} autoStart={false} needsBackground={false} />);
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "שאלה שלי" } });
    fireEvent.click(screen.getByRole("button", { name: "שליחה" }));
    expect(screen.getByText("שאלה שלי")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText("תשובה מלאה")).toBeInTheDocument());
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/tutor/turn",
      expect.objectContaining({ method: "POST", body: JSON.stringify({ slug: "course", message: "שאלה שלי" }) }),
    );
  });

  it("autoStart fires a start call on mount", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(sseResponse([{ type: "done", replies: ["שיעור ראשון"], phase: "quiz_offer" }]));
    vi.stubGlobal("fetch", fetchMock);
    render(<ChatPanel slug="course" initialMessages={[]} autoStart={true} needsBackground={false} />);
    await waitFor(() => expect(screen.getByText("שיעור ראשון")).toBeInTheDocument());
    expect(fetchMock.mock.calls[0][1].body).toBe(JSON.stringify({ slug: "course", start: true }));
  });

  it("shows the background form first when needed", () => {
    render(<ChatPanel slug="course" initialMessages={[]} autoStart={true} needsBackground={true} />);
    expect(screen.getByText(/במה אתה עוסק/)).toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: "הודעה" })).toBeNull();
  });

  it("error event shows the retry line and re-enables input", async () => {
    const fetchMock = vi.fn().mockResolvedValue(sseResponse([{ type: "error", message: "משהו השתבש. נסו שוב." }]));
    vi.stubGlobal("fetch", fetchMock);
    render(<ChatPanel slug="course" initialMessages={[]} autoStart={false} needsBackground={false} />);
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "היי" } });
    fireEvent.click(screen.getByRole("button", { name: "שליחה" }));
    await waitFor(() => expect(screen.getByText("משהו השתבש. נסו שוב.")).toBeInTheDocument());
    expect(screen.getByRole("textbox")).not.toBeDisabled();
  });
});
