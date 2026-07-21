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
});
