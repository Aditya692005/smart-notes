// Like Promise.all(items.map(fn)), but with at most `limit` calls running at once,
// so a long recording doesn't fire every AI request at the same moment (rate limits).
// Results keep the input order. After the first failure no new calls are started
// (calls already running finish), and the promise rejects with that error.
export async function mapWithConcurrency(items, limit, fn) {
  const results = new Array(items.length);
  let next = 0;
  let failed = false;

  async function runner() {
    while (!failed && next < items.length) {
      const index = next++;
      try {
        results[index] = await fn(items[index], index);
      } catch (err) {
        failed = true;
        throw err;
      }
    }
  }

  const runners = Array.from({ length: Math.min(limit, items.length) }, runner);
  await Promise.all(runners);
  return results;
}
