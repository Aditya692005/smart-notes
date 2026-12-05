import multer from 'multer';
import { ApiError } from '../utils/ApiError.js';
import { env } from '../config/env.js';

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
  // Upload problems (file too big, wrong field name, ...)
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      status = 413;
      message = `File too large (max ${env.maxUploadMb} MB)`;
    } else {
      status = 400;
    }
  }

  // Unexpected errors: the request log line (pino-http) includes this error and its stack
  if (status === 500) res.err = err;
  res.status(status).json({ message });
}
