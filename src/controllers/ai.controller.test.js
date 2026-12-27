import test from "node:test";
import assert from "node:assert/strict";
import WasteCategory from "../models/WasteCategory.js";
import { chat } from "./ai.controller.js";

test("chat sends Gemini's supported thinking level and returns model text", async () => {
  const originalFetch = globalThis.fetch;
  const originalFind = WasteCategory.find;
  const originalApiKey = process.env.GEMINI_API_KEY;
  const originalModel = process.env.GEMINI_MODEL;
  let requestBody;
  let responseBody;

  try {
    process.env.GEMINI_API_KEY = "test-key";
    process.env.GEMINI_MODEL = "gemini-3.8-flash";
    WasteCategory.find = () => ({
      select() {
        return this;
      },
      sort() {
        return this;
      },
      async lean() {
        return [];
      },
    });
    globalThis.fetch = async (_url, options) => {
      requestBody = JSON.parse(options.body);
      return new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: "Recycle clean bottles." }] } }],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    };

    const response = {
      json(body) {
        responseBody = body;
      },
      status(status) {
        throw new Error(`Expected success, got HTTP ${status}`);
      },
    };

    await chat(
      { body: { messages: [{ role: "user", text: "How do I recycle bottles?" }] } },
      response,
      (error) => {
        throw error;
      },
    );

    assert.equal(
      requestBody.generationConfig.thinkingConfig.thinkingLevel,
      "low",
    );
    assert.deepEqual(responseBody, {
      success: true,
      text: "Recycle clean bottles.",
    });
  } finally {
    globalThis.fetch = originalFetch;
    WasteCategory.find = originalFind;
    if (originalApiKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = originalApiKey;
    if (originalModel === undefined) delete process.env.GEMINI_MODEL;
    else process.env.GEMINI_MODEL = originalModel;
  }
});
