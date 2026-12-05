import { describe, expect, it } from "vitest";
import { excerpt, highlightTerms, linkCitations } from "./answers.js";

describe("linkCitations", () => {
  it("links markers of real sources and leaves the rest alone", () => {
    expect(linkCitations("2NF removes partial dependencies [1][3]. See [9].", [1, 2, 3])).toBe(
      "2NF removes partial dependencies [[1]](#source-1)[[3]](#source-3). See [9].",
    );
  });
});

describe("highlightTerms", () => {
  it("marks searched words, ignoring case, including longer forms", () => {
    expect(highlightTerms("Joins and JOIN keys", "join")).toEqual([
      { text: "Joins", match: true },
      { text: " and ", match: false },
      { text: "JOIN", match: true },
      { text: " keys", match: false },
    ]);
  });

  it("treats symbols in the search as plain text", () => {
    expect(highlightTerms("C++ (and C#)", "c++").filter((p) => p.match)).toEqual([]);
    expect(highlightTerms("a.b", ".*")).toEqual([{ text: "a.b", match: false }]);
  });
});

describe("excerpt", () => {
  it("keeps short text whole and shortens long text around the first match", () => {
    expect(excerpt("short", "x")).toBe("short");
    const long = `${"a ".repeat(300)}mitochondria${" b".repeat(300)}`;
    const cut = excerpt(long, "mitochondria", 100);
    expect(cut).toContain("mitochondria");
    expect(cut.startsWith("...")).toBe(true);
    expect(cut.endsWith("...")).toBe(true);
    expect(cut.length).toBeLessThanOrEqual(106);
  });
});
