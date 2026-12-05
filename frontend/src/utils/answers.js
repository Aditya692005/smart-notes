// Turns citation markers in an answer, "[2]", into links to the source with that number
// on the page (#source-2). Markers of sources that don't exist are left as plain text.
export function linkCitations(answer, sourceNumbers) {
  const known = new Set(sourceNumbers);
  return answer.replace(/\[(\d+)\]/g, (marker, n) => (known.has(Number(n)) ? `[[${n}]](#source-${n})` : marker));
}

// Splits text into pieces, marking the ones that match a searched word (case-insensitive),
// so they can be highlighted: "Joins and JOIN" + "join" ->
// [{ text: "Joins", match: true }, { text: " and ", match: false }, { text: "JOIN", match: true }]
export function highlightTerms(text, query) {
  const words = [...new Set(query.toLowerCase().match(/[\p{L}\p{N}]{2,}/gu) ?? [])];
  if (!words.length) return [{ text, match: false }];
  const escaped = words.map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  // A word also matches as the start of a longer word ("join" in "joins")
  const pattern = new RegExp(`(${escaped.join("|")})[\\p{L}\\p{N}]*`, "giu");

  const pieces = [];
  let last = 0;
  for (const found of text.matchAll(pattern)) {
    if (found.index > last) pieces.push({ text: text.slice(last, found.index), match: false });
    pieces.push({ text: found[0], match: true });
    last = found.index + found[0].length;
  }
  if (last < text.length) pieces.push({ text: text.slice(last), match: false });
  return pieces;
}

// Long passages are shortened for the list, around the first highlighted word
export function excerpt(text, query, maxLength = 320) {
  if (text.length <= maxLength) return text;
  const first = highlightTerms(text, query).findIndex((piece) => piece.match);
  const offset = first < 0 ? 0 : highlightTerms(text, query).slice(0, first).reduce((n, p) => n + p.text.length, 0);
  const start = Math.max(0, Math.min(offset - maxLength / 3, text.length - maxLength));
  const cut = text.slice(start, start + maxLength).trim();
  return `${start > 0 ? "..." : ""}${cut}${start + maxLength < text.length ? "..." : ""}`;
}
