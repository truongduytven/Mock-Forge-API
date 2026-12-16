import { readMigrationFiles } from "drizzle-orm/migrator";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { drizzle } from "drizzle-orm/node-postgres";
import type { Client } from "pg";
import { readdirSync, readFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";

export function files(dir = "drizzle") {
  const entries: { tag: string; idx: number; when: number }[] = JSON.parse(
    readFileSync(dir + "/meta/_journal.json", "utf8"),
  ).entries;
  const migrations = readMigrationFiles({ migrationsFolder: dir });
  if (
    !entries.length ||
    readdirSync(dir).filter((x) => x.endsWith(".sql")).length !== entries.length
  )
    throw Error("Lịch sử SQL không đầy đủ");
  return migrations.map((m, i) => {
    const e = entries[i];
    if (
      e.idx !== i ||
      e.when !== m.folderMillis ||
      (i && e.when <= entries[i - 1].when)
    )
      throw Error("Thứ tự migration không hợp lệ");
    return { ...m, name: e.tag };
  });
}
export async function pending(c: Client, dir = "drizzle") {
  const all = files(dir);
  const exists = (
    await c.query(
      "select to_regclass('drizzle.__drizzle_migrations') as history",
    )
  ).rows[0].history;
  const log = exists
    ? (
        await c.query(
          "select hash,created_at from drizzle.__drizzle_migrations order by id",
        )
      ).rows
    : [];
  log.forEach((x, i) => {
    if (x.hash !== all[i]?.hash || Number(x.created_at) !== all[i].folderMillis)
      throw Error("Hash hoặc thứ tự migration đã thay đổi");
  });
  return all.slice(log.length).map((x) => x.name);
}
export async function verify(c: Client, dir = "drizzle") {
  const snap = JSON.parse(
    readFileSync(
      dir +
        "/meta/" +
        readdirSync(dir + "/meta")
          .filter((x) => x.endsWith("_snapshot.json"))
          .sort()
          .at(-1),
      "utf8",
    ),
  );
  const { rows } = await c.query(
    `select relname t,attname n,attnotnull nn,format_type(atttypid,atttypmod) typ from pg_attribute join pg_class on pg_class.oid=attrelid where attnum>0 and not attisdropped and relnamespace='public'::regnamespace`,
  );
  const objects = await c.query(
    `select tablename t,indexname n from pg_indexes where schemaname='public' union all select relname,conname from pg_constraint join pg_class on conrelid=pg_class.oid where relnamespace='public'::regnamespace`,
  );
  for (const table of Object.values(snap.tables) as {
    name: string;
    columns: Record<
      string,
      { notNull: boolean; type: string; primaryKey: boolean }
    >;
    indexes: object;
    checkConstraints: object;
    foreignKeys: object;
    uniqueConstraints: object;
    compositePrimaryKeys: object;
  }[]) {
    for (const [n, col] of Object.entries(table.columns)) {
      const type = col.type
        .replace("varchar", "character varying")
        .replace("bigserial", "bigint");
      if (
        !rows.some(
          (x) =>
            x.t === table.name &&
            x.n === n &&
            x.nn === col.notNull &&
            x.typ === type,
        )
      )
        throw Error("Sai cột " + table.name + "." + n);
      if (
        col.primaryKey &&
        !objects.rows.some(
          (x) => x.t === table.name && x.n === table.name + "_pkey",
        )
      )
        throw Error("Thiếu khóa chính " + table.name);
    }
    for (const n of Object.keys({
      ...table.indexes,
      ...table.checkConstraints,
      ...table.foreignKeys,
      ...table.uniqueConstraints,
      ...table.compositePrimaryKeys,
    }))
      if (
        !objects.rows.some((x) => x.t === table.name && x.n === n.slice(0, 63))
      )
        throw Error("Thiếu index hoặc ràng buộc " + n);
  }
}
export async function run(c: Client, dir = "drizzle") {
  const deadline = Date.now() + 30000;
  while (
    !(await c.query("select pg_try_advisory_lock(603421021) ok")).rows[0].ok
  ) {
    if (Date.now() > deadline) throw Error("Hết thời gian chờ migration");
    await sleep(200);
  }
  try {
    const names = await pending(c, dir);
    console.log("Chờ áp dụng", names);
    if (names.length) await migrate(drizzle(c), { migrationsFolder: dir });
    if ((await pending(c, dir)).length)
      throw Error("Còn migration chưa áp dụng");
    await verify(c, dir);
  } finally {
    await c.query("select pg_advisory_unlock(603421021)");
  }
}
