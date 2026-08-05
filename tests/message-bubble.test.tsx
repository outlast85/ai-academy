import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { MessageBubble } from "@/components/chat/MessageBubble";

describe("MessageBubble", () => {
  it("renders tutor text with **bold** as <strong>", () => {
    render(<MessageBubble role="tutor" content={"**הציון שלך: 1 מתוך 1**\n\nכל הכבוד"} />);
    expect(screen.getByText("הציון שלך: 1 מתוך 1").tagName).toBe("STRONG");
    expect(screen.getByText(/כל הכבוד/)).toBeInTheDocument();
  });
  it("marks user messages distinctly", () => {
    const { container } = render(<MessageBubble role="user" content="שאלה" />);
    expect(container.querySelector('[data-role="user"]')).not.toBeNull();
  });
  it("strips heading markers from streamed model text", () => {
    render(<MessageBubble role="tutor" content={"# כותרת\nטקסט רגיל"} />);
    expect(screen.getByText(/כותרת/)).toBeInTheDocument();
    expect(screen.queryByText(/#/)).toBeNull();
  });
  it("renders list markers as bullets", () => {
    render(<MessageBubble role="tutor" content={"- פריט ראשון"} />);
    expect(screen.getByText(/• פריט ראשון/)).toBeInTheDocument();
  });

  it("renders a [[diagram:src|alt]] marker as an <img>, not literal text", () => {
    render(
      <MessageBubble
        role="tutor"
        content={"השיעור כאן\n\n[[diagram:/diagrams/x.svg|ציור להמחשה]]\n\nושאלה?"}
      />,
    );
    const img = screen.getByAltText("ציור להמחשה");
    expect(img.tagName).toBe("IMG");
    expect(img.getAttribute("src")).toBe("/diagrams/x.svg");
    // the surrounding text still renders; the raw marker never leaks
    expect(screen.getByText(/השיעור כאן/)).toBeInTheDocument();
    expect(screen.queryByText(/\[\[diagram/)).toBeNull();
  });

  it("renders a [[video:src|alt]] marker as an inline <video> player", () => {
    render(
      <MessageBubble
        role="tutor"
        content={"השיעור כאן\n\n[[video:/videos/lessons/x.mp4|סרטון שיעור]]\n\nושאלה?"}
      />,
    );
    const video = screen.getByLabelText("סרטון שיעור");
    expect(video.tagName).toBe("VIDEO");
    // /videos/ paths resolve to the Blob CDN (see src/lib/videoUrl.ts)
    expect(video.getAttribute("src")).toBe(
      "https://celvpfyinyi4z3uy.public.blob.vercel-storage.com/videos/lessons/x.mp4",
    );
    expect(video).toHaveAttribute("controls");
    expect(screen.queryByText(/\[\[video/)).toBeNull();
  });
});
