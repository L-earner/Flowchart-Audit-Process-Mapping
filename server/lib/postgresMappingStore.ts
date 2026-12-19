import postgres from "postgres";
import type { MappingResult } from "./mappingStore.ts";

/** Shared recovery for deployments whose workers have independent disks. */
export function createPostgresMappingStore(url: string) {
  const sql = postgres(url, { max: 3, connect_timeout: 5, onnotice: () => {} });
  let ready: Promise<void> | undefined;
  function initialize() {
    return ready ??= sql.begin(async (tx) => {
      // Concurrent cold starts must not race to create the same table.
      await tx`SELECT pg_advisory_xact_lock(74268139)`;
      await tx`CREATE TABLE IF NOT EXISTS mapping_jobs (
        ticket TEXT PRIMARY KEY, owner TEXT NOT NULL, result TEXT, expires TIMESTAMPTZ NOT NULL
      )`;
    }).catch((err) => {
      ready = undefined;
      throw err;
    });
  }

  return {
    async reserve(ticket: string) {
      await initialize();
      return sql.begin(async (tx) => {
        await tx`LOCK TABLE mapping_jobs IN SHARE ROW EXCLUSIVE MODE`;
        await tx`DELETE FROM mapping_jobs WHERE expires <= now()`;
        const rows = await tx`SELECT ticket FROM mapping_jobs`;
        if (rows.some((row) => row.ticket === ticket)) return "duplicate";
        if (rows.length >= 64) return "busy";
        const owner = crypto.randomUUID();
        await tx`INSERT INTO mapping_jobs (ticket, owner, expires)
          VALUES (${ticket}, ${owner}, now() + interval '5 minutes')`;
        return owner;
      });
    },
    async finish(ticket: string, owner: string, result: MappingResult) {
      await initialize();
      await sql`UPDATE mapping_jobs SET result = ${JSON.stringify(result)}, expires = now() + interval '30 seconds'
        WHERE ticket = ${ticket} AND owner = ${owner} AND result IS NULL AND expires > now()`;
    },
    async read(ticket: string): Promise<MappingResult | "pending" | undefined> {
      await initialize();
      const [row] = await sql`SELECT result FROM mapping_jobs WHERE ticket = ${ticket} AND expires > now()`;
      if (!row) return undefined;
      return row.result === null ? "pending" : JSON.parse(row.result);
    },
    async purgeExpired() {
      await initialize();
      await sql`DELETE FROM mapping_jobs WHERE expires <= now()`;
    },
    close: () => sql.end(),
  };
}
