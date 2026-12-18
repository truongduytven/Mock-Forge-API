import { parse } from "yaml";
import { zipSync, strToU8 } from "fflate";
import {
  type Project,
  type Dict,
  type Env,
  type Route,
  makeRoute,
  methods,
  makeCase,
  demand,
  safeTree,
  blocked as unsafeKey,
  validate,
  uid,
  pattern,
  Fault,
} from "./model";
import { base, build } from "./request";

const obj = (v: unknown): Dict =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Dict) : {};
const array = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
function fork(p: Project) {
  const map = new Map(p.envs.map((e) => [e.id, uid()]));
  p.id = uid();
  p.version = 0;
  p.slug =
    p.slug.slice(0, 44).replace(/-+$/, "") + "-copy-" + uid().slice(0, 5);
  for (const e of p.envs) e.id = map.get(e.id)!;
  for (const r of p.routes) {
    r.id = uid();
    r.configs = Object.fromEntries(
      Object.entries(r.configs).map(([id, c]) => [map.get(id)!, c]),
    );
  }
  return p;
}
export function parseTransfer(text: string, current: Project) {
  demand(text.length <= 800000, "File quá lớn");
  const root = obj(parse(text, { maxAliasCount: 0, schema: "core" }));
  safeTree(root);
  const notes: string[] = [];
  if (root.schemaVersion === 1) {
    const p = validate(root.project);
    demand(p.routes.length, "Cần ít nhất một endpoint");
    if (p.policy === "api_key" || p.routes.some((x) => x.policy === "api_key"))
      notes.push(
        "Không nhập khóa. Cần xác nhận cấp khóa riêng cho bản sao khi lưu.",
      );
    return {
      project: fork(p),
      notes: [...notes, "Tạo bản sao với slug mới."],
      blocked: false,
    };
  }
  const legacy = String(root.swagger) === "2.0" || root.swagger === 2;
  demand(
    legacy || String(root.openapi).startsWith("3."),
    "Chỉ hỗ trợ schemaVersion 1, Swagger 2.0 hoặc OpenAPI 3.x",
  );
  notes.push(
    "Duyệt lại trước khi lưu. Chỉ lấy HTTP, param đơn giản và ví dụ JSON đầu tiên. Không nhập security, callbacks, links, server, header phản hồi hoặc ràng buộc schema nâng cao.",
  );
  if (legacy)
    notes.push(
      "Đã chuyển tham số body và responses Swagger 2 sang ví dụ request/response.",
    );
  let budget = 12000;
  function resolve(input: unknown, depth = 0): Dict {
    demand(depth <= 16 && --budget > 0, "Tham chiếu lặp hoặc dữ liệu quá sâu");
    const value = obj(input),
      ref = value.$ref;
    if (!ref) return value;
    demand(
      typeof ref === "string" && ref.startsWith("#/"),
      "Không tải tham chiếu bên ngoài",
    );
    let next: unknown = root;
    for (const k of ref.slice(2).split("/")) {
      const part = k.replaceAll("~1", "/").replaceAll("~0", "~");
      demand(
        Object.hasOwn(obj(next), part),
        "Không tìm thấy tham chiếu nội bộ",
      );
      next = obj(next)[part];
    }
    return resolve(next, depth + 1);
  }
  function example(input: unknown, depth = 0): unknown {
    const v = resolve(input, depth);
    for (const key of ["example", "default"])
      if (Object.hasOwn(v, key)) return v[key];
    if (array(v.enum).length) return array(v.enum)[0];
    if (v.type === "array") return [example(v.items, depth + 1)];
    if (v.type === "object" || v.properties)
      return Object.fromEntries(
        Object.entries(obj(v.properties)).map(([k, x]) => [
          k,
          example(x, depth + 1),
        ]),
      );
    if (v.type === "boolean") return false;
    if (v.type === "integer" || v.type === "number") return 0;
    if (v.type === "string") return "mẫu";
    return {};
  }
  function body(input: unknown, where: string) {
    const o = resolve(input),
      content = obj(o.content),
      media = resolve(
        content["application/json"] ?? Object.values(content)[0] ?? o,
      );
    if (Object.hasOwn(media, "example")) return media.example;
    const first = Object.values(obj(media.examples))[0];
    if (first !== undefined) return legacy ? first : resolve(first).value;
    if (media.schema) {
      notes.push(where + " · mẫu sinh từ schema");
      return example(media.schema);
    }
    return undefined;
  }
  const project = structuredClone(current);
  let added = 0,
    skipped = 0;
  for (const [url, item] of Object.entries(obj(root.paths))) {
    const path = url.replace(/\{(\w+)\}/g, ":$1"),
      pathItem = resolve(item);
    for (const [m, input] of Object.entries(pathItem)) {
      const method = m.toUpperCase() as Route["method"];
      if (!methods.includes(method)) {
        if (m !== "parameters") notes.push("Bỏ qua " + m + " " + url);
        continue;
      }
      const op = resolve(input),
        r = makeRoute(project, path, method);
      const title = method + " " + path;
      if (
        project.routes.some(
          (x) => x.method === method && pattern(x.path) === pattern(path),
        )
      ) {
        notes.push("Giữ nguyên endpoint trùng " + title);
        skipped++;
        continue;
      }
      r.folder = String(array(op.tags)[0] ?? "");
      for (const v of [
        ...array(pathItem.parameters),
        ...array(op.parameters),
      ]) {
        const a = resolve(v),
          name = String(a.name);
        demand(!unsafeKey(name), "Tên tham số không an toàn");
        const sample =
          a.example !== undefined ? a.example : example(a.schema ?? a);
        if (a.in === "body") r.sample.body = JSON.stringify(sample);
        else if (a.in === "query") r.sample.query[name] = sample;
        else if (a.in === "path") r.sample.params[name] = sample;
        else if (
          a.in === "header" &&
          !/^(authorization|cookie|x-mock-key)$/i.test(name)
        )
          r.sample.headers[name] = String(sample);
        else notes.push("Bỏ qua param " + name);
      }
      if (op.requestBody)
        r.sample.body = JSON.stringify(body(op.requestBody, title)) ?? "";
      const cases = [];
      for (const [code, response] of Object.entries(obj(op.responses))) {
        if (!/^[2-5]\d\d$/.test(code)) {
          notes.push(title + " bỏ qua status " + code);
          continue;
        }
        const raw = body(response, title + " " + code);
        const c = makeCase(
          String(resolve(response).description || "HTTP " + code).slice(0, 100),
          "http-" + code,
          +code,
          raw,
        );
        if (raw === undefined) c.format = "empty";
        cases.push(c);
      }
      if (cases.length)
        for (const config of Object.values(r.configs)) {
          config.cases = structuredClone(cases);
          config.fallback = cases[0].id;
        }
      else notes.push(title + " · không có status cụ thể, cần duyệt 200");
      project.routes.push(r);
      added++;
    }
  }
  demand(added || skipped, "Không có route hỗ trợ");
  demand(
    project.routes.length <= 200,
    "Tổng số endpoint vượt 200. Hãy nhập vào project khác.",
  );
  notes.unshift(
    "Thêm " + added + " endpoint mới, bỏ qua " + skipped + " mục trùng",
  );
  return { project, notes, blocked: !added };
}
export function archive(p: Project) {
  return JSON.stringify({ schemaVersion: 1, project: validate(p) });
}
export function collection(p: Project, e: Env, origin: string) {
  const baseUrl = origin + base(p, e);
  const requests = p.routes.map((r) => {
    const req = build(origin, p, e, r, r.sample);
    const url = "{{baseUrl}}" + req.url.slice(baseUrl.length);
    const header = Object.entries(req.headers).map(([key, value]) => ({
      key,
      value,
    }));
    if ((r.policy === "inherit" ? p.policy : r.policy) === "api_key")
      header.push({ key: "X-Mock-Key", value: "{{MOCK_API_KEY}}" });
    return {
      name: r.method + " " + r.path,
      request: {
        method: r.method,
        url,
        header,
        ...(req.body ? { body: { mode: "raw", raw: req.body } } : {}),
      },
    };
  });
  const postman = {
    info: {
      name: p.name,
      schema:
        "https://schema.getpostman.com/json/collection/v2.1.0/collection.json",
    },
    variable: [
      { key: "baseUrl", value: baseUrl },
      { key: "MOCK_API_KEY", value: "" },
    ],
    item: requests,
  };
  const files: Record<string, string> = {
    "bruno.json": JSON.stringify({
      version: "1",
      name: p.name,
      type: "collection",
    }),
    "environments/MockForge.bru":
      "vars {\n  baseUrl: " + baseUrl + "\n  MOCK_API_KEY: \n}\n",
  };
  requests.forEach(({ request: q }, i) => {
    const raw = q.body?.raw;
    const indent = (s: string) =>
      s
        .split("\n")
        .map((l) => "  " + l)
        .join("\n");
    const lines = [
      "meta {",
      "  name: " + q.method + " " + p.routes[i].path,
      "  type: http",
      "  seq: " + (i + 1),
      "}",
      "",
      q.method.toLowerCase() + " {",
      "  url: " + q.url,
      "  body: " + (raw ? "json" : "none"),
      "  auth: none",
      "}",
    ];
    if (q.header.length)
      lines.push(
        "",
        "headers {",
        ...q.header.map((h) => "  " + h.key + ": " + h.value),
        "}",
      );
    if (raw) {
      try {
        lines.push(
          "",
          "body:json {",
          indent(JSON.stringify(JSON.parse(raw), null, 2)),
          "}",
        );
      } catch {
        throw new Fault("Bruno cần body mẫu JSON hợp lệ");
      }
    }
    files[i + 1 + "-" + q.method + ".bru"] = lines.join("\n") + "\n";
  });
  return { postman, files };
}
export function download(p: Project, e: Env, kind: string) {
  let payload: Blob;
  if (kind === "MockForge")
    payload = new Blob([archive(p)], { type: "application/json" });
  else {
    const { postman, files } = collection(validate(p), e, location.origin);
    payload =
      kind === "Postman"
        ? new Blob([JSON.stringify(postman, null, 2)], {
            type: "application/json",
          })
        : new Blob(
            [
              new Uint8Array(
                zipSync(
                  Object.fromEntries(
                    Object.entries(files).map(([k, v]) => [k, strToU8(v)]),
                  ),
                ),
              ),
            ],
            { type: "application/zip" },
          );
  }
  const link = document.createElement("a");
  link.download = p.slug + "." + kind + (kind === "Bruno" ? ".zip" : ".json");
  link.href = URL.createObjectURL(payload);
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
