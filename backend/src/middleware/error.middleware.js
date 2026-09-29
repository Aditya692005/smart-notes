import { ApiError } from '../utils/ApiError.js';

export function notFound(req, res, next) {
  next(new ApiError(404, `Route not found: ${req.originalUrl}`));
}

export function errorHandler(err, req, res, next) {
  let status = err.statusCode || 500;
  let message = err.message || 'Server error';

  // Invalid MongoDB id, e.g. /api/notes/abc
  if (err.name === 'CastError') {
    status = 400;
    message = 'Invalid id';
  }
  // Schema validation failed, e.g. missing title
  if (err.name === 'ValidationError') {
    status = 400;
  }

  if (status === 500) console.error(err);
  res.status(status).json({ message });
}