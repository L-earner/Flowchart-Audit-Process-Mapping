import type Database from "better-sqlite3";
import type { ProcessGraph } from "@shared/processGraph.ts";

export type MappingResult = { graph: ProcessGraph } | { error: string };

export function createMappingStore(db: Database.Database) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS mapping_jobs (
      ticket TEXT PRIMARY KEY,
      owner TEXT NOT NULL,
      result TEXT,
      expires INTEGER NOT NULL
    )
  `);
  const purge = db.prepare("DELETE FROM mapping_jobs WHERE expires <= ?");
  const lookup = db.prepare("SELECT result FROM mapping_jobs WHERE ticket = ? AND expires > ?");
  const count = db.prepare("SELECT COUNT(*) FROM mapping_jobs").pluck();
  const insert = db.prepare("INSERT INTO mapping_jobs (ticket, owner, expires) VALUES (?, ?, ?)");
  const complete = db.prepare(`
    UPDATE mapping_jobs SET result = ?, expires = ?
    WHERE ticket = ? AND owner = ? AND result IS NULL AND expires > ?
  `);

  // Serialize admission across workers, including the capacity check.
  const reserve = db.transaction((ticket: string) => {
    const now = Date.now();
    purge.run(now);
    if (lookup.get(ticket, now)) return "duplicate";
    if (Number(count.get()) >= 64) return "busy";
    const owner = crypto.randomUUID();
    insert.run(ticket, owner, now + 300_000);
    return owner;
  });

  return {
    reserve: reserve.immediate,
    finish(ticket: string, owner: string, result: MappingResult) {
      // A late completion must never overwrite a reused ticket.
      const now = Date.now();
      complete.run(JSON.stringify(result), now + 30_000, ticket, owner, now);
    },
    read(ticket: string): MappingResult | "pending" | undefined {
      const row = lookup.get(ticket, Date.now()) as { result: string | null } | undefined;
      if (!row) return undefined;
      return row.result === null ? "pending" : JSON.parse(row.result);
    },
    purgeExpired() {
      purge.run(Date.now());
    },
  };
}
