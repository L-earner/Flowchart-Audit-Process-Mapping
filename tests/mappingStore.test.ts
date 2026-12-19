import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { createMappingStore } from "../server/lib/mappingStore.ts";
import { tinyGraph } from "./helpers.ts";

test("workers share reservations and completed maps survive a database restart", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "mapping-test-"));
  const file = join(dir, "jobs.db");
  const connections: Database.Database[] = [];
  t.after(() => {
    for (const db of connections) if (db.open) db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  function connect() {
    const db = new Database(file);
    connections.push(db);
    return createMappingStore(db);
  }
  const first = connect();
  const second = connect();
  const ticket = crypto.randomUUID();
  const owner = first.reserve(ticket);
  assert.equal(second.reserve(ticket), "duplicate");
  assert.equal(second.read(ticket), "pending");
  first.finish(ticket, owner, { graph: tinyGraph() });
  assert.deepEqual(second.read(ticket), { graph: tinyGraph() });
  for (const db of connections) db.close();
  assert.deepEqual(connect().read(ticket), { graph: tinyGraph() });
});

test("expired reservations cannot overwrite new jobs and completed errors expire", (t) => {
  const db = new Database(":memory:");
  t.after(() => db.close());
  const store = createMappingStore(db);
  let now = 0;
  t.mock.method(Date, "now", () => now);
  const ticket = crypto.randomUUID();
  const old = store.reserve(ticket);
  now += 300_000;
  assert.equal(store.read(ticket), undefined);
  const owner = store.reserve(ticket);
  store.finish(ticket, old, { graph: tinyGraph() });
  assert.equal(store.read(ticket), "pending");
  store.finish(ticket, owner, { error: "Busy" });
  assert.deepEqual(store.read(ticket), { error: "Busy" });
  now += 30_000;
  assert.equal(store.read(ticket), undefined);
  store.purgeExpired();
  assert.equal(db.prepare("SELECT COUNT(*) FROM mapping_jobs").pluck().get(), 0);
});

test("capacity limits new tickets while allowing duplicate lookups", (t) => {
  const db = new Database(":memory:");
  t.after(() => db.close());
  const store = createMappingStore(db);
  for (let i = 0; i < 64; i++) store.reserve(String(i));
  assert.equal(store.reserve("0"), "duplicate");
  assert.equal(store.reserve("64"), "busy");
});
