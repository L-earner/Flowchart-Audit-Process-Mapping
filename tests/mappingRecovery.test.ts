import assert from "node:assert/strict";
import { test } from "node:test";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { extract } from "../client/src/lib/api.ts";
import { tinyGraph } from "./helpers.ts";

process.env.DB_PATH = ":memory:";
delete process.env.MAPPING_DATABASE_URL;
delete process.env.DEMO_MODE;
const { createApp } = await import("../server/app.ts");

async function listen(server: Server) {
  server.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

test("gateway error after submission recovers the same map without a second model call", async (t) => {
  let calls = 0;
  const fake = createServer((req, res) => {
    calls++;
    req.resume();
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({
      candidates: [{ content: { role: "model", parts: [{ text: JSON.stringify(tinyGraph()) }] }, finishReason: "STOP" }],
    }));
  });
  const app = createServer(createApp({ serveClient: false }));
  t.after(() => {
    app.close();
    fake.close();
  });
  process.env.GEMINI_API_KEY = "test-key";
  process.env.GEMINI_BASE_URL = await listen(fake);
  const base = await listen(app);
  const original = globalThis.fetch;
  let submits = 0;
  t.mock.method(globalThis, "fetch", async (url: RequestInfo | URL, init?: RequestInit) => {
    if (url === "/api/extract") {
      submits++;
      const result = await original(base + url, init);
      assert.equal(result.status, 200);
      await result.text();
      return new Response("Bad gateway", { status: 502 });
    }
    if (url === "/api/extract/result") return original(base + url, init);
    return original(url, init);
  });
  const recovered = await extract({ text: "A clerk performs a task.", model: "gemini-3.8-flash" });
  assert.equal(recovered.title, "Tiny");
  assert.equal(calls, 1);
  assert.equal(submits, 1);
});

test("result lookup fails clearly for an expired or unknown ticket", async (t) => {
  t.mock.method(globalThis, "fetch", async () => Response.json({ error: "Please submit again." }, { status: 410 }));
  await assert.rejects(extract({ text: "Walkthrough" }), /Please submit again/);
});
