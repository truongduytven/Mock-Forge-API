import { z } from "zod";
export const methods = [
  "GET",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
  "HEAD",
  "OPTIONS",
] as const;
export const operators = [
  "=",
  "≠",
  "chứa",
  "bắt đầu",
  ">",
  "<",
  "tồn tại",
  "thiếu",
  "null",
  "rỗng",
] as const;
export const sources = ["body", "query", "params", "headers"] as const;
export const modes = {
  rules: "Theo điều kiện",
  random: "Ngẫu nhiên",
  mixed: "Kết hợp",
};
export const types = {
  json: "application/json",
  text: "text/plain",
  xml: "application/xml",
  empty: "",
};
export const statuses: Record<number, string> = {
  200: "OK",
  201: "Created",
  202: "Accepted",
  204: "No Content",
  205: "Reset Content",
  304: "Not Modified",
  400: "Bad Request",
  401: "Unauthorized",
  403: "Forbidden",
  404: "Not Found",
  405: "Method Not Allowed",
  409: "Conflict",
  413: "Content Too Large",
  422: "Unprocessable Content",
  429: "Too Many Requests",
  500: "Internal Server Error",
  502: "Bad Gateway",
  503: "Service Unavailable",
  504: "Gateway Timeout",
};
export const presets = [
  200, 201, 202, 204, 400, 401, 403, 404, 409, 422, 429, 500, 502, 503, 504,
];
export function label(n: number) {
  return (
    n +
    " " +
    (statuses[n] ||
      ["", "", "Thành công", "Chuyển hướng", "Lỗi client", "Lỗi server"][
        Math.floor(n / 100)
      ] ||
      "HTTP")
  );
}
export const noBody = (method: string, status: number) =>
  method === "HEAD" || [204, 205, 304].includes(status);
const name = z.string().trim().min(1).max(100);
const slug = z
  .string()
  .max(60)
  .regex(
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
    "Slug chỉ gồm chữ thường, số và dấu gạch nối",
  );
const unit = z.int().min(0).max(10000);
const dict = z.record(z.string(), z.unknown());
const condition = z.object({
  source: z.enum(sources),
  key: name,
  op: z.enum(operators),
  value: z.string().max(1024),
  typed: z.boolean(),
});
const header = z.object({
  key: z.string().min(1).max(100),
  value: z.string().max(1024),
  on: z.boolean(),
});
export const scenario = z.object({
  id: z.uuid(),
  name,
  slug,
  on: z.boolean(),
  status: z.int().min(200).max(599),
  format: z.enum(["json", "text", "xml", "empty"]),
  body: z.string().max(131072),
  headers: z.array(header).max(30),
  min: unit,
  max: unit,
  template: z.boolean(),
  defaults: dict,
  seed: z.int().nullable(),
  weight: unit,
  rule: z.boolean(),
  all: z.boolean(),
  conditions: z.array(condition).max(30),
});
export const config = z.object({
  cases: z.array(scenario).max(50),
  mode: z.enum(["rules", "random", "mixed"]),
  pin: z.string(),
  fallback: z.string(),
  override: z.boolean(),
  group: z.boolean(),
  crudWeight: unit,
});
const sample = z.object({
  params: dict,
  query: dict,
  headers: z.record(z.string(), z.string()),
  body: z.string(),
});
export const route = z.object({
  id: z.uuid(),
  method: z.enum(methods),
  path: z.string().max(512),
  folder: z.string().max(80),
  policy: z.enum(["inherit", "public", "api_key"]),
  resource: z.string(),
  configs: z.record(z.uuid(), config),
  sample,
});
export const environment = z.object({
  id: z.uuid(),
  slug,
  name,
  vars: dict,
  origins: z.array(z.string()).max(50),
  allowed: z.array(name).max(50),
  secret: z.array(name).max(50),
  capture: z.boolean(),
  datasets: z.record(z.uuid(), z.array(dict).max(200)),
});
export const projectSchema = z.object({
  id: z.uuid(),
  slug,
  name,
  version: z.int().nonnegative(),
  policy: z.enum(["public", "api_key"]),
  envs: z.array(environment).min(1).max(12),
  routes: z.array(route).max(200),
});
export type Project = z.infer<typeof projectSchema>;
export type Env = z.infer<typeof environment>;
export type Route = z.infer<typeof route>;
export type Config = z.infer<typeof config>;
export type Scenario = z.infer<typeof scenario>;
export type Condition = z.infer<typeof condition>;
export type Sample = z.infer<typeof sample>;
export type Dict = Record<string, unknown>;
export type KeyInfo = {
  id: string;
  prefix: string;
  route: string | null;
  created: string;
  revoked: string | null;
};
export type Trace = {
  source: string;
  reason: string[];
  slug: string;
  name: string;
  route: string;
  request?: Sample;
  response?: string;
};
export type Log = {
  id: number;
  at: string;
  version: number;
  method: string;
  path: string;
  status: number;
  ms: number;
  detail: Trace;
};
export function uid(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  // Trình duyệt dùng IP LAN qua HTTP vẫn có getRandomValues.
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 15) | 64;
  b[8] = (b[8] & 63) | 128;
  return Array.from(
    b,
    (v, i) =>
      ([4, 6, 8, 10].includes(i) ? "-" : "") + v.toString(16).padStart(2, "0"),
  ).join("");
}
export const blankSample = (): Sample => ({
  params: {},
  query: {},
  headers: {},
  body: "",
});
export function makeEnv(slug = "dev"): Env {
  return {
    id: uid(),
    slug,
    name: slug.toUpperCase(),
    vars: {},
    origins: [],
    allowed: [
      "Content-Type",
      "Authorization",
      "X-Mock-Key",
      "X-Mock-Scenario",
      "X-Demo-Mode",
    ],
    secret: [],
    capture: false,
    datasets: {},
  };
}
export function makeProject(slug = "sandbox"): Project {
  return {
    id: uid(),
    name: slug === "sandbox" ? "Sandbox" : slug,
    slug,
    version: 0,
    policy: "public",
    envs: [makeEnv()],
    routes: [],
  };
}
export function makeCase(
  name = "Thành công",
  slug = "success",
  status = 200,
  body: unknown = {},
): Scenario {
  return {
    id: uid(),
    name,
    slug,
    on: true,
    status,
    format: "json",
    body: JSON.stringify(body, null, 2),
    headers: [],
    min: 0,
    max: 0,
    template: false,
    defaults: {},
    seed: null,
    weight: 0,
    rule: true,
    all: true,
    conditions: [],
  };
}
export function makeConfig(crud = false): Config {
  const c = makeCase();
  c.weight = 10000;
  return {
    cases: crud ? [] : [c],
    mode: "rules",
    pin: "",
    fallback: crud ? "crud" : c.id,
    override: false,
    group: false,
    crudWeight: 0,
  };
}
export function makeRoute(
  p: Project,
  path = "",
  method: Route["method"] = "GET",
  resource = "",
): Route {
  return {
    id: uid(),
    path,
    method,
    folder: "",
    policy: "inherit",
    resource,
    sample: blankSample(),
    configs: Object.fromEntries(
      p.envs.map((e) => [e.id, makeConfig(!!resource)]),
    ),
  };
}
export function addResource(p: Project, path: string, rows: Dict[]) {
  const rid = uid();
  const data = rows.map((row, i) => ({ ...row, id: row.id ?? String(i + 1) }));
  for (const env of p.envs) env.datasets[rid] = structuredClone(data);
  for (const [method, item] of [
    ["GET", false],
    ["GET", true],
    ["POST", false],
    ["PUT", true],
    ["PATCH", true],
    ["DELETE", true],
  ] as const) {
    const r = makeRoute(p, normalize(path) + (item ? "/:id" : ""), method, rid);
    r.folder = path.slice(1);
    if (item) r.sample.params = { id: data[0]?.id ?? 1 };
    if (["POST", "PUT", "PATCH"].includes(method))
      r.sample.body = JSON.stringify({ ...data[0], id: undefined }, null, 2);
    p.routes.push(r);
  }
}
export const normalize = (path: string) => path.replace(/\/+$/, "") || "/";
export const pattern = (path: string) =>
  normalize(path).replace(/\/:[^/]+/g, "/:");
export const randomEnabled = (c: Config) =>
  c.mode === "random" || (c.mode === "mixed" && c.group);
export const total = (c: Config) =>
  c.cases.reduce((s, x) => s + x.weight, c.crudWeight);
export const blocked = (key: string) =>
  /(?:^|[.[\]])(?:prototype|constructor|__proto__)(?:$|[.[\]])/i.test(key);
export class Fault extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}
export function demand(
  value: unknown,
  message: string,
  status = 400,
): asserts value {
  if (!value) throw new Fault(message, status);
}
export function safeTree(value: unknown, depth = 0) {
  demand(depth < 32, "Dữ liệu lồng quá sâu");
  if (typeof value === "string")
    demand(!value.includes("\0"), "Chuỗi chứa ký tự NUL");
  if (value && typeof value === "object")
    for (const [k, v] of Object.entries(value)) {
      demand(!blocked(k) && !k.includes("\0"), "Khóa dữ liệu không an toàn");
      safeTree(v, depth + 1);
    }
}
export function json(text: string) {
  try {
    const value: unknown = JSON.parse(text);
    safeTree(value);
    return value;
  } catch (e) {
    if (e instanceof Fault) throw e;
    throw new Fault("JSON không hợp lệ");
  }
}
export const token = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/;
export function validHeader(key: string, value: string) {
  demand(
    token.test(key) && !/[\x00-\x1f\x7f-\uffff]/.test(value),
    "Header không hợp lệ, chỉ dùng ASCII và không xuống dòng",
  );
  demand(
    !/^(access-control-|x-middleware-|x-nextjs-|x-vercel-|x-mock-|proxy-|content-(length|encoding|security-policy|disposition)|connection$|keep-alive$|transfer-encoding$|trailer$|upgrade$|te$|set-cookie|cookie$|host$|cache-control$|vary$|x-content-type-options$|service-worker-|clear-site-data|refresh$|location$|link$|www-authenticate$|strict-transport-security|alt-svc|report-to|nel$|cross-origin-|authorization$)/i.test(
      key,
    ),
    "Header " + key + " do hệ thống quản lý hoặc không an toàn",
  );
  if (key.toLowerCase() === "content-type")
    demand(
      /^(application\/(?:[a-z0-9.-]+\+)?(?:json|xml)|text\/(plain|xml|csv)|application\/octet-stream)(;\s*charset=utf-8)?$/i.test(
        value,
      ),
      "Content-Type chỉ cho phép JSON, text, CSV, XML hoặc octet-stream",
    );
}
export function checkConfig(c: Config, r: Pick<Route, "method" | "resource">) {
  const ids = new Set(c.cases.filter((x) => x.on).map((x) => x.id));
  if (r.resource) ids.add("crud");
  demand(
    ids.has(c.fallback) && (!c.pin || ids.has(c.pin)),
    "Cần đổi fallback hoặc bỏ ghim trước khi tắt, xóa kịch bản",
  );
  demand(
    !r.resource || c.fallback === "crud",
    "CRUD cần fallback thực thi dữ liệu",
  );
  demand(
    c.cases.every((x) => x.slug !== "crud"),
    "Slug crud dành cho hệ thống",
  );
  demand(!c.crudWeight || r.resource, "Tỷ lệ CRUD không hợp lệ");
  demand(
    new Set(c.cases.map((x) => x.id)).size === c.cases.length &&
      new Set(c.cases.map((x) => x.slug)).size === c.cases.length,
    "Slug hoặc ID kịch bản bị trùng",
  );
  if (randomEnabled(c)) demand(total(c) === 10000, "Tổng tỷ lệ phải đúng 100%");
  for (const x of c.cases) {
    demand(x.min <= x.max, "Delay tối thiểu phải nhỏ hơn hoặc bằng tối đa");
    demand(x.on || !x.weight, "Đưa tỷ lệ về 0 trước khi tắt kịch bản");
    if (x.format === "json" && !noBody(r.method, x.status)) json(x.body);
    for (const h of x.headers) validHeader(h.key, h.value);
    for (const t of x.conditions) {
      demand(
        !blocked(t.key) &&
          !(t.source === "headers" && t.key.toLowerCase() === "x-mock-key"),
        "Không cho phép đọc trường này",
      );
      if (t.typed && operators.indexOf(t.op) < 6) json(t.value);
    }
  }
}
export function checkStorage(value: unknown) {
  const text = JSON.stringify(value);
  demand(
    !/mf_[\w-]{43}/.test(text),
    "Không lưu khóa mock trong cấu hình. Dùng ô khóa tạm trong khung thử.",
  );
  demand(
    new TextEncoder().encode(text).length <= 750000,
    "Project vượt 750 KB",
  );
}
export function validate(input: unknown) {
  safeTree(input);
  const parsed = projectSchema.safeParse(input);
  if (!parsed.success) {
    const i = parsed.error.issues[0];
    const help: Record<string, string> = {
      status: "HTTP status phải là số nguyên từ 200 đến 599.",
      min: "Delay phải từ 0 đến 10.000 ms.",
      max: "Delay phải từ 0 đến 10.000 ms.",
      weight: "Tỷ lệ phải từ 0 đến 100%.",
      name: "Tên không được trống hoặc quá 100 ký tự.",
      key: "Hãy nhập tên header hoặc trường điều kiện.",
      slug: "Slug cần chữ thường, số hoặc dấu gạch nối (tối đa 60 ký tự).",
    };
    const k = String(i.path.at(-1));
    if (Object.hasOwn(help, k)) throw new Fault(help[k]);
    throw new Fault(
      "Kiểm tra " +
        i.path.join(".") +
        " · " +
        (i.message.startsWith("Slug")
          ? i.message
          : "Giá trị thiếu, sai định dạng hoặc vượt giới hạn"),
    );
  }
  const p = parsed.data;
  checkStorage(p);
  const seen = new Set<string>();
  const unique = (key: string) => {
    demand(!seen.has(key), "Cấu hình trùng " + key);
    seen.add(key);
  };
  for (const rid of new Set(p.routes.map((r) => r.resource).filter(Boolean))) {
    const routes = p.routes.filter((r) => r.resource === rid);
    const path = routes.find((r) => r.method === "POST")?.path;
    demand(
      path &&
        /^\/[a-zA-Z0-9_-]+$/.test(path) &&
        routes.length === 6 &&
        ["GET", "POST"].every((m) =>
          routes.some((r) => r.method === m && r.path === path),
        ) &&
        ["GET", "PUT", "PATCH", "DELETE"].every((m) =>
          routes.some((r) => r.method === m && r.path === path + "/:id"),
        ),
      "Resource cần đủ 6 route chuẩn, dùng thao tác đổi path cả nhóm.",
    );
  }
  for (const e of p.envs) {
    unique(e.id);
    unique("môi trường " + e.slug);
    for (const origin of e.origins) {
      let valid = false;
      try {
        valid =
          /^https?:\/\//.test(origin) && new URL(origin).origin === origin;
      } catch {}
      demand(valid, "Origin cần dạng https://example.com, không có path");
    }
    demand(
      e.allowed.every((h) => token.test(h)),
      "Tên header CORS không hợp lệ",
    );
    for (const [rid, rows] of Object.entries(e.datasets)) {
      demand(
        p.routes.some((r) => r.resource === rid),
        "Dataset thiếu endpoint",
      );
      const keys = new Set<string>();
      for (const row of rows) {
        demand(
          new TextEncoder().encode(JSON.stringify(row)).length <= 16384,
          "Bản ghi mẫu tối đa 16 KB",
        );
        demand(
          validId(row.id) && !keys.has(String(row.id)),
          "ID trùng hoặc không hợp lệ",
        );
        keys.add(String(row.id));
      }
    }
  }
  for (const r of p.routes) {
    demand(r.path, "Hãy nhập path cho endpoint");
    r.path = normalize(r.path);
    demand(
      /^\/(?:([a-zA-Z0-9._~-]+|:[a-zA-Z_]\w*)(?:\/(?:[a-zA-Z0-9._~-]+|:[a-zA-Z_]\w*))*)?$/.test(
        r.path,
      ) &&
        !r.path
          .split("/")
          .some((s) => [".", ".."].includes(s) || blocked(s.replace(/^:/, ""))),
      "Path cần bắt đầu bằng / và dùng đoạn tĩnh hoặc :id",
    );
    const names = r.path.match(/:\w+/g) || [];
    demand(names.length === new Set(names).size, "Tên param bị trùng");
    unique(r.id);
    unique(r.method + " " + pattern(r.path));
    demand(
      Object.entries(r.sample.headers).every(
        ([k, v]) => token.test(k) && !/[\r\n]/.test(v),
      ),
      "Header mẫu không hợp lệ",
    );
    demand(
      !Object.keys(r.sample.headers).some((k) =>
        /^(x-mock-key|cookie|authorization)$/i.test(k),
      ),
      "Không lưu header chứa bí mật",
    );
    demand(
      Object.keys(r.configs).length === p.envs.length,
      "Thừa cấu hình môi trường",
    );
    for (const e of p.envs) {
      demand(
        r.configs[e.id] && (!r.resource || e.datasets[r.resource]),
        "Thiếu cấu hình hoặc dataset",
      );
      checkConfig(r.configs[e.id], r);
    }
  }
  return p;
}
export function validId(id: unknown) {
  return (
    (typeof id === "string" || Number.isSafeInteger(id)) &&
    /^[a-zA-Z0-9_-]{1,120}$/.test(String(id))
  );
}
