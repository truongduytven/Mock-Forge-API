import { temporary, session } from "../scripts/temporary";
import { files, pending, run, verify } from "../scripts/history";
import { target } from "../scripts/env";
import {
  cpSync,
  mkdtempSync,
  rmSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import assert from "node:assert/strict";
import { demo } from "../src/lib/demo";
import { randomUUID } from "node:crypto";
async function main() {
  process.env.DB_TARGET = "development";
  process.env.DATABASE_URL_DIRECT = "postgres://localhost/mockforge_test";
  process.env.EXPECTED_DB_NAME = "wrong";
  process.env.EXPECTED_DB_HOST = "localhost";
  assert.throws(() => target("migrate"));
  process.env.EXPECTED_DB_NAME = "mockforge_test";
  process.env.EXPECTED_DB_HOST = "other";
  assert.throws(() => target("migrate"));
  process.env.EXPECTED_DB_HOST = "localhost";
  process.env.DB_TARGET = "production";
  for (const action of ["migrate", "production", "seed"])
    assert.throws(() => target(action));
  await temporary(async (url) => {
    const dir = mkdtempSync(".test-sql-");
    try {
      cpSync("drizzle", dir, { recursive: true });
      const journal = dir + "/meta/_journal.json",
        meta = JSON.parse(readFileSync(journal, "utf8"));
      const final = meta.entries.at(-1);
      const multiple = meta.entries.length > 1;
      if (multiple) {
        meta.entries.pop();
        writeFileSync(journal, JSON.stringify(meta));
        rmSync(dir + "/" + final.tag + ".sql");
        rmSync(dir + "/meta/" + final.tag.slice(0, 4) + "_snapshot.json");
      }
      await session(url, async (c) => {
        assert.equal((await pending(c, dir)).length, meta.entries.length);
        await Promise.all([
          run(c, dir),
          session(url, (other) => run(other, dir)),
        ]);
        const p = { ...demo(), id: randomUUID(), version: 1 };
        await c.query(
          "insert into projects(id,slug,version,data) values ($1,$2,1,$3)",
          [p.id, p.slug, p],
        );
        const snapshot = async () => ({
          rows: (await c.query("select * from projects")).rows,
          history: (
            await c.query(
              "select * from drizzle.__drizzle_migrations order by id",
            )
          ).rows,
        });
        const before = await snapshot();
        assert.equal(before.history.length, meta.entries.length);
        await run(c, dir);
        assert.deepEqual(await snapshot(), before);
        function append(tag: string, sql: string) {
          const last = meta.entries.at(-1);
          meta.entries.push({
            ...last,
            when: last.when + 1,
            idx: last.idx + 1,
            tag,
          });
          writeFileSync(journal, JSON.stringify(meta));
          writeFileSync(dir + "/" + tag + ".sql", sql);
        }
        if (multiple) {
          cpSync("drizzle", dir, { recursive: true });
        } else
          append(
            "test_upgrade",
            "alter table projects add column migration_test integer default 7;",
          );
        await run(c, dir);
        const after = await snapshot();
        assert.deepEqual(
          after.rows.map((x) => x.data),
          before.rows.map((x) => x.data),
        );
        assert.equal(after.history.length, before.history.length + 1);
        append(
          "test_fail",
          "create table should_rollback(id integer);\n--> statement-breakpoint\nselect 1 / 0;",
        );
        await assert.rejects(run(c, dir));
        assert.deepEqual(await snapshot(), after);
        assert.equal(
          (await c.query("select to_regclass('should_rollback') as t")).rows[0]
            .t,
          null,
        );
        assert.equal((await pending(c, dir)).length, 1);
        await verify(c);
        assert.ok(files().length);
      });
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });
  console.log(
    "OK · target, DB trống, hai runner, fixture, chạy lại, nâng cấp, rollback",
  );
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
