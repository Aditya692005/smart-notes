// SM-2 spaced repetition (the algorithm behind SuperMemo and Anki's early versions).
// After each review the student grades how well they remembered; cards they know well
// come back after longer and longer gaps, cards they forget come back soon.
//
// state: { repetitions, interval (days), ease, lapses, count }
//   repetitions: correct reviews in a row; interval: days until the next review;
//   ease: how fast the interval grows (starts at 2.5, never below 1.3)

const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;
const RELEARN_MS = 10 * MINUTE; // a forgotten card comes back in the same study session

// The four buttons, as SM-2 quality scores (0-5; below 3 means "forgot")
export const GRADES = { again: 1, hard: 3, good: 4, easy: 5 };

export const NEW_CARD = { repetitions: 0, interval: 0, ease: 2.5, lapses: 0, count: 0 };

// Returns the card's new state and when it is next due
export function review(state, grade, now = new Date()) {
  const quality = GRADES[grade];
  if (quality === undefined) throw new Error(`Unknown grade: ${grade}`);
  const { repetitions, interval, ease, lapses = 0, count = 0 } = { ...NEW_CARD, ...state };

  if (quality < 3) {
    // Forgotten: start the sequence again (SM-2 keeps the ease as it was)
    return {
      repetitions: 0,
      interval: 0,
      ease,
      lapses: lapses + 1,
      count: count + 1,
      lastReviewedAt: now,
      dueAt: new Date(now.getTime() + RELEARN_MS),
    };
  }

  // Remembered: ease moves with how easy it was (hard -0.14, good +0, easy +0.1)
  const newEase = Math.max(1.3, ease + (0.1 - (5 - quality) * (0.08 + (5 - quality) * 0.02)));
  const newInterval = repetitions === 0 ? 1 : repetitions === 1 ? 6 : Math.round(interval * newEase);
  return {
    repetitions: repetitions + 1,
    interval: newInterval,
    ease: Math.round(newEase * 100) / 100,
    lapses,
    count: count + 1,
    lastReviewedAt: now,
    dueAt: new Date(now.getTime() + newInterval * DAY),
  };
}

// What each button would do, for labels like "Good - 6 days"
export function previewIntervals(state, now = new Date()) {
  return Object.fromEntries(
    Object.keys(GRADES).map((grade) => [grade, formatWait(review(state, grade, now).dueAt - now)]),
  );
}

function formatWait(ms) {
  const minutes = Math.round(ms / MINUTE);
  if (minutes < 60) return `${minutes} min`;
  const days = Math.round(ms / DAY);
  if (days < 30) return `${days} day${days === 1 ? "" : "s"}`;
  const months = Math.round(days / 30);
  if (months < 12) return `${months} month${months === 1 ? "" : "s"}`;
  const years = Math.round((days / 365) * 10) / 10;
  return `${years} year${years === 1 ? "" : "s"}`;
}
