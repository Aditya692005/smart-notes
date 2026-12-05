import { User } from "../../src/models/User.js";
import { Note } from "../../src/models/Note.js";
import { signToken } from "../../src/utils/token.js";

let counter = 0;

// A user saved straight to the database plus a ready-to-use Authorization header.
// (Faster than going through /register, and doesn't use up the login rate limit.)
export async function createUser(fields = {}) {
  counter++;
  const user = await User.create({
    name: `User ${counter}`,
    email: `user${counter}@example.com`,
    passwordHash: "not-used-in-these-tests",
    ...fields,
  });
  return { user, auth: `Bearer ${signToken(user._id)}` };
}

// A finished note belonging to `user`; pass fields to override any part
export async function createNote(user, fields = {}) {
  return Note.create({
    user: user._id,
    title: "Lecture 1",
    sourceType: "audio",
    status: "done",
    progress: 100,
    transcript: {
      text: "Hello class. Today we talk about joins.",
      segments: [{ start: 0, end: 4, text: "Hello class. Today we talk about joins." }],
      source: "speech-to-text",
    },
    notes: {
      summary: "An intro to joins.",
      markdown: "## Joins\n- inner join",
      keyPoints: ["Joins combine tables"],
      actionItems: [],
      keywords: ["join"],
    },
    mindmap: "# Joins\n## Inner join",
    ...fields,
  });
}
