import { ApiError } from "./ApiError.js";

// Checks data against a Zod schema. Returns the cleaned data (trimmed, defaults
// filled in) or throws a 400 with the first problem's message.
export function validate(schema, data) {
  const result = schema.safeParse(data ?? {});
  if (!result.success) throw new ApiError(400, result.error.issues[0].message);
  return result.data;
}
