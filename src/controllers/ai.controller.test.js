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

test("chat gives a safe, actionable message when Gemini rejects API access", async () => {
  const originalFetch = globalThis.fetch;
  const originalFind = WasteCategory.find;
  const originalApiKey = process.env.GEMINI_API_KEY;
  const originalLog = console.error;
  let responseStatus;
  let responseBody;

  try {
    process.env.GEMINI_API_KEY = "test-key";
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
    globalThis.fetch = async () =>
      new Response(
        JSON.stringify({
          error: {
            code: 403,
            status: "PERMISSION_DENIED",
            message: "Sensitive provider details must stay server-side.",
          },
        }),
        { status: 403, headers: { "content-type": "application/json" } },
      );
    console.error = () => {};

    const response = {
      json(body) {
        responseBody = body;
      },
      status(status) {
        responseStatus = status;
        return this;
      },
    };

    await chat(
      { body: { messages: [{ role: "user", text: "Hi" }] } },
      response,
      (error) => {
        throw error;
      },
    );

    assert.equal(responseStatus, 502);
    assert.deepEqual(responseBody, {
      success: false,
      message:
        "Gemini API access is denied. Check the server API key and Google AI API access.",
    });
  } finally {
    globalThis.fetch = originalFetch;
    WasteCategory.find = originalFind;
    console.error = originalLog;
    if (originalApiKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = originalApiKey;
  }
});

test("chat retries Gemini once after a service-unavailable response", async () => {
  const originalFetch = globalThis.fetch;
  const originalFind = WasteCategory.find;
  const originalApiKey = process.env.GEMINI_API_KEY;
  const originalWarn = console.warn;
  let attempts = 0;
  let responseBody;

  try {
    process.env.GEMINI_API_KEY = "test-key";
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
    globalThis.fetch = async () => {
      attempts += 1;
      if (attempts === 1) return new Response(null, { status: 503 });
      return new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: "Hello!" }] } }],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    };
    console.warn = () => {};

    const response = {
      json(body) {
        responseBody = body;
      },
      status(status) {
        throw new Error(`Expected success, got HTTP ${status}`);
      },
    };

    await chat(
      { body: { messages: [{ role: "user", text: "Say hello." }] } },
      response,
      (error) => {
        throw error;
      },
    );

    assert.equal(attempts, 2);
    assert.deepEqual(responseBody, { success: true, text: "Hello!" });
  } finally {
    globalThis.fetch = originalFetch;
    WasteCategory.find = originalFind;
    console.warn = originalWarn;
    if (originalApiKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = originalApiKey;
  }
});
