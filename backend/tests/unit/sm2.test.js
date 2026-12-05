import { describe, expect, it } from "vitest";
import { NEW_CARD, previewIntervals, review } from "../../src/services/flashcards/sm2.js";

const NOW = new Date("2026-12-05T10:00:00Z");
const DAY = 24 * 60 * 60 * 1000;
const daysUntil = (state) => (state.dueAt - NOW) / DAY;

// Reviews a new card with these grades, one after another (each at NOW, for simple dates)
const reviewAll = (grades) => grades.reduce((state, grade) => review(state, grade, NOW), NEW_CARD);

describe("SM-2", () => {
  it("spaces a well-known card out: 1 day, 6 days, then interval x ease", () => {
    const first = review(NEW_CARD, "good", NOW);
    expect(first).toMatchObject({ repetitions: 1, interval: 1, ease: 2.5, count: 1 });
    expect(daysUntil(first)).toBe(1);

    const second = review(first, "good", NOW);
    expect(second).toMatchObject({ repetitions: 2, interval: 6 });

    const third = review(second, "good", NOW);
    expect(third).toMatchObject({ repetitions: 3, interval: 15 }); // round(6 * 2.5)
    expect(daysUntil(third)).toBe(15);

    expect(review(third, "good", NOW).interval).toBe(38); // round(15 * 2.5)
  });

  it("changes the ease by grade: easy +0.1, good 0, hard -0.14", () => {
    expect(review(NEW_CARD, "easy", NOW).ease).toBe(2.6);
    expect(review(NEW_CARD, "good", NOW).ease).toBe(2.5);
    expect(review(NEW_CARD, "hard", NOW).ease).toBe(2.36);
  });

  it("grows the gap faster for easy cards and slower for hard ones", () => {
    const easy = reviewAll(["easy", "easy", "easy"]);
    const hard = reviewAll(["hard", "hard", "hard"]);
    expect(easy.interval).toBe(17); // ease 2.6, 2.7, 2.8: round(6 * 2.8) = 17
    expect(hard.interval).toBe(12); // ease 2.36, 2.22, 2.08: round(6 * 2.08) = 12
  });

  it("never lets the ease fall below 1.3", () => {
    const state = reviewAll(Array(20).fill("hard"));
    expect(state.ease).toBe(1.3);
  });

  it("starts a forgotten card over and shows it again in 10 minutes, keeping its ease", () => {
    const known = reviewAll(["easy", "easy", "easy"]);
    const forgotten = review(known, "again", NOW);

    expect(forgotten).toMatchObject({ repetitions: 0, interval: 0, ease: known.ease, lapses: 1, count: 4 });
    expect(forgotten.dueAt - NOW).toBe(10 * 60 * 1000);

    // and then climbs again from 1 day
    expect(review(forgotten, "good", NOW).interval).toBe(1);
  });

  it("rejects an unknown grade", () => {
    expect(() => review(NEW_CARD, "perfect", NOW)).toThrow(/Unknown grade/);
  });
});

describe("previewIntervals", () => {
  it("says what each button would do, for the button labels", () => {
    expect(previewIntervals(NEW_CARD, NOW)).toEqual({ again: "10 min", hard: "1 day", good: "1 day", easy: "1 day" });
    expect(previewIntervals(reviewAll(["good", "good"]), NOW)).toEqual({
      again: "10 min",
      hard: "14 days", // round(6 * 2.36)
      good: "15 days", // round(6 * 2.5)
      easy: "16 days", // round(6 * 2.6)
    });
  });

  it("uses months and years for long gaps", () => {
    const longTerm = { repetitions: 8, interval: 200, ease: 2.5 };
    expect(previewIntervals(longTerm, NOW).good).toBe("1.4 years"); // 500 days
    expect(previewIntervals({ repetitions: 4, interval: 30, ease: 2.5 }, NOW).good).toBe("3 months"); // 75 days
  });
});
