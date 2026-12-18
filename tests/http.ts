import { projectDiff } from "../src/lib/updates";
import assert from "node:assert/strict";
import { withServer } from "./server";
import {
  type Project,
  type KeyInfo,
  type Log,
  makeRoute,
  makeProject,
  makeCase,
} from "../src/lib/model";
import { archive, parseTransfer } from "../src/lib/transfer";
withServer(async (origin, restart) => {
  const admin = async <T = Project>(
    action: string,
    fields: object = {},
    status = 200,
  ) => {
    const res = await fetch(origin + "/api/admin", {
      method: "POST",
      headers: { Origin: origin, "Content-Type": "application/json" },
      body: JSON.stringify({ action, ...fields }),
    });
    const obj = await res.json();
    assert.equal(res.status, status, action + " " + (obj.error ?? ""));
    return obj as T;
  };
  const bad = await fetch(origin + "/api/admin", {
    method: "POST",
    headers: {
      origin: "https://outside.example",
      "Content-Type": "application/json",
    },
    body: "{}",
  });
  assert.equal(bad.status, 403);
  let p = await admin("demo");
  const pid = p.id;
  assert.equal((await admin("demo")).id, pid);
  const headers = { "Content-Type": "application/json" };
  async function call(
    path: string,
    method = "GET",
    expected = 200,
    data?: unknown,
    h: Record<string, string> = {},
    project = "insurance",
  ) {
    const res = await fetch(origin + "/mock/" + project + "/" + path, {
      method,
      redirect: "manual",
      headers: { ...headers, ...h },
      body: JSON.stringify(data),
    });
    const raw = await res.text();
    assert.equal(
      res.status,
      expected,
      method + " " + path + " " + raw.slice(0, 200),
    );
    assert.match(res.headers.get("cache-control") || "", /no-store/);
    return { h: res.headers, raw, value: raw && JSON.parse(raw) };
  }
  const claims = (body: unknown, code: number, h = {}, stage = "dev") =>
    call(stage + "/claims", "POST", code, body, h);
  const success = await claims({ policyNo: "HD-001", amount: 1250000 }, 201);
  assert.match(success.value.id, /^[0-9a-f-]{36}$/);
  assert.equal(success.value.amount, 1250000);
  for (const body of [{}, { policyNo: null }, { policyNo: "" }])
    await claims(body, 422);
  await claims({ policyNo: "HD-DUP" }, 409);
  assert.equal(
    (await claims({}, 503, { "X-Demo-Mode": "maintenance" })).h.get(
      "retry-after",
    ),
    "30",
  );
  assert.equal((await claims({ policyNo: "HD-LOCK" }, 200)).value.code, "E001");
  const force = { "X-Mock-Scenario": "server-error" };
  await claims({}, 500, force);
  await claims({}, 422);
  await claims({}, 400, { "X-Mock-Scenario": "none" });
  const def = (await claims({}, 201, { "X-Mock-Scenario": "success" })).value;
  assert.equal(def.amount, 0);
  assert.equal(def.policyNo, "HD-DEMO");
  const dev = p.envs[0].id;
  const cfg = () => p.routes[0].configs[dev];
  const initial = await admin("get", { id: pid });
  cfg().pin = cfg().cases.at(-1)!.id;
  const delta = projectDiff(initial, p)!;
  assert.equal(delta.action, "updateConfig");
  const update = { id: pid, version: p.version, patch: delta.patch };
  const configResult = await admin(delta.action, update);
  assert.deepEqual(configResult, { id: pid, version: p.version + 1 });
  await admin(delta.action, update, 409);
  p.version = configResult.version;
  assert.deepEqual(await admin("get", { id: pid }), p);
  assert.deepEqual(await admin("previous", { id: pid }), initial);
  await admin(
    delta.action,
    {
      ...update,
      version: p.version,
      patch: { ...delta.patch, fields: { pin: "missing" } },
    },
    400,
  );
  await admin(
    delta.action,
    {
      ...update,
      version: p.version,
      patch: {
        ...delta.patch,
        cases: [
          { id: cfg().cases[0].id, fields: { body: "mf_" + "a".repeat(43) } },
        ],
      },
    },
    400,
  );
  assert.deepEqual(await admin("get", { id: pid }), p);
  const save = async () => {
    p = await admin("save", { project: p });
  };
  await claims({}, 500);
  await claims({}, 422, {}, "uat");
  const pinned = structuredClone(p);
  cfg().pin = "";
  p.routes[0].folder = "Tests";
  const batch = projectDiff(pinned, p)!;
  assert.equal(batch.action, "updateProject");
  await admin(
    batch.action,
    {
      id: pid,
      version: p.version,
      patch: { ...batch.patch, fields: { policy: "api_key" } },
    },
    400,
  );
  await admin(batch.action, {
    id: pid,
    version: p.version,
    patch: batch.patch,
  });
  p.version++;
  assert.deepEqual(await admin("get", { id: pid }), p);
  await claims({}, 422);
  console.log("OK · claims, header, ghim và DEV/UAT");
  const a = makeProject("typed");
  a.envs[0].origins = ["https://app.example"];
  a.envs[0].capture = true;
  const values = [
    'Tiếng Việt "Có"\nDòng hai',
    false,
    0,
    null,
    [true, false, 0, null],
    { name: "An" },
  ];
  function route(
    path: string,
    method: "GET" | "HEAD" = "GET",
    status = 200,
    value: unknown = {},
  ) {
    const r = makeRoute(a, path, method),
      c = r.configs[a.envs[0].id];
    const x = makeCase("Kết quả", "ok", status, value);
    c.cases = [x];
    c.fallback = x.id;
    a.routes.push(r);
    return x;
  }
  values.forEach((v, i) => route("/v" + i, "GET", 200, v));
  route("/users/:id", "GET", 200, 1);
  route("/users/me", "GET", 200, 2);
  route("/none", "HEAD", 200, 3);
  route("/no", "GET", 204);
  route("/cached", "GET", 304);
  route("/zero", "GET", 205);
  const attack = route("/template", "GET", 200, "{{headers.x-mock-key}}");
  attack.template = true;
  let typed = await admin("save", { project: a });
  async function typedCall(path: string, code = 200, method = "GET", h = {}) {
    return call(
      "dev/" + path,
      method,
      code,
      undefined,
      { origin: "https://app.example", ...h },
      "typed",
    );
  }
  for (const [i, value] of values.entries())
    assert.deepEqual((await typedCall("v" + i + "/")).value, value);
  assert.equal((await typedCall("users/me")).value, 2);
  assert.equal((await typedCall("users/42")).value, 1);
  assert.equal((await typedCall("none", 200, "HEAD")).raw, "");
  for (const [path, n] of [
    ["no", 204],
    ["cached", 304],
    ["zero", 205],
  ] as const)
    assert.equal((await typedCall(path, n)).raw, "");
  const wrong = await typedCall("v0", 405, "POST");
  assert.equal(wrong.h.get("allow"), "GET");
  assert.equal(
    wrong.h.get("access-control-allow-origin"),
    "https://app.example",
  );
  await typedCall("other", 404);
  const preflight = {
    "Access-Control-Request-Method": "GET",
    "Access-Control-Request-Headers": "X-Mock-Key",
  };
  await typedCall("v0", 204, "OPTIONS", preflight);
  await typedCall("v0", 403, "OPTIONS", {
    ...preflight,
    "Access-Control-Request-Headers": "X-Unknown",
  });
  const auth = typed.routes[0];
  auth.policy = "api_key";
  await admin("save", { project: typed }, 400);
  const id = typed.id;
  const issue = async (route?: string) =>
    (await admin<{ key: string }>("issue", { id, route })).key;
  const local = await issue(auth.id),
    global = await issue();
  typed = await admin("save", { project: typed });
  const key = (v: string) => ({ "X-Mock-Key": v });
  await typedCall("v0", 401);
  await typedCall("v0", 401, "GET", { ...force, ...key("wrong") });
  await typedCall("v0", 401, "GET", key(global));
  await typedCall("v0", 200, "GET", key(local));
  await typedCall("v1");
  typed.policy = "api_key";
  typed.routes[1].policy = "public";
  typed = await admin("save", { project: typed });
  await typedCall("v0", 204, "OPTIONS", preflight);
  await typedCall("v1");
  await typedCall("v2", 401);
  await typedCall("v2", 401, "GET", key(local));
  await typedCall("v2", 200, "GET", key(global));
  const denied = await typedCall("template", 400, "GET", key(global));
  const keys = await admin<KeyInfo[]>("keys", { id });
  await admin("revoke", { id, keyId: keys.find((k) => k.route === null)!.id });
  await typedCall("v2", 401, "GET", key(global));
  const logs = await admin<Log[]>("logs", { env: a.envs[0].id });
  assert.ok(logs.length > 10);
  for (const secret of [local, global])
    assert.ok(
      !JSON.stringify([archive(typed), keys, logs, denied]).includes(secret),
    );
  const protectedCopy = parseTransfer(archive(typed), typed).project;
  const created = await admin<{
    project: Project;
    issued: Record<string, string>;
  }>("createProtected", { project: protectedCopy });
  assert.equal(Object.keys(created.issued).length, 2);
  const issued = created.issued[protectedCopy.routes[0].id];
  await call("dev/v0", "GET", 401, undefined, key(local), protectedCopy.slug);
  await call("dev/v0", "GET", 200, undefined, key(issued), protectedCopy.slug);
  assert.ok(!archive(created.project).includes(issued));
  console.log("OK · kiểu JSON, HEAD, status, CORS, key và lọc log");
  const resource = "dev/customers";
  const add = (id: string, status = 201, h = {}) =>
    call(resource, "POST", status, { id, name: "An" }, h);
  await add("x");
  await add("x", 409);
  await add("err", 500, force);
  await call(resource + "/err", "GET", 404);
  const create = p.routes.find((x) => x.method === "POST" && x.resource)!;
  const c = create.configs[dev];
  c.cases[0].status = 200;
  c.pin = c.cases[0].id;
  await save();
  await add("fake", 200);
  await call(resource + "/fake", "GET", 404);
  const next = p.routes.find((x) => x.id === create.id)!.configs[dev];
  next.pin = "";
  await save();
  const draft = await admin<{ status: number }>("draft", {
    project: p,
    request: {
      method: "POST",
      path: "/mock/insurance/dev/customers",
      headers,
      body: '{"id":"dry"}',
    },
  });
  assert.equal(draft.status, 201);
  await call(resource + "/dry", "GET", 404);
  await call("uat/customers/x", "GET", 404);
  await restart();
  assert.equal((await call(resource + "/x")).value.name, "An");
  assert.equal(
    (await call(resource + "/x", "PATCH", 200, { city: "Huế" })).value.name,
    "An",
  );
  assert.equal(
    (await call(resource + "/x", "PUT", 200, { city: "Hà Nội" })).value.name,
    undefined,
  );
  await call(resource + "/x", "DELETE", 204);
  await call(resource + "/x", "GET", 404);
  const concurrent = await Promise.all(
    Array.from({ length: 20 }, (_, i) => add("load" + i)),
  );
  assert.equal(concurrent.length, 20);
  assert.equal(
    (await call(resource + "?name=An&sort=-id&limit=3&page=1")).value.length,
    3,
  );
  await call("uat/customers/load1", "GET", 404);
  await admin("reset", {
    id: pid,
    env: dev,
    rid: create.resource,
    version: p.version,
  });
  await call(resource + "/load1", "GET", 404);
  const imported = parseTransfer(archive(p), p).project;
  const saved = await admin("save", { project: imported });
  assert.deepEqual(saved.routes[0].configs[saved.envs[0].id], cfg());
  const stale = structuredClone(p);
  await save();
  await admin("save", { project: stale }, 409);
  console.log(
    "OK · CRUD, restart, 20 request đồng thời, nháp, reset, import và xung đột",
  );
}).catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
