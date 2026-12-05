import mongoose from 'mongoose';
import { env } from './env.js';
import { logger } from '../utils/logger.js';

export async function connectDB() {
  await mongoose.connect(env.mongoUri);
  logger.info({ host: mongoose.connection.host }, "MongoDB connected");
}