import { ApiError } from "../../utils/ApiError.js";

// The model hit its output limit before finishing the answer. For a whole recording
// this means "too much for one call", so the notes are written in parts instead.
export class OutputTooLongError extends ApiError {
  constructor() {
    super(502, "The notes were too long to finish; try a shorter recording");
  }
}
