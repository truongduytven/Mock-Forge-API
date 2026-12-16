import { config } from "dotenv";
import { Client } from "pg";
config({ path: [".env.local", ".env"], quiet: true });
export function required(k: string) {
  const v = process.env[k];
  if (!v) throw Error("Thiếu " + k);
  return v;
}
export function testURL() {
  const u = new URL(required("TEST_DATABASE_URL"));
  if (
    !/^postgres(ql)?:$/.test(u.protocol) ||
    u.search ||
    !/^\/[a-zA-Z0-9_]+[_-]test$/.test(u.pathname) ||
    u.hostname.includes("-pooler") ||
    !["localhost", "127.0.0.1", "::1", "[::1]"].includes(u.hostname)
  )
    throw Error("Cần PostgreSQL test cục bộ riêng, tên kết thúc bằng _test");
  return u.href;
}
export function target(action: string) {
  const stage = required("DB_TARGET");
  const test = stage === "test";
  const u = new URL(test ? testURL() : required("DATABASE_URL_DIRECT"));
  const host = test ? u.hostname : required("EXPECTED_DB_HOST");
  const db = test ? u.pathname.slice(1) : required("EXPECTED_DB_NAME");
  if (
    !["test", "development", "preview", "production"].includes(stage) ||
    !/^postgres(ql)?:$/.test(u.protocol) ||
    host !== u.hostname ||
    u.pathname !== "/" + db ||
    host.includes("-pooler") ||
    [...u.searchParams.keys()].some(
      (k) =>
        ![
          "sslmode",
          "channel_binding",
          "connect_timeout",
          "application_name",
        ].includes(k),
    )
  )
    throw Error("Đích direct chưa được duyệt");
  if (
    stage === "production" &&
    (!["production", "status"].includes(action) ||
      !host.endsWith(".neon.tech") ||
      !["require", "verify-full"].includes(u.searchParams.get("sslmode") || ""))
  )
    throw Error("Đích production bị chặn");
  if (
    action === "production" &&
    (stage !== "production" ||
      process.env.GITHUB_REF !== "refs/heads/main" ||
      process.env.GITHUB_ACTIONS !== "true")
  )
    throw Error("Chỉ chạy production qua workflow main");
  if (action === "seed" && !["development", "test"].includes(stage))
    throw Error("Chỉ seed dev/test");
  return { url: u.href, host, db, stage };
}
export async function connect(t: ReturnType<typeof target>) {
  const c = new Client({
    connectionString: t.url,
    enableChannelBinding: true,
    connectionTimeoutMillis: 8000,
    statement_timeout: 60000,
    lock_timeout: 10000,
  });
  await c.connect();
  try {
    if ((await c.query("SELECT current_database() AS db")).rows[0].db !== t.db)
      throw Error("Tên database thực tế không khớp");
    return c;
  } catch (e) {
    await c.end();
    throw e;
  }
}
