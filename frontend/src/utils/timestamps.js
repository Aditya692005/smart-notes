// "12:05" -> 725, "1:02:05" -> 3725; null if it isn't a time
export function parseTime(text) {
  if (!/^\d+(:\d{2}){1,2}$/.test(text ?? "")) return null;
  return text.split(":").reduce((total, part) => total * 60 + Number(part), 0);
}

// Notes of long recordings have part headings like "## Joins (12:05 - 24:40)".
// This makes the start time in such headings a link (#t=725) that the page handles
// by jumping to that moment.
export function linkTimestamps(markdown) {
  return markdown.replace(
    /^(#{1,6} .*\()(\d+:\d{2}(?::\d{2})?)( - \d+:\d{2}(?::\d{2})?\))\s*$/gm,
    (line, before, start, after) => `${before}[${start}](#t=${parseTime(start)})${after}`,
  );
}

// "#t=725" -> 725 (the links made above); null for any other link
export function timeFromLink(href) {
  const match = /^#t=(\d+)$/.exec(href ?? "");
  return match ? Number(match[1]) : null;
}

// Which segment is playing at `seconds`: the last one that started by then (with a
// quarter-second margin: after a jump to a segment, the player may report a bit earlier)
export function segmentIndexAt(segments, seconds) {
  if (seconds == null || !segments?.length) return -1;
  let found = -1;
  for (let i = 0; i < segments.length && segments[i].start <= seconds + 0.25; i++) found = i;
  return found;
}

// The 11-character video id from a YouTube link, or null
export function youtubeVideoId(url) {
  const match = /(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/|live\/)|youtu\.be\/)([\w-]{11})/.exec(url ?? "");
  return match ? match[1] : null;
}

// "Speaker 1" -> its given name, if the owner named it
export function speakerName(label, speakerNames) {
  return (label && speakerNames?.[label]) || label;
}
