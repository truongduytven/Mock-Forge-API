import { z } from "zod";
import {
  config,
  demand,
  projectSchema,
  route,
  environment,
  scenario,
  checkConfig,
  checkStorage,
  safeTree,
  type Route,
  type Project,
  type Config,
} from "./model";

const id = z.uuid();
const ids = z.array(id);
const configPatch = z.strictObject({
  route: id,
  index: z.int().min(0).max(199),
  env: id,
  fields: config.omit({ cases: true }).partial().strict(),
  cases: z
    .array(
      z.strictObject({
        id,
        fields: scenario.omit({ id: true }).partial().strict(),
      }),
    )
    .max(50),
  order: ids.max(50).optional(),
});
const projectPatch = z.strictObject({
  fields: projectSchema
    .pick({ slug: true, name: true, policy: true })
    .partial()
    .strict(),
  routes: z
    .array(
      z.strictObject({
        id,
        fields: route.omit({ id: true, configs: true }).partial().strict(),
      }),
    )
    .max(200),
  routeOrder: ids.max(200).optional(),
  envs: z
    .array(
      z.strictObject({
        id,
        fields: environment.omit({ id: true }).partial().strict(),
      }),
    )
    .max(12),
  envOrder: ids.max(12).optional(),
  configs: z.array(configPatch).max(2400),
});
export type ConfigPatch = z.infer<typeof configPatch>;
export type ProjectPatch = z.infer<typeof projectPatch>;

export function parseUpdate(action: string, input: unknown) {
  const parsed =
    action === "updateConfig"
      ? configPatch.safeParse(input)
      : projectPatch.safeParse(input);
  demand(parsed.success, "Thay đổi cấu hình không hợp lệ");
  return parsed.data;
}

// PostgreSQL jsonb may return object keys in a different order than Zod.
function equal(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (
    !a ||
    !b ||
    typeof a !== "object" ||
    typeof b !== "object" ||
    Array.isArray(a) !== Array.isArray(b)
  )
    return false;
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every(
      (k) =>
        Object.hasOwn(b, k) &&
        equal(a[k as keyof typeof a], b[k as keyof typeof b]),
    )
  );
}

function changed<T extends object>(
  old: Partial<T> | undefined,
  next: T,
  omit: string[],
) {
  return Object.fromEntries(
    Object.entries(next).filter(
      ([k, v]) => !omit.includes(k) && !equal(old?.[k as keyof T], v),
    ),
  ) as Partial<T>;
}

function order(old: { id: string }[], next: { id: string }[]) {
  if (old.length !== next.length || old.some((v, i) => v.id !== next[i].id))
    return next.map((v) => v.id);
}

export function projectDiff(old: Project, next: Project) {
  const patch: ProjectPatch = {
    fields: changed(old, next, ["id", "version", "routes", "envs"]),
    routes: [],
    envs: [],
    configs: [],
    routeOrder: order(old.routes, next.routes),
    envOrder: order(old.envs, next.envs),
  };
  for (const e of next.envs) {
    const before = old.envs.find((v) => v.id === e.id);
    const fields = changed(before, e, ["id"]);
    if (Object.keys(fields).length) patch.envs.push({ id: e.id, fields });
  }
  next.routes.forEach((r, index) => {
    const prev = old.routes.find((v) => v.id === r.id);
    const fields = changed(prev, r, ["id", "configs"]);
    if (Object.keys(fields).length) patch.routes.push({ id: r.id, fields });
    for (const [env, c] of Object.entries(r.configs)) {
      const before = prev?.configs[env];
      const fields = changed(before, c, ["cases"]);
      const cases = c.cases.flatMap((item) => {
        const fields = changed(
          before?.cases.find((v) => v.id === item.id),
          item,
          ["id"],
        );
        return Object.keys(fields).length ? [{ id: item.id, fields }] : [];
      });
      const sequence = order(before?.cases ?? [], c.cases);
      if (!before || cases.length || sequence || Object.keys(fields).length)
        patch.configs.push({
          route: r.id,
          index,
          env,
          fields,
          cases,
          order: sequence,
        });
    }
  });
  if (
    !patch.routeOrder &&
    !patch.envOrder &&
    !patch.routes.length &&
    !patch.envs.length &&
    !Object.keys(patch.fields).length
  ) {
    if (!patch.configs.length) return;
    if (patch.configs.length === 1)
      return { action: "updateConfig" as const, patch: patch.configs[0] };
  }
  return { action: "updateProject" as const, patch };
}

// Missing fields are allowed on existing items only. The merged model is validated before commit.
function mergeItems<T extends { id: string }>(
  old: T[],
  changes: { id: string; fields: object }[],
  sequence?: string[],
) {
  const items = new Map(old.map((v) => [v.id, v]));
  for (const { id, fields } of changes) {
    demand(items.has(id) || sequence?.includes(id), "Không tìm thấy đối tượng");
    items.set(id, { ...items.get(id), id, ...fields } as T);
  }
  return (sequence ?? old.map((v) => v.id)).map((id) => {
    const item = items.get(id);
    demand(item, "Thiếu dữ liệu đối tượng");
    return item;
  });
}
export function mergeConfig(old: Config | undefined, patch: ConfigPatch) {
  const result = config.safeParse({
    ...old,
    ...patch.fields,
    cases: mergeItems(old?.cases ?? [], patch.cases, patch.order),
  });
  demand(result.success, "Cấu hình kịch bản không hợp lệ");
  return result.data;
}
export function checkedConfig(
  old: Config,
  patch: ConfigPatch,
  route: Pick<Route, "method" | "resource">,
) {
  const next = mergeConfig(old, patch);
  safeTree(next, 4);
  checkStorage(next);
  checkConfig(next, route);
  return next;
}
export function mergeProject(old: Project, patch: ProjectPatch) {
  const envs = mergeItems(old.envs, patch.envs, patch.envOrder);
  const routes = mergeItems(old.routes, patch.routes, patch.routeOrder).map(
    (r) => ({
      ...r,
      configs: Object.fromEntries(
        envs
          .filter((e) => r.configs?.[e.id])
          .map((e) => [e.id, r.configs[e.id]]),
      ),
    }),
  );
  for (const c of patch.configs) {
    const r = routes[c.index];
    demand(r?.id === c.route, "Không tìm thấy endpoint");
    r.configs[c.env] = mergeConfig(r.configs[c.env], c);
  }
  return { ...old, ...patch.fields, envs, routes };
}
