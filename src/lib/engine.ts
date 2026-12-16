import {
  blocked,
  type Config,
  type Condition,
  type Dict,
  demand,
  Fault,
  json,
  normalize,
  type Route,
  type Scenario,
  type Trace,
  randomEnabled,
} from "./model";
export function match(routes: Route[], path: string) {
  const parts = normalize(path).split("/");
  return routes
    .flatMap((route) => {
      const seg = route.path.split("/"),
        params: Record<string, string> = Object.create(null);
      if (seg.length !== parts.length) return [];
      for (let i = 0; i < parts.length; i++) {
        if (seg[i].startsWith(":")) {
          if (!parts[i]) return [];
          params[seg[i].slice(1)] = parts[i];
        } else if (seg[i] !== parts[i]) return [];
      }
      return [
        {
          route,
          params,
          rank: seg.map((s) => (s.startsWith(":") ? "0" : "1")).join(""),
        },
      ];
    })
    .sort((a, b) => b.rank.localeCompare(a.rank));
}
export function read(object: unknown, path: string): unknown {
  if (blocked(path)) throw new Fault("Không được truy cập prototype");
  let value = object;
  for (const k of path.replace(/\[(\d+)\]/g, ".$1").split(".")) {
    if (!value || typeof value !== "object" || !Object.hasOwn(value, k))
      return undefined;
    value = (value as Dict)[k];
  }
  return value;
}
export type Context = {
  body: unknown;
  query: Dict;
  params: Dict;
  headers: Record<string, string>;
  env: Dict;
};
export function testCondition(t: Condition, ctx: Context) {
  const key = t.source === "headers" ? t.key.toLowerCase() : t.key;
  if (t.source === "headers" && key === "x-mock-key") return false;
  let v = read(ctx[t.source], key);
  if (t.op === "thiếu") return v === undefined;
  if (t.op === "tồn tại") return v !== undefined;
  if (t.op === "null") return v === null;
  if (t.op === "rỗng") return v === "";
  if (v === undefined) return false;
  const expected = t.typed ? json(t.value) : t.value;
  if (t.typed && t.source !== "body" && typeof v === "string") {
    try {
      v = json(v);
    } catch {
      return false;
    }
  }
  switch (t.op) {
    case "=":
      return v === expected;
    case "≠":
      return v !== expected;
    case "chứa":
      return (
        typeof v === "string" &&
        typeof expected === "string" &&
        v.includes(expected)
      );
    case "bắt đầu":
      return (
        typeof v === "string" &&
        typeof expected === "string" &&
        v.startsWith(expected)
      );
    case ">":
    case "<":
      if (
        (typeof v === "number" && typeof expected === "number") ||
        (typeof v === "string" && typeof expected === "string")
      )
        return t.op === ">" ? v > expected : v < expected;
  }
  return false;
}
export function choose(c: Config, ctx: Context, rng: () => number) {
  const reason: string[] = [];
  const pick = (id: string, source: string) => {
    const scenario = c.cases.find((x) => x.id === id && x.on);
    demand(id === "crud" || scenario, "Kịch bản không khả dụng");
    return {
      scenario,
      trace: {
        source,
        reason,
        name: scenario?.name ?? "Thực thi CRUD",
        slug: scenario?.slug ?? "crud",
        route: "",
      } as Trace,
    };
  };
  const slug = ctx.headers["x-mock-scenario"];
  if (c.override && slug !== undefined) {
    const x = c.cases.find((x) => x.slug === slug && x.on);
    demand(x, "X-Mock-Scenario không tồn tại hoặc đang tắt");
    return pick(x.id, "Header");
  }
  if (c.pin) return pick(c.pin, "Ghim");
  if (c.mode !== "random") {
    for (const [i, x] of c.cases.entries()) {
      if (!x.on || !x.rule || !x.conditions.length) {
        reason.push(x.name + " · bỏ qua (tắt hoặc không có rule)");
        continue;
      }
      const tests = x.conditions.map((t) => testCondition(t, ctx)),
        hit = x.all ? tests.every(Boolean) : tests.some(Boolean);
      reason.push(
        x.name +
          " · " +
          (hit ? "khớp" : "không khớp") +
          " " +
          tests.filter(Boolean).length +
          "/" +
          tests.length +
          " (" +
          (x.all ? "AND" : "OR") +
          ")",
      );
      if (hit) return pick(x.id, "Rule " + (i + 1));
    }
  }
  if (randomEnabled(c)) {
    const n = rng();
    let start = 0;
    for (const x of [
      ...c.cases,
      { id: "crud", weight: c.crudWeight, on: true },
    ]) {
      if (!x.on) continue;
      if (n < start + x.weight)
        return pick(x.id, "Ngẫu nhiên " + start + "–" + (start + x.weight - 1));
      start += x.weight;
    }
  }
  return pick(c.fallback, c.fallback === "crud" ? "CRUD" : "Fallback");
}
export function render(
  s: Scenario,
  ctx: Context,
  dynamic: Record<string, () => unknown>,
) {
  if (s.format === "empty") return "";
  if (!s.template) return s.body;
  let budget = 512000;
  function get(path: string) {
    demand(
      !blocked(path) && !/^headers\.x-mock-key/i.test(path),
      "Không được đọc biến này",
    );
    if (path.startsWith("headers.")) path = path.toLowerCase();
    const v = Object.hasOwn(dynamic, path) ? dynamic[path]() : read(ctx, path);
    const value =
      v === undefined && Object.hasOwn(s.defaults, path) ? s.defaults[path] : v;
    demand(value !== undefined, "Thiếu biến template " + path, 422);
    budget -= JSON.stringify(value).length;
    demand(budget >= 0, "Template vượt dung lượng", 413);
    return value;
  }
  const token = /\{\{\s*([\w.[\]-]+)\s*\}\}/g;
  function expand(v: unknown): unknown {
    if (Array.isArray(v)) return v.map(expand);
    if (v && typeof v === "object")
      return Object.fromEntries(
        Object.entries(v).map(([k, x]) => [k, expand(x)]),
      );
    if (typeof v !== "string") return v;
    const full = /^\{\{\s*([\w.[\]-]+)\s*\}\}$/.exec(v);
    if (full && s.format === "json") return get(full[1]);
    return v.replace(token, (_, p) => {
      const x = get(p);
      return typeof x === "string" ? x : JSON.stringify(x);
    });
  }
  return s.format === "json"
    ? JSON.stringify(expand(json(s.body)))
    : String(expand(s.body));
}
