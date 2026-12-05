import { describe, expect, it } from "vitest";
import { embedTexts } from "../../src/services/embeddings/index.js";

// tests/setup/noNetwork.js runs before every test file
describe("the test network guard", () => {
  it("blocks requests to outside services", async () => {
    await expect(fetch("https://api.deepgram.com/v1/listen")).rejects.toThrow(/must not call api\.deepgram\.com/);
  });

  it("catches a forgotten mock of the Gemini SDK", async () => {
    await expect(embedTexts(["hello"])).rejects.toThrow(/must not call generativelanguage\.googleapis\.com/);
  });
});
