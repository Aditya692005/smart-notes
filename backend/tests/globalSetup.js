import { MongoMemoryReplSet } from "mongodb-memory-server";

// Runs once before all test files: start a throwaway MongoDB in memory and share
// its address with the test files (they read it with inject("mongoUri")).
// A one-member replica set, like Atlas: change streams only work on replica sets.
// Each test file then uses its own database on this server, so files can run in parallel.
export default async function setup(project) {
  const replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  project.provide("mongoUri", replSet.getUri());

  // Runs once after all test files
  return async () => {
    await replSet.stop();
  };
}
