import {
  type Route,
  type Sample,
  demand,
  type Project,
  type Env,
} from "./model";
export const base = (p: Project, e: Env) => "/mock/" + p.slug + "/" + e.slug;
export function build(origin: string, p: Project, e: Env, r: Route, s: Sample) {
  const path = r.path.replace(/:(\w+)/g, (_, name) => {
    const v = String(s.params[name] ?? 1);
    demand(
      v && v !== "." && v !== ".." && !v.includes("/"),
      "Param không hợp lệ",
    );
    return encodeURIComponent(v);
  });
  const query = new URLSearchParams(
    Object.entries(s.query).map(([k, v]) => [k, String(v)]),
  ).toString();
  const target = base(p, e) + path + (query ? "?" + query : "");
  const u = new URL(target, origin);
  demand(
    u.origin === origin && u.pathname.startsWith(base(p, e) + "/"),
    "Chỉ được gọi endpoint của workspace",
  );
  const body = ["GET", "HEAD"].includes(r.method) ? "" : s.body;
  const h = new Headers(s.headers);
  h.delete("x-mock-key");
  if (body && !h.has("content-type")) h.set("Content-Type", "application/json");
  return {
    url: u.href,
    path: u.pathname + u.search,
    method: r.method,
    headers: Object.fromEntries(h),
    body,
  };
}
const quote = (s: string) => "'" + s.replaceAll("'", "'\\''") + "'";
export function snippet(
  req: ReturnType<typeof build>,
  key: boolean,
  kind: string,
) {
  const { url, headers, method, body } = req;
  if (kind === "cURL")
    return [
      "curl",
      method === "HEAD" ? "-I" : "-X " + method,
      quote(url),
      ...Object.entries(headers).map(([k, v]) => "-H " + quote(k + ": " + v)),
      key ? '-H "X-Mock-Key: $MOCK_API_KEY"' : "",
      body ? "--data-raw " + quote(body) : "",
    ]
      .filter(Boolean)
      .join(" ");
  const opts = JSON.stringify(
    {
      method,
      headers: { ...headers, ...(key ? { "X-Mock-Key": "__mock_key__" } : {}) },
      ...(kind === "fetch"
        ? { body: body || undefined }
        : { url, data: body || undefined }),
    },
    null,
    2,
  ).replace('"__mock_key__"', "MOCK_API_KEY");
  return kind === "fetch"
    ? "fetch(" + JSON.stringify(url) + ", " + opts + ")"
    : "axios(" + opts + ")";
}
