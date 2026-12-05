// An error with an HTTP status code (sent to the client by the error middleware).
// `retryable` (optional) tells the background worker whether trying the same job again
// later could succeed (e.g. an overloaded AI service) or not (e.g. a private video).
// When it isn't set, the worker decides from the status code; see jobs/retry.js.
export class ApiError extends Error {
  constructor(statusCode, message, { retryable } = {}) {
    super(message);
    this.statusCode = statusCode;
    if (retryable !== undefined) this.retryable = retryable;
  }
}
