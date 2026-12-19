import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { extract } from "../client/src/lib/api.ts";
import { tinyGraph } from "./helpers.ts";

type Reply = Response | Error;

function replay(t: TestContext, replies: Reply[]) {
  const requests: { url: string; body: BodyInit | null | undefined }[] = [];
  t.mock.method(globalThis, "setTimeout", (callback: () => void) => queueMicrotask(callback));
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    const reply = replies[requests.length];
    requests.push({ url, body: init.body });
    if (reply instanceof Error) throw reply;
    return reply;
  });
  return requests;
}

for (const status of [400, 410, 429, 500, 503]) {
  test(`extraction preserves the server message on ${status} without resubmitting`, async (t) => {
    const requests = replay(t, [Response.json({ error: "Specific failure" }, { status })]);
    await assert.rejects(extract({ text: "Notes" }), /Specific failure/);
    assert.equal(requests.length, 1);
  });
}

for (const body of ["", "null", "<html>oops</html>", '{"graph":']) {
  test(`extraction reports incomplete response for ${JSON.stringify(body)}`, async (t) => {
    replay(t, [new Response(body)]);
    await assert.rejects(extract({ text: "Notes" }), /incomplete/);
  });
}

test("pending resets consecutive failures and polls send only the original ticket", async (t) => {
  const interruptions = () => [
    new TypeError("offline"),
    new Response(null, { status: 504 }),
    new Response(null, { status: 502 }),
  ];
  const requests = replay(t, [
    ...interruptions(),
    Response.json({ pending: true }, { status: 202 }),
    ...interruptions(),
    Response.json({ graph: tinyGraph() }),
  ]);
  assert.deepEqual(await extract({ text: "Notes", files: [new File(["abc"], "notes.txt")] }), tinyGraph());
  assert.equal(requests.length, 8);
  const [first, ...polls] = requests;
  assert.equal(first.url, "/api/extract");
  assert.ok(first.body instanceof FormData);
  const ticket = first.body.get("ticket");
  assert.ok(ticket);
  for (const poll of polls) {
    assert.equal(poll.url, "/api/extract/result");
    assert.deepEqual(JSON.parse(String(poll.body)), { ticket });
  }
});

test("four consecutive network failures stop polling", async (t) => {
  const requests = replay(t, Array(4).fill(new TypeError("offline")));
  await assert.rejects(extract({ text: "Notes" }), /Could not retrieve/);
  assert.equal(requests.length, 4);
});

test("pending results cannot extend the five minute deadline", async (t) => {
  let now = 0;
  t.mock.method(Date, "now", () => now);
  const requests = replay(t, [new Response(null, { status: 202 })]);
  const result = extract({ text: "Notes" });
  now = 300_000;
  await assert.rejects(result, /Could not retrieve/);
  assert.equal(requests.length, 1);
});

for (const body of [{}, { pending: true }, { graph: null }, { graph: { title: "Incomplete" } }]) {
  test(`rejects a successful HTTP response with invalid map data ${JSON.stringify(body)}`, async (t) => {
    replay(t, [Response.json(body)]);
    await assert.rejects(extract({ text: "Notes" }), /invalid map/);
  });
}

test("a recovered map must pass the same graph validation as a direct result", async (t) => {
  const graph = tinyGraph();
  graph.edges[0].target = "missing";
  replay(t, [new Response(null, { status: 504 }), Response.json({ graph })]);
  await assert.rejects(extract({ text: "Notes" }), /invalid map/);
});
