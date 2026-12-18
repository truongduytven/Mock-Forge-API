import {
  projectDiff,
  mergeConfig,
  mergeProject,
  parseUpdate,
} from "../src/lib/updates";
import { describe, it, expect } from "vitest";
import { createRequire } from "node:module";
import { demo } from "../src/lib/demo";
import {
  choose,
  testCondition,
  render,
  match,
  type Context,
} from "../src/lib/engine";
import {
  validate,
  makeCase,
  makeProject,
  makeRoute,
  type Condition,
} from "../src/lib/model";
import { parseTransfer, archive, collection } from "../src/lib/transfer";
const requireModule = createRequire(import.meta.url);
const ctx: Context = {
  params: { id: "5" },
  query: {},
  headers: {},
  body: { items: [{ sku: false }], zero: 0, nil: null, str: "" },
  env: {},
};
function quotes() {
  const p = demo();
  return p.routes[1].configs[p.envs[0].id];
}
describe("Chọn kịch bản", () => {
  it.each([
    [0, 200],
    [7999, 200],
    [8000, 422],
    [9499, 422],
    [9500, 503],
    [9999, 503],
  ])("mốc %i", (n, status) =>
    expect(choose(quotes(), ctx, () => n).scenario?.status).toBe(status),
  );
  it("không chọn 0, rule trước random", () => {
    const c = quotes();
    c.cases[0].weight = 0;
    c.cases[2].weight = 8500;
    expect(choose(c, ctx, () => 0).scenario?.status).toBe(422);
    c.mode = "mixed";
    c.group = true;
    c.cases[1].conditions = [
      { source: "body", op: "thiếu", key: "policyNo", value: "", typed: false },
    ];
    expect(choose(c, ctx, () => 9999).scenario?.status).toBe(422);
  });
  it.each([7900, 8100])("chặn sai tổng %i", (n) => {
    const p = demo();
    p.routes[1].configs[p.envs[0].id].cases[0].weight = n;
    expect(() => validate(p)).toThrow(/100%/);
  });
  it("giữ kiểu, kiểm tra phần tử và thiếu", () => {
    const test = (
      key: string,
      op: Condition["op"],
      value = "",
      typed = false,
    ) => testCondition({ key, op, source: "body", value, typed }, ctx);
    expect(test("items[0].sku", "=", "false", true)).toBe(true);
    expect(test("items[0].sku", "=", "false")).toBe(false);
    expect(test("zero", "rỗng")).toBe(false);
    expect(test("str", "rỗng")).toBe(true);
    expect(test("nil", "null")).toBe(true);
    expect(test("nil", "thiếu")).toBe(false);
    expect(test("x", "thiếu")).toBe(true);
  });
  it("template bảo toàn kiểu và chặn truy cập không an toàn", () => {
    const s = makeCase("A", "a", 200, [
      "{{body.zero}}",
      "{{body.nil}}",
      "{{body.items[0].sku}}",
      "Mã {{params.id}}",
    ]);
    s.template = true;
    expect(JSON.parse(render(s, ctx, {}))).toEqual([0, null, false, "Mã 5"]);
    for (const k of [
      "body.constructor",
      "headers.x-mock-key",
      "env.DB_PASSWORD",
    ]) {
      s.body = JSON.stringify("{{" + k + "}}");
      expect(() => render(s, ctx, {})).toThrow();
    }
  });
  it("route tĩnh và xung đột", () => {
    const p = makeProject();
    p.routes = [makeRoute(p, "/x/:id"), makeRoute(p, "/x/me")];
    expect(match(p.routes, "/x/me/")[0].route.path).toBe("/x/me");
    p.routes.push(makeRoute(p, "/x/:name"));
    expect(() => validate(p)).toThrow(/trùng/);
  });
  it.each([
    "Set-Cookie",
    "Content-Length",
    "Connection",
    "Access-Control-Allow-Origin",
    "X-Middleware-Rewrite",
    "Content-Type",
    "X-Bad",
  ])("chặn %s", (key) => {
    const p = demo();
    p.routes[0].configs[p.envs[0].id].cases[0].headers = [
      { key, value: key === "X-Bad" ? "A\nB" : "text/html", on: true },
    ];
    expect(() => validate(p)).toThrow();
  });
});
describe("Trao đổi dữ liệu", () => {
  it("OpenAPI chỉ thêm endpoint mới, giữ bản nháp và dữ liệu cũ", () => {
    const p = demo();
    const draft = makeRoute(p);
    draft.sample.body = "draft";
    p.routes.push(draft);
    const snapshot = structuredClone(p);
    const spec = JSON.stringify({
      openapi: "3.0.0",
      paths: {
        "/claims": { post: { responses: { 503: { description: "changed" } } } },
        "/new": { get: { responses: { 200: { description: "OK" } } } },
      },
    });
    const imported = parseTransfer(spec, p);
    expect(imported.blocked).toBe(false);
    expect(imported.project.routes.slice(0, -1)).toEqual(snapshot.routes);
    expect(imported.project.routes.at(-1)?.path).toBe("/new");
    expect(imported.project.envs).toEqual(snapshot.envs);
    expect(p).toEqual(snapshot);
    const again = parseTransfer(spec, imported.project);
    expect(again.blocked).toBe(true);
    expect(again.project).toEqual(imported.project);
  });
  it("MockForge qua hai lượt", () => {
    const p = demo(),
      q = parseTransfer(archive(p), p).project,
      r = parseTransfer(archive(q), q).project;
    expect(new Set([p.id, q.id, r.id]).size).toBe(3);
    expect(q.slug).not.toBe(p.slug);
    expect(q.routes[0].id).not.toBe(p.routes[0].id);
    expect(r.routes[0].configs[r.envs[0].id]).toEqual(
      p.routes[0].configs[p.envs[0].id],
    );
    expect(r.routes[1].configs[r.envs[1].id]).toEqual(
      p.routes[1].configs[p.envs[1].id],
    );
  });
  it("parser chính thức đọc từng request", () => {
    const p = demo(),
      { postman, files } = collection(p, p.envs[0], "http://localhost");
    const { Collection } = requireModule("postman-collection"),
      { bruToJsonV2, bruToEnvJsonV2 } = requireModule("@usebruno/lang");
    const parsed = new Collection(postman);
    expect(parsed.items.count()).toBe(p.routes.length);
    expect(parsed.items.idx(0).request.url.toString()).toContain(
      "{{baseUrl}}/claims",
    );
    for (const [name, raw] of Object.entries(files)) {
      if (name.startsWith("environments/"))
        expect(JSON.stringify(bruToEnvJsonV2(raw))).toContain("baseUrl");
      else if (name.endsWith(".bru"))
        expect(bruToJsonV2(raw).http.url).toContain("{{baseUrl}}");
    }
  });
  it("OpenAPI + Swagger, không tải URL", () => {
    const spec = {
      openapi: "3.1.0",
      paths: {
        "/a/{id}": {
          get: {
            parameters: [{ in: "path", name: "id", example: 2 }],
            responses: {
              "200": { content: { "application/json": { example: false } } },
            },
          },
        },
      },
    };
    const p = parseTransfer(JSON.stringify(spec), makeProject()).project;
    expect(p.routes[0].path).toBe("/a/:id");
    expect(p.routes[0].configs[p.envs[0].id].cases[0].body).toBe("false");
    expect(
      parseTransfer(
        'swagger: "2.0"\npaths:\n  /a:\n    get:\n      responses:\n        201:\n          schema: { type: integer }',
        makeProject(),
      ).notes.join(),
    ).toContain("schema");
    expect(() =>
      parseTransfer(
        "openapi: 3.0.0\npaths: { /a: { $ref: https://example.com } }",
        p,
      ),
    ).toThrow();
  });
});

describe("Lưu từng phần", () => {
  it("chỉ gửi status khi body lớn và thứ tự khóa đã đổi", () => {
    const p = demo(),
      env = p.envs[0].id;
    p.routes[0].configs[env].cases[0].body = JSON.stringify("a".repeat(100000));
    const next = validate(p);
    expect(projectDiff(p, next)).toBeUndefined();
    const item = next.routes[0].configs[env].cases[0];
    item.status = 418;
    const change = projectDiff(p, next)!;
    expect(change.action).toBe("updateConfig");
    const patch = parseUpdate(change.action, change.patch);
    if ("configs" in patch) throw Error("Sai loại");
    expect(patch.cases).toEqual([{ id: item.id, fields: { status: 418 } }]);
    expect(mergeConfig(p.routes[0].configs[env], patch)).toEqual(
      next.routes[0].configs[env],
    );
  });
  it("thêm, xóa, đổi thứ tự và giữ nguyên các môi trường khác", () => {
    const p = demo(),
      next = structuredClone(p);
    next.routes.push(makeRoute(next, "/new"));
    next.routes.reverse();
    const env = next.envs.pop()!;
    next.routes.forEach((r) => delete r.configs[env.id]);
    const c = next.routes.at(-1)!.configs[next.envs[0].id];
    c.cases.reverse();
    c.cases.push(makeCase("Mới", "new"));
    const delta = projectDiff(p, next)!;
    const patch = parseUpdate(
      delta.action,
      JSON.parse(JSON.stringify(delta.patch)),
    );
    if (!("configs" in patch)) throw Error("Sai loại");
    expect(validate(mergeProject(p, patch))).toEqual(validate(next));
  });
});
