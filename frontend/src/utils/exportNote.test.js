import { describe, expect, it } from "vitest";
import { noteToMarkdown, safeFileName } from "./exportNote.js";

describe("safeFileName", () => {
  it.each([
    ["DBMS Lecture 5: Joins?", "DBMS Lecture 5 Joins"],
    ['a/b\\c*d"e<f>g|h', "a b c d e f g h"],
    ["   lots    of   space  ", "lots of space"],
    ["???", "note"],
  ])("%s -> %s", (title, expected) => {
    expect(safeFileName(title)).toBe(expected);
  });
});

describe("noteToMarkdown", () => {
  const note = {
    title: "Joins",
    notes: {
      summary: "About joins.",
      keyPoints: ["Inner join", "Outer join"],
      actionItems: ["Read chapter 4"],
      keywords: ["join", "table"],
      markdown: "## Inner\nKeeps matches",
    },
    mindmap: "# Joins\n## Inner",
    transcript: {
      text: "Hello. Joins.",
      segments: [
        { start: 0, text: "Hello." },
        { start: 65, text: "Joins." },
      ],
    },
  };

  it("puts every part of the note in order, with headings nested under each section", () => {
    expect(noteToMarkdown(note)).toBe(
      [
        "# Joins",
        "## Summary\n\nAbout joins.",
        "## Key points\n\n- Inner join\n- Outer join",
        "## Action items\n\n- [ ] Read chapter 4",
        "## Keywords\n\njoin, table",
        "## Detailed notes\n\n### Inner\nKeeps matches",
        "## Mindmap outline\n\n### Joins\n#### Inner",
        "## Transcript\n\n**[0:00]** Hello.\n\n**[1:05]** Joins.",
      ].join("\n\n") + "\n",
    );
  });

  it("skips empty sections and falls back to plain transcript text", () => {
    const markdown = noteToMarkdown({ title: "Short", transcript: { text: "Just text." } });
    expect(markdown).toBe("# Short\n\n## Transcript\n\nJust text.\n");
  });
});

describe("noteToMarkdown with speakers", () => {
  it("names the speakers in the transcript when there are several", () => {
    const markdown = noteToMarkdown({
      title: "Meeting",
      speakerNames: { "Speaker 1": "Prof. Rao" },
      transcript: {
        text: "Welcome. Thanks.",
        segments: [
          { start: 0, text: "Welcome.", speaker: "Speaker 1" },
          { start: 5, text: "Thanks.", speaker: "Speaker 2" },
        ],
      },
    });
    expect(markdown).toContain("**[0:00] Prof. Rao:** Welcome.");
    expect(markdown).toContain("**[0:05] Speaker 2:** Thanks.");
  });

  it("leaves speakers out when there is only one", () => {
    const markdown = noteToMarkdown({
      title: "Lecture",
      transcript: { text: "Hi.", segments: [{ start: 0, text: "Hi.", speaker: "Speaker 1" }] },
    });
    expect(markdown).toContain("**[0:00]** Hi.");
  });
});
