/**
 * A throwaway database for a test run.
 *
 * The database-backed tests called installSqlite() directly, which gave them
 * the development database -- the one with real connections and real campaigns
 * in it. Two consequences, both bad. They left fixtures behind, so a fake
 * "Meta Ads" connection and a campaign called Toowoomba Sofas became permanent
 * residents of the dev data. And because the fixtures were inserted with fixed
 * ids, the second run hit a UNIQUE constraint on connections.id and the suite
 * died before asserting anything -- a test that passes exactly once is not a
 * test.
 *
 * Each run now gets its own file in the system temporary directory, created
 * empty and migrated from scratch. Fixtures cannot collide with a previous
 * run because there was no previous run, and nothing a test writes can reach
 * the data someone is developing against.
 */
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { installSqlite } from "../src/lib/sql/node";

export function useTemporaryDatabase(label: string): string {
  const file = path.join(mkdtempSync(path.join(tmpdir(), `${label}-`)), "test.db");
  // Read when the driver opens the connection, so it has to be set first.
  process.env.DATABASE_PATH = file;
  installSqlite();
  return file;
}
