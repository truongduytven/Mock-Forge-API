import { isDeepStrictEqual } from "node:util";
import {
  type ConfigPatch,
  type ProjectPatch,
  checkedConfig,
  mergeProject,
} from "../lib/updates";
import { Pool } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { and, eq, isNull, desc, sql, lt } from "drizzle-orm";
import { createHash, randomBytes } from "node:crypto";
import {
  projects,
  keys,
  environments,
  endpoints,
  resources,
  records,
  counters,
  revisions,
  logs,
} from "./schema";
import {
  type Project,
  type Config,
  checkStorage,
  type Dict,
  type Route,
  type Env,
  type Log,
  demand,
  pattern,
  validId,
  validate,
} from "../lib/model";

const globalDb = globalThis as typeof globalThis & { mockPool?: Pool };
export function pool() {
  demand(process.env.DATABASE_URL, "Thiếu DATABASE_URL cho MockForge", 503);
  return (globalDb.mockPool ??= new Pool({
    connectionString: process.env.DATABASE_URL,
    enableChannelBinding: true,
    max: 4,
    idleTimeoutMillis: 10000,
    connectionTimeoutMillis: 6000,
    statement_timeout: 8000,
  }));
}
export const db = () => drizzle(pool());
type Tx = Parameters<Parameters<ReturnType<typeof db>["transaction"]>[0]>[0];
export const digest = (key: string) =>
  createHash("sha256").update(key).digest("hex");
export async function limit(bucket: string, max: number) {
  const minute = Math.floor(Date.now() / 60000);
  const [row] = await db()
    .insert(counters)
    .values({ bucket, minute, count: 1 })
    .onConflictDoUpdate({
      target: [counters.bucket, counters.minute],
      set: { count: sql`${counters.count}+1` },
    })
    .returning();
  if (row.count === 1)
    await db()
      .delete(counters)
      .where(lt(counters.minute, minute - 2));
  demand(row.count <= max, "Quá nhiều request, thử lại sau một phút", 429);
}
export async function list() {
  return db()
    .select({
      id: projects.id,
      name: sql<string>`data->>'name'`,
      slug: projects.slug,
      version: projects.version,
    })
    .from(projects)
    .orderBy(desc(projects.updated));
}
export async function get(value: string, bySlug = false) {
  return (
    await db()
      .select({ data: projects.data })
      .from(projects)
      .where(eq(bySlug ? projects.slug : projects.id, value))
  )[0]?.data as Project | undefined;
}
export async function keyList(pid: string) {
  return db()
    .select({
      id: keys.id,
      route: keys.route,
      prefix: keys.prefix,
      created: keys.created,
      revoked: keys.revoked,
    })
    .from(keys)
    .where(eq(keys.pid, pid))
    .orderBy(desc(keys.created));
}
const lockProject = (tx: Tx, pid: string) =>
  tx.select().from(projects).where(eq(projects.id, pid)).for("update");
export async function keyAction(
  pid: string,
  route: string | null,
  id?: string,
) {
  return db().transaction(async (tx) => {
    demand((await lockProject(tx, pid)).length, "Không có project", 404);
    if (id) {
      await tx
        .update(keys)
        .set({ revoked: new Date() })
        .where(and(eq(keys.pid, pid), eq(keys.id, id), isNull(keys.revoked)));
      return {};
    }
    const n = await tx.$count(keys, eq(keys.pid, pid));
    demand(n < 500, "Đã đạt giới hạn khóa");
    const key = "mf_" + randomBytes(32).toString("base64url");
    await tx
      .insert(keys)
      .values({ pid, route, prefix: key.slice(0, 10), digest: digest(key) });
    return { key };
  });
}
export async function authorize(p: Project, r: Route, key: string | null) {
  if ((r.policy === "inherit" ? p.policy : r.policy) === "public") return;
  const valid =
    key &&
    (await db().$count(
      keys,
      and(
        eq(keys.pid, p.id),
        r.policy === "inherit" ? isNull(keys.route) : eq(keys.route, r.id),
        isNull(keys.revoked),
        eq(keys.digest, digest(key)),
      ),
    ));
  demand(valid, "X-Mock-Key bị thiếu, sai hoặc đã thu hồi", 401);
}
const scope = (pid: string, eid: string, rid: string) =>
  and(eq(records.pid, pid), eq(records.eid, eid), eq(records.rid, rid));
const resourceWhere = (pid: string, eid: string, rid: string) =>
  and(eq(resources.pid, pid), eq(resources.eid, eid), eq(resources.rid, rid));
async function populate(
  tx: Tx,
  pid: string,
  eid: string,
  rid: string,
  rows: Dict[],
) {
  if (rows.length)
    await tx
      .insert(records)
      .values(
        rows.map((body) => ({ pid, eid, rid, key: String(body.id), body })),
      );
}
export async function reset(
  pid: string,
  eid: string,
  rid: string,
  version: number,
) {
  await db().transaction(async (tx) => {
    const [obj] = await lockProject(tx, pid);
    demand(obj?.version === version, "Phiên bản đã thay đổi", 409);
    const rows = obj.data.envs.find((e) => e.id === eid)?.datasets[rid];
    demand(rows, "Không có resource", 404);
    await tx
      .select()
      .from(resources)
      .where(resourceWhere(pid, eid, rid))
      .for("update");
    await tx.delete(records).where(scope(pid, eid, rid));
    await populate(tx, pid, eid, rid, rows);
  });
}
export async function createProtected(input: unknown) {
  const issued: Record<string, string> = {};
  const project = await save(input, false, issued);
  return { project, issued };
}
export async function save(
  input: unknown,
  demo = false,
  issueForNew?: Record<string, string>,
) {
  const p = validate(input),
    pid = p.id;
  return db().transaction(async (tx) => {
    if (!p.version) {
      await tx.execute(sql`select pg_advisory_xact_lock(602320)`);
      const [existing] = await tx
        .select()
        .from(projects)
        .where(eq(projects.slug, p.slug));
      if (existing && demo) return existing.data;
      demand(!existing, "Slug project đã được sử dụng", 409);
      demand((await tx.$count(projects)) < 60, "Tối đa 60 project", 413);
    }
    const [obj] = await lockProject(tx, pid);
    const old = obj?.data as Project | undefined;
    demand((old?.version ?? 0) === p.version, conflict, 409);
    return persist(tx, p, old, issueForNew);
  });
}
const conflict = "Đã có người lưu phiên bản khác. Bản nháp vẫn được giữ.";

async function remember(tx: Tx, pid: string, version: number) {
  // Copy the snapshot inside PostgreSQL, without passing the project through Node.
  await tx.execute(sql`insert into config_revisions(project_id,version,data)
    select id,version,data from projects where id=${pid} and version=${version}`);
  await tx
    .delete(revisions)
    .where(and(eq(revisions.pid, pid), lt(revisions.version, version - 4)));
}

export async function update(
  pid: string,
  version: number,
  patch: ProjectPatch | ConfigPatch,
) {
  return db().transaction(async (tx) => {
    if ("configs" in patch) {
      const [obj] = await lockProject(tx, pid);
      demand(obj?.version === version, conflict, 409);
      const p = validate(mergeProject(obj.data, patch));
      await persist(tx, p, obj.data);
      return { id: pid, version: p.version };
    }
    const path = sql`array['routes',${String(patch.index)},'configs',${patch.env}]::text[]`;
    const route = sql`data->'routes'->${patch.index}::int`;
    const [row] = await tx
      .select({
        id: sql<string>`${route}->>'id'`,
        method: sql<Route["method"]>`${route}->>'method'`,
        resource: sql<string>`${route}->>'resource'`,
        config: sql<Config>`data #> ${path}`,
      })
      .from(projects)
      .where(and(eq(projects.id, pid), eq(projects.version, version)))
      .for("update");
    demand(row, conflict, 409);
    demand(
      row.id === patch.route && row.config,
      "Không tìm thấy cấu hình",
      404,
    );
    const next = checkedConfig(row.config, patch, row);
    await remember(tx, pid, version);
    const [saved] = await tx
      .update(projects)
      .set({
        version: version + 1,
        updated: new Date(),
        data: sql`jsonb_set(jsonb_set(data,${path},${JSON.stringify(next)}::jsonb,false),'{version}',to_jsonb(version+1))`,
      })
      .where(and(eq(projects.id, pid), eq(projects.version, version)))
      .returning({
        id: projects.id,
        version: projects.version,
        large: sql<Project | null>`case when octet_length(data::text)>750000 then data end`,
      });
    demand(saved, conflict, 409);
    // jsonb::text includes extra whitespace. Use the exact compact size at the boundary.
    if (saved.large) checkStorage(saved.large);
    return { id: saved.id, version: saved.version };
  });
}

async function persist(
  tx: Tx,
  p: Project,
  old?: Project,
  issueForNew?: Record<string, string>,
) {
  const pid = p.id;
  demand(!issueForNew || !old, "Chỉ cấp khóa khi khởi tạo project");
  const required: (string | null)[] = [];
  if (p.policy === "api_key" && old?.policy !== "api_key") required.push(null);
  for (const r of p.routes)
    if (
      r.policy === "api_key" &&
      old?.routes.find((x) => x.id === r.id)?.policy !== "api_key"
    )
      required.push(r.id);
  if (issueForNew) {
    for (const id of required)
      issueForNew[id ?? "project"] =
        "mf_" + randomBytes(32).toString("base64url");
  } else if (required.length) {
    const active = await tx
      .select({ route: keys.route })
      .from(keys)
      .where(and(eq(keys.pid, pid), isNull(keys.revoked)));
    demand(
      required.every((id) => active.some((k) => k.route === id)),
      "Hãy tạo khóa đang hoạt động cho đúng phạm vi trước khi bật API Key",
    );
  }
  p.version++;
  const values = {
    slug: p.slug,
    data: p,
    version: p.version,
    updated: new Date(),
  };
  if (old) {
    await remember(tx, pid, old.version);
    const written = await tx
      .update(projects)
      .set(values)
      .where(and(eq(projects.id, pid), eq(projects.version, old.version)))
      .returning({ id: projects.id });
    demand(written.length, "Xung đột phiên bản", 409);
  } else await tx.insert(projects).values({ id: pid, ...values });
  // Giữ ID khi đổi tên, kể cả hoán đổi hai slug hoặc hai path.
  for (const e of old?.envs ?? []) {
    const next = p.envs.find((n) => n.id === e.id);
    if (!next) await tx.delete(environments).where(eq(environments.id, e.id));
    else if (next.slug !== e.slug)
      await tx
        .update(environments)
        .set({ slug: "_" + e.id })
        .where(eq(environments.id, e.id));
    for (const rid of Object.keys(e.datasets))
      if (next && !next.datasets[rid])
        await tx.delete(resources).where(resourceWhere(pid, e.id, rid));
  }
  for (const r of old?.routes ?? []) {
    const next = p.routes.find((n) => n.id === r.id);
    if (!next) await tx.delete(endpoints).where(eq(endpoints.id, r.id));
    else if (r.method !== next.method || r.path !== next.path)
      await tx
        .update(endpoints)
        .set({ pattern: "_" + r.id })
        .where(eq(endpoints.id, r.id));
  }
  for (const e of p.envs) {
    const before = old?.envs.find((x) => x.id === e.id);
    if (!before)
      await tx.insert(environments).values({ id: e.id, pid, slug: e.slug });
    else if (e.slug !== before.slug)
      await tx
        .update(environments)
        .set({ slug: e.slug })
        .where(eq(environments.id, e.id));
    for (const [rid, fixtures] of Object.entries(e.datasets)) {
      if (!before?.datasets[rid]) {
        await tx.insert(resources).values({ pid, eid: e.id, rid, fixtures });
        await populate(tx, pid, e.id, rid, fixtures);
      } else if (!isDeepStrictEqual(before.datasets[rid], fixtures))
        await tx
          .update(resources)
          .set({ fixtures })
          .where(resourceWhere(pid, e.id, rid));
    }
  }
  for (const r of p.routes) {
    const before = old?.routes.find((x) => x.id === r.id),
      v = { pattern: pattern(r.path), method: r.method };
    if (!before) await tx.insert(endpoints).values({ id: r.id, pid, ...v });
    else if (before.method !== r.method || before.path !== r.path)
      await tx.update(endpoints).set(v).where(eq(endpoints.id, r.id));
  }
  // Chỉ commit sau khi tất cả phạm vi bắt buộc đã có digest.
  if (issueForNew && Object.keys(issueForNew).length) {
    await tx.insert(keys).values(
      Object.entries(issueForNew).map(([scope, key]) => ({
        pid,
        route: scope === "project" ? null : scope,
        prefix: key.slice(0, 10),
        digest: digest(key),
      })),
    );
  }
  return p;
}
export async function last(pid: string) {
  return (
    await db()
      .select()
      .from(revisions)
      .where(eq(revisions.pid, pid))
      .orderBy(desc(revisions.version))
      .limit(1)
  )[0]?.data;
}
export async function remove(pid: string, version: number) {
  demand(
    (
      await db()
        .delete(projects)
        .where(and(eq(projects.id, pid), eq(projects.version, version)))
        .returning({ id: projects.id })
    ).length,
    "Project đã thay đổi",
    409,
  );
}
export async function log(entry: typeof logs.$inferInsert) {
  return db().transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${entry.eid}))`);
    const [item] = await tx
      .insert(logs)
      .values(entry)
      .returning({ id: logs.id });
    await tx.execute(
      sql`delete from request_logs where env_id=${entry.eid} and id <= (select id from request_logs where env_id=${entry.eid} order by id desc offset 500 limit 1)`,
    );
    return item.id;
  });
}
export async function history(eid: string, cursor: number, clear = false) {
  if (clear) {
    await db().delete(logs).where(eq(logs.eid, eid));
    return [];
  }
  return (await db()
    .select()
    .from(logs)
    .where(and(eq(logs.eid, eid), sql`${logs.id}>${cursor}`))
    .orderBy(desc(logs.id))
    .limit(500)) as unknown as Log[];
}
export async function crud(
  pid: string,
  e: Env,
  r: Route,
  id: string | undefined,
  data: unknown,
  q: Dict,
  draft: boolean,
  version: number,
) {
  const rid = r.resource,
    eid = e.id,
    where = scope(pid, eid, rid);
  return db().transaction(async (tx) => {
    if (!draft && r.method !== "GET") {
      // Cùng thứ tự khóa với save và reset. Chặn ghi vào cấu hình đã bị thay thế.
      const [current] = await lockProject(tx, pid);
      demand(
        current?.version === version,
        "Cấu hình đã thay đổi, vui lòng thử lại",
        409,
      );
    }
    const [resource] = await tx
      .select()
      .from(resources)
      .where(resourceWhere(pid, eid, rid))
      .for("update");
    demand(resource || draft, "Resource không còn tồn tại", 404);
    const rows = resource
      ? (
          await tx
            .select()
            .from(records)
            .where(where)
            .orderBy(records.created, records.key)
        ).map((x) => x.body)
      : e.datasets[rid];
    const row = rows.find((x) => String(x.id) === id);
    if (id !== undefined) demand(row, "Không tìm thấy ID", 404);
    if (r.method === "GET") {
      if (row) return { status: 200, value: row };
      const fields = new Set([
        "id",
        ...Object.keys(e.datasets[rid][0] ?? rows[0] ?? {}),
      ]);
      const page = Number(q.page ?? 1),
        limit = Number(q.limit ?? 20),
        sort = String(q.sort ?? "");
      demand(
        Number.isSafeInteger(page) &&
          page > 0 &&
          Number.isInteger(limit) &&
          limit > 0 &&
          limit <= 100,
        "Page hoặc limit không hợp lệ",
      );
      let result = rows.filter((x) =>
        JSON.stringify(x)
          .toLowerCase()
          .includes(String(q.q ?? "").toLowerCase()),
      );
      for (const [k, v] of Object.entries(q))
        if (!["page", "limit", "q", "sort"].includes(k)) {
          demand(fields.has(k), "Field lọc không hợp lệ");
          result = result.filter((x) => String(x[k]) === v);
        }
      if (sort) {
        const k = sort.replace(/^-/, "");
        demand(fields.has(k), "Field sort không hợp lệ");
        result.sort(
          (a, b) =>
            String(a[k]).localeCompare(String(b[k]), "vi", { numeric: true }) *
            (sort.startsWith("-") ? -1 : 1),
        );
      }
      return {
        status: 200,
        value: result.slice((page - 1) * limit, page * limit),
      };
    }
    const one = and(where, eq(records.key, id ?? ""));
    if (r.method === "DELETE") {
      if (!draft) await tx.delete(records).where(one);
      return { status: 204, value: null };
    }
    demand(
      data && typeof data === "object" && !Array.isArray(data),
      "Body CRUD phải là JSON object",
    );
    const body = data as Dict;
    demand(
      !row || body.id === undefined || body.id === row.id,
      "Không thể đổi ID",
    );
    const value = {
      ...(r.method === "PATCH" ? row : {}),
      ...body,
      id: row?.id ?? body.id ?? crypto.randomUUID(),
    };
    demand(
      validId(value.id) && Buffer.byteLength(JSON.stringify(value)) <= 16384,
      "ID sai hoặc bản ghi vượt 16 KB",
    );
    if (!draft) {
      const [usage] = await tx
        .select({
          bytes: sql<number>`coalesce(sum(octet_length(body::text)),0)`,
        })
        .from(records)
        .where(eq(records.pid, pid));
      demand(
        Number(usage.bytes) + Buffer.byteLength(JSON.stringify(value)) <=
          16 * 1024 * 1024,
        "Project đã đạt giới hạn 16 MB dữ liệu CRUD",
        413,
      );
    }
    if (r.method === "POST") {
      demand(
        !rows.some((x) => String(x.id) === String(value.id)),
        "ID đã tồn tại",
        409,
      );
      demand(rows.length < 500, "Đã đủ 500 bản ghi", 413);
      if (!draft) await populate(tx, pid, eid, rid, [value]);
      return { status: 201, value };
    }
    if (!draft) await tx.update(records).set({ body: value }).where(one);
    return { status: 200, value };
  });
}
