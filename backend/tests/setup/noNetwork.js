// Runs before every test file: tests must never reach a real service (Gemini, Deepgram,
// YouTube). Any fetch to a host other than this machine fails loudly, naming the host,
// so a missing mock shows up as a test failure instead of a slow, flaky network call.
const realFetch = globalThis.fetch;
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

globalThis.fetch = (input, init) => {
  const url = new URL(typeof input === "string" || input instanceof URL ? input : input.url);
  if (LOCAL_HOSTS.has(url.hostname)) return realFetch(input, init);
  return Promise.reject(new Error(`Tests must not call ${url.host}: mock this service in the test`));
};
