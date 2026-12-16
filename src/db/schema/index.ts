import {
  type AnyPgColumn,
  pgTable,
  uuid,
  varchar,
  text,
  jsonb,
  timestamp,
  integer,
  bigserial,
  primaryKey,
  unique,
  check,
  index,
  foreignKey,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import type { Project } from "../../lib/model";

const time = (name: string) =>
  timestamp(name, { withTimezone: true }).notNull().defaultNow();
const id = () => uuid("id").primaryKey().defaultRandom();
const pid = () =>
  uuid("project_id")
    .notNull()
    .references(() => projects.id, { onDelete: "cascade" });
const slug = () => varchar("slug", { length: 60 }).notNull();
export const projects = pgTable(
  "projects",
  {
    id: id(),
    slug: slug().unique(),
    version: integer().notNull(),
    data: jsonb().$type<Project>().notNull(),
    created: time("created_at"),
    updated: time("updated_at"),
  },
  (t) => [
    check(
      "valid_project",
      sql`${t.version}>0 AND ${t.data}->>'slug'=${t.slug} AND ${t.data}->>'id'=${t.id}::text AND jsonb_typeof(${t.data}->'routes')='array' AND jsonb_array_length(${t.data}->'envs')>0`,
    ),
    check(
      "scenario_bounds",
      sql`NOT jsonb_path_exists(${t.data}, '$.routes[*].configs.*.cases[*] ? (@.status < 200 || @.status > 599 || @.min < 0 || @.max > 10000 || @.min > @.max || @.weight < 0 || @.weight > 10000)')`,
    ),
  ],
);
export const environments = pgTable(
  "environments",
  { id: id(), pid: pid(), slug: slug(), created: time("created_at") },
  (t) => [unique().on(t.pid, t.id), unique().on(t.pid, t.slug)],
);
export const endpoints = pgTable(
  "endpoints",
  {
    id: id(),
    pid: pid(),
    method: text().notNull(),
    pattern: text().notNull(),
    created: time("created_at"),
  },
  (t) => [
    unique().on(t.pid, t.id),
    unique().on(t.pid, t.method, t.pattern),
    check(
      "known_method",
      sql`${t.method} in ('GET','POST','PUT','PATCH','DELETE','HEAD','OPTIONS')`,
    ),
  ],
);
const env = () => uuid("env_id").notNull();
const envLink = (t: { pid: AnyPgColumn; eid: AnyPgColumn }) =>
  foreignKey({
    columns: [t.pid, t.eid],
    foreignColumns: [environments.pid, environments.id],
  }).onDelete("cascade");
export const resources = pgTable(
  "resources",
  {
    pid: pid(),
    eid: env(),
    rid: uuid("resource_id").notNull(),
    fixtures: jsonb().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.pid, t.eid, t.rid] }),
    envLink(t),
    check("fixture_limit", sql`jsonb_array_length(${t.fixtures})<=200`),
  ],
);
export const records = pgTable(
  "resource_records",
  {
    pid: pid(),
    eid: env(),
    rid: uuid("resource_id").notNull(),
    key: varchar({ length: 120 }).notNull(),
    body: jsonb().$type<Record<string, unknown>>().notNull(),
    created: time("created_at"),
  },
  (t) => [
    primaryKey({ columns: [t.pid, t.eid, t.rid, t.key] }),
    foreignKey({
      columns: [t.pid, t.eid, t.rid],
      foreignColumns: [resources.pid, resources.eid, resources.rid],
    }).onDelete("cascade"),
    check("record_id", sql`${t.body} ? 'id' AND ${t.body}->>'id'=${t.key}`),
  ],
);
export const keys = pgTable(
  "mock_api_keys",
  {
    id: id(),
    pid: pid(),
    route: uuid("endpoint_id"),
    prefix: text().notNull(),
    digest: text().notNull().unique(),
    created: time("created_at"),
    revoked: timestamp("revoked_at", { withTimezone: true }),
  },
  (t) => [
    foreignKey({
      columns: [t.pid, t.route],
      foreignColumns: [endpoints.pid, endpoints.id],
    }).onDelete("cascade"),
    index().on(t.pid, t.route),
  ],
);
export const logs = pgTable(
  "request_logs",
  {
    id: bigserial({ mode: "number" }).primaryKey(),
    pid: pid(),
    eid: env(),
    at: time("created_at"),
    method: text().notNull(),
    path: text().notNull(),
    status: integer().notNull(),
    ms: integer().notNull(),
    version: integer().notNull(),
    detail: jsonb().notNull(),
  },
  (t) => [
    envLink(t),
    index().on(t.eid, t.at.desc(), t.id.desc()),
    index().on(t.eid, t.id.desc()),
    check("log_status", sql`${t.status} between 200 and 599`),
  ],
);
export const revisions = pgTable(
  "config_revisions",
  {
    pid: pid(),
    version: integer().notNull(),
    data: jsonb().$type<Project>().notNull(),
    at: time("created_at"),
  },
  (t) => [primaryKey({ columns: [t.pid, t.version] })],
);
export const counters = pgTable(
  "usage_counters",
  {
    bucket: text().notNull(),
    minute: integer().notNull(),
    count: integer().notNull(),
  },
  (t) => [primaryKey({ columns: [t.bucket, t.minute] }), index().on(t.minute)],
);
