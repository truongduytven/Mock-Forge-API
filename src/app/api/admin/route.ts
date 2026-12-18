import { parseUpdate } from "@/lib/updates";
import { z } from "zod";
import * as store from "@/db/store";
import { demo } from "@/lib/demo";
import { demand, Fault, validate, json } from "@/lib/model";
import { execute, readText, errorInfo, generate } from "@/lib/runtime";
export const runtime = "nodejs";
export const maxDuration = 30;
const payload = z.object({
  action: z.string(),
  id: z.uuid().optional(),
  version: z.int().optional(),
  route: z.uuid().nullable().optional(),
  keyId: z.uuid().optional(),
  env: z.uuid().optional(),
  rid: z.uuid().optional(),
  cursor: z.int().optional(),
  project: z.unknown().optional(),
  patch: z.unknown().optional(),
  sample: z.unknown().optional(),
  count: z.int().optional(),
  request: z
    .object({
      path: z.string().startsWith("/mock/"),
      method: z.string(),
      headers: z.record(z.string(), z.string()),
      body: z.string(),
    })
    .optional(),
});
async function run(req: Request) {
  const url = new URL(req.url);
  const origin = req.headers.get("origin");
  demand(
    origin &&
      origin === url.protocol + "//" + req.headers.get("host") &&
      (!req.headers.get("sec-fetch-site") ||
        req.headers.get("sec-fetch-site") === "same-origin"),
    "Yêu cầu cùng origin",
    403,
  );
  demand(
    req.headers.get("content-type")?.split(";")[0] === "application/json",
    "Yêu cầu application/json",
    415,
  );
  await store.limit("admin", 360);
  const data = payload.safeParse(json(await readText(req, 1000000)));
  demand(data.success, "Dữ liệu quản lý không hợp lệ");
  const {
    action,
    id,
    env,
    route,
    keyId,
    project,
    version,
    rid,
    request,
    cursor,
    count,
    sample,
  } = data.data;
  if (action === "list") return store.list();
  if (action === "demo") return store.save(demo(), true);
  if (action === "createProtected") return store.createProtected(project);
  if (action === "save") return store.save(project);
  if (action === "generate") {
    demand(
      JSON.stringify(sample ?? {}).length * (count ?? 1) <= 500000,
      "Dữ liệu quá lớn",
    );
    return generate(sample, count ?? 10);
  }
  if (action === "draft" && request) {
    const p = validate(project);
    const u = new URL(request.path, url.origin);
    demand(
      u.origin === url.origin && u.pathname.startsWith("/mock/"),
      "URL không thuộc workspace",
    );
    const result = await execute(
      new Request(u, {
        method: request.method,
        headers: request.headers,
        body: request.body || undefined,
      }),
      p,
    );
    return { ...result, headers: Object.fromEntries(result.headers) };
  }
  if (env && (action === "logs" || action === "clear"))
    return store.history(env, cursor ?? 0, action === "clear");
  demand(id, "Thiếu ID project");
  if (action === "updateConfig" || action === "updateProject") {
    demand(version && version > 0, "Thiếu phiên bản project");
    return store.update(id, version, parseUpdate(action, data.data.patch));
  }
  if (action === "get") return (await store.get(id)) ?? null;
  if (action === "keys") return store.keyList(id);
  if (action === "issue" || (action === "revoke" && keyId))
    return store.keyAction(id, route ?? null, keyId);
  if (action === "previous") return (await store.last(id)) ?? null;
  if (action === "reset" && rid && env && version) {
    await store.reset(id, env, rid, version);
    return {};
  }
  if (action === "remove" && version) {
    await store.remove(id, version);
    return {};
  }
  throw new Fault("Thao tác không hợp lệ");
}
export async function POST(req: Request) {
  try {
    return Response.json(await run(req), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (e) {
    const f = errorInfo(e);
    return Response.json({ error: f.message }, { status: f.status });
  }
}
