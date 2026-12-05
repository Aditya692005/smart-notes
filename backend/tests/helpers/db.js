import crypto from "node:crypto";
import mongoose from "mongoose";
import { afterAll, afterEach, beforeAll, inject } from "vitest";

// Call at the top of a test file that needs MongoDB.
// Connects to a fresh database for this file and empties it after every test,
// so each test starts from nothing and tests can't affect each other.
export function useTestDb() {
  beforeAll(async () => {
    const dbName = `test-${crypto.randomUUID()}`;
    await mongoose.connect(inject("mongoUri"), { dbName });
    // Build indexes (e.g. the unique email index) before tests rely on them
    await Promise.all(Object.values(mongoose.models).map((model) => model.init()));
  });

  afterEach(async () => {
    const collections = Object.values(mongoose.connection.collections);
    await Promise.all(collections.map((collection) => collection.deleteMany({})));
  });

  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });
}
