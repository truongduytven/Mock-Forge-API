import { Faker, vi, en } from "@faker-js/faker";
import { randomInt, randomUUID } from "node:crypto";
import { get, limit, authorize, crud, log } from "../db/store";
import {
  type Project,
  type Trace,
  type Env,
  types,
  noBody,
  demand,
  Fault,
  json,
  safeTree,
} from "./model";
import { match, choose, render } from "./engine";
export async function readText(req: Request, max: number) {
  demand(
    Number(req.headers.get("content-length") || 0) <= max,
    "Payload quá lớn",
    413,
  );
  if (!req.body) return "";
  const reader = req.body.getReader(),
    chunks: Uint8Array[] = [];
  let n = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    n += value.length;
    demand(n <= max, "Payload quá lớn", 413);
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}
export function errorInfo(e: unknown) {
  if (e instanceof Fault) return e;
  const code = (e as { cause?: { code?: string } })?.cause?.code;
  if (code === "23505") return new Fault("Slug, ID hoặc route bị trùng", 409);
  if (code === "23503")
    return new Fault("Dữ liệu tham chiếu không còn hợp lệ", 409);
  console.error("MockForge", code ?? "Lỗi xử lý nội bộ");
  return new Fault(
    "Không thể xử lý. Kiểm tra kết nối PostgreSQL và migration.",
    500,
  );
}
function redact(value: unknown, e: Env): unknown {
  if (Array.isArray(value)) return value.map((x) => redact(x, e));
  if (typeof value === "string") return value.replace(/mf_[\w-]{43}/g, "***");
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value).map(([k, v]) => [
      k,
      /authorization|cookie|token|password|secret|api.?key|x-mock-key/i.test(
        k,
      ) || e.secret.some((n) => n.toLowerCase() === k.toLowerCase())
        ? "***"
        : redact(v, e),
    ]),
  );
}
function excerpt(raw: string, e: Env) {
  if (!raw) return "";
  try {
    return JSON.stringify(redact(json(raw), e)).slice(0, 2048);
  } catch {
    return "[Đã ẩn nội dung thô]";
  }
}
export function fake(seed: number | null) {
  const f = new Faker({ locale: [vi, en] });
  if (seed !== null) f.seed(seed);
  return {
    uuid: () => (seed === null ? randomUUID() : f.string.uuid()),
    now: () => new Date().toISOString(),
    "faker.name": () => f.person.fullName(),
    "faker.email": () => f.internet.exampleEmail(),
    "faker.city": () => f.location.city(),
    "faker.number": () => f.number.int(100000),
  };
}
export function generate(sample: unknown, n: number) {
  demand(
    sample &&
      typeof sample === "object" &&
      Number.isInteger(n) &&
      n > 0 &&
      n <= 200,
    "Cần mẫu và số lượng 1–200",
  );
  const list = Array.isArray(sample) ? sample : [sample];
  demand(list.length, "Danh sách trống");
  demand(JSON.stringify(sample).length * n < 500000, "Mẫu quá lớn");
  const f = fake(null);
  return Array.from({ length: n }, (_, i) => {
    const row = list[i % list.length];
    demand(Object.keys(row ?? {}).length <= 100, "Tối đa 100 field mỗi mẫu");
    demand(
      row && typeof row === "object" && !Array.isArray(row),
      "Cần mẫu object",
    );
    const v = Object.fromEntries(
      Object.entries(row).map(([k, x]) => [
        k,
        typeof x === "number"
          ? f["faker.number"]()
          : typeof x !== "string"
            ? x
            : /mail/i.test(k)
              ? f["faker.email"]()
              : /city/i.test(k)
                ? f["faker.city"]()
                : f["faker.name"](),
      ]),
    );
    return { ...v, id: String(i + 1) };
  });
}
export async function execute(req: Request, draft?: Project) {
  const start = Date.now(),
    url = new URL(req.url),
    method = req.method;
  const [, prefix, ps, es, ...segments] = url.pathname.split("/");
  const headers = new Headers({
    "Cache-Control": "no-store",
    "Content-Security-Policy":
      "default-src 'none'; sandbox; frame-ancestors 'none'; base-uri 'none'",
    "X-Content-Type-Options": "nosniff",
    Vary: "Origin",
    "Content-Type": "application/json; charset=utf-8",
  });
  let p: Project | undefined,
    e: Env | undefined,
    path = "/",
    status = 200,
    raw = "",
    trace: Trace = {
      source: "HTTP",
      slug: "",
      name: "",
      route: "",
      reason: [],
    };
  try {
    demand(prefix === "mock" && ps && es, "URL mock không hợp lệ", 404);
    if (!draft) await limit("mock", 1200);
    p = draft ?? (await get(ps, true));
    demand(p && p.slug === ps, "Không tìm thấy project", 404);
    e = p.envs.find((x) => x.slug === es);
    demand(e, "Không tìm thấy môi trường", 404);
    const origin = req.headers.get("origin");
    if (origin && e.origins.includes(origin))
      headers.set("Access-Control-Allow-Origin", origin);
    demand(url.href.length <= 4096, "URL quá dài", 414);
    try {
      path = "/" + segments.map(decodeURIComponent).join("/");
    } catch {
      throw new Fault("Path không hợp lệ");
    }
    demand(!path.includes("\0"), "Path không hợp lệ");
    const matches = match(p.routes, path);
    demand(matches.length, "Không có path này", 404);
    const allow = [...new Set(matches.map((m) => m.route.method))];
    const preflight =
      method === "OPTIONS" && req.headers.has("access-control-request-method");
    if (preflight) {
      const requested = (
        req.headers.get("access-control-request-headers") || ""
      )
        .split(",")
        .map((k) => k.trim().toLowerCase())
        .filter(Boolean);
      const allowed = e.allowed.map((k) => k.toLowerCase());
      demand(
        headers.has("Access-Control-Allow-Origin") &&
          allow.some(
            (m) => m === req.headers.get("access-control-request-method"),
          ) &&
          requested.every((k) => allowed.includes(k)),
        "CORS không cho phép request này",
        403,
      );
      headers.append(
        "Vary",
        "Access-Control-Request-Headers, Access-Control-Request-Method",
      );
      headers.set("Access-Control-Allow-Methods", allow.join(", "));
      headers.set("Access-Control-Allow-Headers", e.allowed.join(", "));
      status = 204;
      trace.source = "CORS";
    } else {
      const hit = matches.find((m) => m.route.method === method);
      if (!hit) {
        headers.set("Allow", allow.join(", "));
        throw new Fault("Method không được hỗ trợ", 405);
      }
      const { route: r, params } = hit;
      trace.route = r.id;
      await authorize(p, r, req.headers.get("x-mock-key"));
      const bodyText = await readText(req, 131072);
      const body = bodyText
        ? /json/i.test(req.headers.get("content-type") || "") || r.resource
          ? json(bodyText)
          : bodyText
        : undefined;
      const h = Object.fromEntries(req.headers);
      for (const k of ["x-mock-key", "cookie", "proxy-authorization"])
        delete h[k];
      const query = Object.fromEntries(url.searchParams);
      safeTree(query);
      const ctx = { headers: h, body, query, params, env: e.vars };
      const choice = choose(r.configs[e.id], ctx, () => randomInt(10000));
      trace = choice.trace;
      trace.route = r.id;
      if (e.capture) {
        const selected = Object.fromEntries(
          Object.entries(h).filter(
            ([k]) =>
              e!.allowed.some((a) => a.toLowerCase() === k) &&
              k !== "authorization",
          ),
        );
        const request = {
          params,
          query,
          headers: selected,
          body: excerpt(bodyText, e),
        };
        if (JSON.stringify(request).length <= 6000)
          trace.request = redact(request, e) as typeof request;
      }
      const x = choice.scenario;
      if (x) {
        status = x.status;
        if (types[x.format])
          headers.set("Content-Type", types[x.format] + "; charset=utf-8");
        else headers.delete("Content-Type");
        for (const item of x.headers)
          if (item.on) headers.set(item.key, item.value);
        if (!noBody(method, status))
          raw = x.template
            ? render(x, ctx, fake(x.seed))
            : x.format === "empty"
              ? ""
              : x.body;
        const delay = randomInt(x.min, x.max + 1);
        if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
      } else {
        const result = await crud(
          p.id,
          e,
          r,
          params.id,
          body,
          query,
          !!draft,
          p.version,
        );
        status = result.status;
        raw = JSON.stringify(result.value);
      }
    }
  } catch (error) {
    const f = errorInfo(error);
    status = f.status;
    raw = JSON.stringify({ error: f.message });
    trace.reason.push(f.message);
    headers.set("Content-Type", "application/json; charset=utf-8");
  }
  if (noBody(method, status)) raw = "";
  const ms = Date.now() - start;
  if (e && p && !draft) {
    if (e.capture) trace.response = excerpt(raw, e);
    const id = await log({
      pid: p.id,
      eid: e.id,
      method,
      path: trace.route
        ? p.routes.find((x) => x.id === trace.route)!.path
        : "/",
      status,
      ms,
      version: p.version,
      detail: trace,
    }).catch(() => null);
    if (id) headers.set("X-Mock-Log", String(id));
  }
  return { status, headers, raw, trace, ms, version: p?.version };
}
