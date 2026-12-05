import { MongoMemoryServer } from "mongodb-memory-server";

// Runs once before all test files: start a throwaway MongoDB in memory and share
// its address with the test files (they read it with inject("mongoUri")).
// Each test file then uses its own database on this server, so files can run in parallel.
export default async function setup(project) {
  const mongod = await MongoMemoryServer.create();
  project.provide("mongoUri", mongod.getUri());

  // Runs once after all test files
  return async () => {
    await mongod.stop();
  };
}
