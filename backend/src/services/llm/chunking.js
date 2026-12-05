import { formatTimestamp } from "../../utils/formatTimestamp.js";

// Splits a long transcript into parts of at most `maxChars` characters, for writing
// notes part by part. Parts are about the same size (no tiny last part), never cut a
// segment or sentence unless it alone is too long, and keep their place in time
// ("12:05 - 36:40") when the transcript has timed segments.
//
// transcript: { text, segments: [{ start, end, text }] }
// returns: [{ text, start, end, timeRange }]  (start/end in seconds, or undefined)
export function splitTranscript({ text = "", segments = [] }, { maxChars }) {
  const units = toUnits(text, segments).flatMap((unit) => splitLongUnit(unit, maxChars));
  if (!units.length) return [];

  const size = (unit) => unit.text.length + 1; // +1 for the line break that joins them
  // Aim for equal shares of what is left; recomputed after each part, so when one part
  // comes out smaller or larger the rest even out instead of leaving a tiny last part
  let remaining = units.reduce((sum, unit) => sum + size(unit), 0);
  const shareOf = (left) => left / Math.ceil(left / maxChars);
  let target = shareOf(remaining);

  const groups = [];
  let current = [];
  let currentSize = 0;

  for (const unit of units) {
    // Start a new part if this unit doesn't fit, or if it's mostly past the target
    if (currentSize && (currentSize + size(unit) > maxChars || currentSize + size(unit) / 2 > target)) {
      groups.push(current);
      remaining -= currentSize;
      target = shareOf(remaining);
      current = [];
      currentSize = 0;
    }
    current.push(unit);
    currentSize += size(unit);
  }
  groups.push(current);

  return groups.map(toPart);
}

// Timed segments when they cover the transcript; otherwise sentences of the plain text
function toUnits(text, segments) {
  const timed = segments.filter((segment) => segment.text?.trim());
  const timedLength = timed.reduce((sum, segment) => sum + segment.text.length, 0);
  // Some transcripts have segments that cover only part of the text; don't lose the rest
  if (timed.length && timedLength >= text.trim().length * 0.9) {
    return timed.map(({ start, end, text: segmentText }) => ({ text: segmentText.trim(), start, end }));
  }
  return text
    .split(/(?<=[.!?])\s+|(?<=[。！？])/)
    .map((sentence) => sentence.trim())
    .filter(Boolean)
    .map((sentence) => ({ text: sentence }));
}

// A segment or sentence longer than a whole part (e.g. speech with no punctuation) is
// cut at spaces, or anywhere for languages written without them. The pieces keep the
// segment's times.
function splitLongUnit(unit, maxChars) {
  const pieces = [];
  let rest = unit.text;
  while (rest.length > maxChars) {
    const space = rest.lastIndexOf(" ", maxChars);
    const cut = space > 0 ? space : maxChars;
    pieces.push({ ...unit, text: rest.slice(0, cut).trim() });
    rest = rest.slice(cut).trim();
  }
  if (rest) pieces.push({ ...unit, text: rest });
  return pieces;
}

function toPart(units) {
  const start = units[0].start;
  const end = units.at(-1).end;
  const timed = Number.isFinite(start) && Number.isFinite(end);
  return {
    text: units.map((unit) => unit.text).join("\n"),
    start: timed ? start : undefined,
    end: timed ? end : undefined,
    timeRange: timed ? `${formatTimestamp(start)} - ${formatTimestamp(end)}` : undefined,
  };
}
