import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import NotesView from "./NotesView.jsx";
import TranscriptView from "./TranscriptView.jsx";

// Renders components to HTML (no browser needed) to check what they show
const render = (element) => renderToStaticMarkup(element);
const noop = () => {};

describe("NotesView", () => {
  const notes = {
    markdown: "## Joins (12:05 - 24:40)\n- see [the docs](https://example.com)",
  };

  it("makes the time in a part heading a button that jumps there", () => {
    const html = render(<NotesView notes={notes} onSeek={noop} />);
    expect(html).toMatch(/<h2>Joins \(<button[^>]*>12:05<\/button> - 24:40\)<\/h2>/);
    // ordinary links open in a new tab
    expect(html).toContain('<a href="https://example.com" target="_blank" rel="noreferrer">the docs</a>');
  });

  it("shows the time as plain text when there is nothing to jump to", () => {
    const html = render(<NotesView notes={notes} />);
    expect(html).toContain("<h2>Joins (12:05 - 24:40)</h2>");
  });
});

describe("TranscriptView", () => {
  const transcript = {
    text: "Welcome. Thanks. Let's begin.",
    segments: [
      { start: 0, text: "Welcome.", speaker: "Speaker 1" },
      { start: 5, text: "Thanks.", speaker: "Speaker 2" },
      { start: 65, text: "Let's begin.", speaker: "Speaker 1" },
    ],
  };

  it("shows the speakers' names, and labels for unnamed ones", () => {
    const html = render(<TranscriptView transcript={transcript} speakerNames={{ "Speaker 1": "Prof. Rao" }} />);
    expect(html).toContain("<strong class=\"me-1\">Prof. Rao:</strong>Welcome.");
    expect(html).toContain("<strong class=\"me-1\">Speaker 2:</strong>Thanks.");
  });

  it("makes each time a button when the page can jump, and highlights the line being played", () => {
    const html = render(<TranscriptView transcript={transcript} onSeek={noop} activeTime={70} />);
    expect(html.match(/<button[^>]*>1:05<\/button>/)).not.toBeNull();
    const highlighted = html.match(/<div id="segment-(\d)" class="[^"]*bg-warning-subtle/);
    expect(highlighted[1]).toBe("2");
  });

  it("shows plain times and no highlight otherwise", () => {
    const html = render(<TranscriptView transcript={transcript} />);
    expect(html).not.toContain("<button");
    expect(html).not.toContain("bg-warning-subtle");
  });
});
