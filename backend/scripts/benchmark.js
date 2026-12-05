// Processing-time benchmark from real jobs: reads the timings the worker saved on each
// finished note and prints them as Markdown tables (paste them into the README).
//
//   npm run benchmark                 all finished jobs
//   npm run benchmark -- --days 30    only the last 30 days
//   npm run benchmark -- --json       raw numbers instead of tables
//
// Only reads the database (MONGO_URI from backend/.env); changes nothing.
import { parseArgs } from "node:util";
import mongoose from "mongoose";
import { buildReport, formatReport } from "./benchmarkStats.js";

const { values: options } = parseArgs({
  options: { days: { type: "string" }, json: { type: "boolean", default: false } },
});
const days = options.days ? Number(options.days) : null;
if (days !== null && !(days > 0)) {
  console.error("--days needs a positive number, e.g. --days 30");
  process.exit(1);
}
if (!process.env.MONGO_URI) {
  console.error("MONGO_URI is not set. Run this from the backend folder, where .env is.");
  process.exit(1);
}

await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 15_000 });
try {
  const filter = { status: "done", "timings.totalMs": { $gt: 0 } };
  if (days) filter.createdAt = { $gte: new Date(Date.now() - days * 24 * 60 * 60 * 1000) };
  const notes = await mongoose.connection.db
    .collection("notes")
    .find(filter, { projection: { sourceType: 1, duration: 1, timings: 1, "transcript.source": 1 } })
    .toArray();

  const report = buildReport(notes);
  console.log(options.json ? JSON.stringify(report, null, 2) : formatReport(report, { days }));
} finally {
  await mongoose.disconnect();
}
