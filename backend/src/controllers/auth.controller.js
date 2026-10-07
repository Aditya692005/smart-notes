import bcrypt from "bcryptjs";
import { z } from "zod";
import { User } from "../models/User.js";
import { Note } from "../models/Note.js";
import { ApiError } from "../utils/ApiError.js";
import { signToken } from "../utils/token.js";

const email = z
  .string({ error: "Email is required" })
  .trim()
  .toLowerCase()
  .pipe(z.email("Please enter a valid email"));

const RegisterSchema = z.object({
  name: z.string({ error: "Name is required" }).trim().min(1, "Name is required").max(80),
  email,
  password: z
    .string({ error: "Password is required" })
    .min(8, "Password must be at least 8 characters")
    .max(128, "Password is too long"),
});

const LoginSchema = z.object({
  email,
  password: z.string({ error: "Password is required" }).min(1, "Password is required"),
});

// Compared against when the email doesn't exist, so a wrong email takes as long
// as a wrong password (no hint about which emails have accounts)
const DUMMY_HASH = await bcrypt.hash("not-a-real-password", 12);

function parseBody(schema, body) {
  const result = schema.safeParse(body ?? {});
  if (!result.success) throw new ApiError(400, result.error.issues[0].message);
  return result.data;
}

// POST /api/auth/register  { name, email, password }
export async function register(req, res) {
  const { name, email, password } = parseBody(RegisterSchema, req.body);
  if (await User.exists({ email })) {
    throw new ApiError(409, "An account with this email already exists");
  }

  let user;
  try {
    user = await User.create({ name, email, passwordHash: await bcrypt.hash(password, 12) });
  } catch (err) {
    if (err.code === 11000) throw new ApiError(409, "An account with this email already exists");
    throw err;
  }

  // The very first account takes over notes created before accounts existed
  if ((await User.countDocuments()) === 1) {
    await Note.updateMany({ user: { $exists: false } }, { $set: { user: user._id } });
  }

  res.status(201).json({ token: signToken(user._id), user });
}

// POST /api/auth/login  { email, password }
export async function login(req, res) {
  const { email, password } = parseBody(LoginSchema, req.body);
  const user = await User.findOne({ email }).select("+passwordHash");
  const valid = await bcrypt.compare(password, user?.passwordHash ?? DUMMY_HASH);
  if (!user || !valid) throw new ApiError(401, "Invalid email or password");

  res.json({ token: signToken(user._id), user });
}

// GET /api/auth/me -> the logged-in user
export async function me(req, res) {
  const user = await User.findById(req.userId);
  res.json({ user });
}
