// Turns the timings the worker saves on each finished note (note.timings) into the
// benchmark tables printed by `npm run benchmark`. Pure functions, no database.

// Nearest-rank percentile: the smallest value with at least p% of the values at or below it
export function percentile(values, p) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.max(1, Math.ceil((p / 100) * sorted.length));
  return sorted[rank - 1];
}

export const median = (values) => percentile(values, 50);

// The ways a recording gets its transcript; they take very different amounts of time
export const PATHS = [
  {
    name: "YouTube, captions",
    match: (job) => job.sourceType === "youtube" && job.transcriptSource !== "speech-to-text",
  },
  {
    name: "YouTube, audio + speech-to-text",
    match: (job) => job.sourceType === "youtube" && job.transcriptSource === "speech-to-text",
  },
  { name: "Uploaded audio / video", match: (job) => job.sourceType === "audio" || job.sourceType === "video" },
  // transcribed while recording, so the job only writes the notes
  { name: "Live recording (notes only)", match: (job) => job.sourceType === "live" },
];

// A note from the database -> the numbers the benchmark uses, or null without timings
export function toJob(note) {
  const t = note.timings;
  if (!t?.totalMs) return null;
  return {
    sourceType: note.sourceType,
    transcriptSource: note.transcript?.source,
    audioSeconds: note.duration || 0,
    transcriptMs: t.transcriptMs ?? null,
    notesMs: t.notesMs ?? null,
    notesParts: t.notesParts || 1,
    totalMs: t.totalMs,
  };
}

function present(values) {
  return values.filter((v) => v !== null && v !== undefined);
}

// Statistics for one group of jobs
export function summarize(jobs) {
  const withAudio = jobs.filter((job) => job.audioSeconds > 0);
  return {
    jobs: jobs.length,
    audioMinutes: withAudio.reduce((sum, job) => sum + job.audioSeconds, 0) / 60,
    medianAudioSeconds: median(withAudio.map((job) => job.audioSeconds)),
    medianTranscriptMs: median(present(jobs.map((job) => job.transcriptMs))),
    medianNotesMs: median(present(jobs.map((job) => job.notesMs))),
    medianTotalMs: median(jobs.map((job) => job.totalMs)),
    p90TotalMs: percentile(jobs.map((job) => job.totalMs), 90),
    // seconds of recording processed per second of work (e.g. 40 = "40x real time")
    medianSpeed: median(withAudio.map((job) => job.audioSeconds / (job.totalMs / 1000))),
  };
}

// Everything the report shows: one row per transcript path that has jobs, all jobs
// together, and single-call notes against map-reduce notes for long recordings
export function buildReport(notes) {
  const jobs = notes.map(toJob).filter(Boolean);
  const paths = PATHS.map((path) => ({ name: path.name, ...summarize(jobs.filter(path.match)) })).filter(
    (row) => row.jobs > 0,
  );
  const notesWith = (rows) => ({ ...summarize(rows), medianParts: median(rows.map((job) => job.notesParts)) });
  const single = jobs.filter((job) => job.notesMs !== null && job.notesParts === 1);
  const parts = jobs.filter((job) => job.notesMs !== null && job.notesParts > 1);
  return {
    total: { name: "All jobs", ...summarize(jobs) },
    paths,
    notes: [
      { name: "One AI call", ...notesWith(single) },
      { name: "Map-reduce (in parts)", ...notesWith(parts) },
    ].filter((row) => row.jobs > 0),
  };
}

// 860 -> "0.9 s", 12_340 -> "12.3 s", 125_000 -> "2 min 05 s"
export function formatMs(ms) {
  if (ms === null || ms === undefined) return "-";
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)} s`;
  const seconds = Math.round(ms / 1000);
  return `${Math.floor(seconds / 60)} min ${String(seconds % 60).padStart(2, "0")} s`;
}

export function formatMinutes(seconds) {
  if (seconds === null || seconds === undefined) return "-";
  return `${(seconds / 60).toFixed(1)} min`;
}

export function formatSpeed(speed) {
  if (speed === null || speed === undefined) return "-";
  return `${speed >= 10 ? Math.round(speed) : speed.toFixed(1)}x`;
}

function table(header, rows) {
  const line = (cells) => `| ${cells.join(" | ")} |`;
  return [line(header), line(header.map(() => "---")), ...rows.map(line)].join("\n");
}

// The report as Markdown (paste it into the README)
export function formatReport(report, { days } = {}) {
  const { total } = report;
  if (!total.jobs) {
    return "No finished jobs with timings yet. Process a few recordings first, then run this again.";
  }
  const scope = days ? `in the last ${days} days` : "so far";
  const lines = [
    `## Benchmark: ${total.jobs} finished job${total.jobs === 1 ? "" : "s"} ${scope}, ${total.audioMinutes.toFixed(0)} minutes of recordings`,
    "",
    table(
      ["Transcript from", "Jobs", "Median length", "Transcript", "Notes", "Total (median)", "Total (p90)", "Speed"],
      [...report.paths, total].map((row) => [
        row === total ? "**All**" : row.name,
        row.jobs,
        formatMinutes(row.medianAudioSeconds),
        formatMs(row.medianTranscriptMs),
        formatMs(row.medianNotesMs),
        formatMs(row.medianTotalMs),
        formatMs(row.p90TotalMs),
        formatSpeed(row.medianSpeed),
      ]),
    ),
    "",
    table(
      ["Notes written with", "Jobs", "Median length", "Median parts", "Notes time (median)"],
      report.notes.map((row) => [
        row.name,
        row.jobs,
        formatMinutes(row.medianAudioSeconds),
        row.medianParts,
        formatMs(row.medianNotesMs),
      ]),
    ),
    "",
    "Times are measured by the worker for each job (saved in `note.timings`) and exclude time waiting in the queue; " +
      "for jobs that were retried, they cover the attempt that succeeded. Speed = recording length / processing time " +
      '(median per job; "40x" means an hour of recording is processed in 1.5 minutes).',
  ];
  return lines.join("\n");
}
