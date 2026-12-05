import { describe, expect, it } from "vitest";
import { mapWithConcurrency } from "../../src/utils/concurrency.js";

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

describe("mapWithConcurrency", () => {
  it("returns results in input order and never runs more than the limit at once", async () => {
    let running = 0;
    let mostAtOnce = 0;
    const delays = [30, 5, 20, 1, 15, 10, 2];

    const results = await mapWithConcurrency(delays, 2, async (delay, index) => {
      running++;
      mostAtOnce = Math.max(mostAtOnce, running);
      await pause(delay);
      running--;
      return `${index}:${delay}`;
    });

    expect(results).toEqual(delays.map((delay, index) => `${index}:${delay}`));
    expect(mostAtOnce).toBe(2);
  });

  it("starts nothing new after a failure and rejects with that error", async () => {
    const started = [];
    const promise = mapWithConcurrency([1, 2, 3, 4, 5], 1, async (item) => {
      started.push(item);
      if (item === 2) throw new Error("part 2 failed");
      return item;
    });

    await expect(promise).rejects.toThrow("part 2 failed");
    expect(started).toEqual([1, 2]);
  });

  it("handles an empty list", async () => {
    await expect(mapWithConcurrency([], 3, async () => 1)).resolves.toEqual([]);
  });
});
