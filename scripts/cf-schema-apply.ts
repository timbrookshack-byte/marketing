/**
 * Writes the schema and applies it to D1, in one step.
 *
 * `cf:schema` only wrote the .sql file and left a second, hand-typed wrangler
 * command in the instructions. That is one command too many: the schema
 * reached the file and never reached the database, and the failure did not
 * show up until something tried to read a table that was not there.
 *
 * Every statement is CREATE TABLE / CREATE INDEX IF NOT EXISTS, so this can be
 * run as often as wanted and does nothing where the table already exists. It
 * cannot add a column to a table that exists -- the CREATE is skipped and the
 * column never appears -- which is what cf:migrate is for. Run this first and
 * migrations second: a brand new table arrives complete, and an old one then
 * gets the columns it is missing.
 *
 *   npm run cf:schema:apply            apply to the remote database
 *   npm run cf:schema:apply -- --local apply to the local wrangler simulator
 */
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { schemaStatements } from "../src/lib/sql/schema";
import { runWrangler } from "./wrangler";

const DATABASE = "marketing360";
const local = process.argv.includes("--local");
const target = local ? "--local" : "--remote";

const statements = schemaStatements();

/*
 * A temporary directory rather than the project root: the file is an
 * intermediate, and one left in the working tree is one more thing that can go
 * stale or get committed. Written from Node and not a shell redirect because
 * PowerShell 5.1 writes `>` output as UTF-16 with a byte-order mark, which
 * wrangler cannot parse as SQL.
 */
const file = path.join(mkdtempSync(path.join(tmpdir(), "d1-schema-")), "schema.sql");
writeFileSync(file, `${statements.join("\n\n")}\n`, "utf8");

console.log(`Applying ${statements.length} statements to ${DATABASE} (${target})\n`);

const result = runWrangler(["d1", "execute", DATABASE, target, "--yes", `--file=${file}`], {
  encoding: "utf8",
});

if (result.status !== 0) {
  const output = `${result.stdout ?? ""}${result.stderr ?? ""}`;
  console.error("The schema was not applied.\n");
  console.error(output.trim().split("\n").slice(-15).join("\n"));
  process.exit(1);
}

console.log(`Schema applied. ${statements.length} statements, all idempotent.`);
