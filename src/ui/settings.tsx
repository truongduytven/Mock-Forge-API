import { useState, useEffect } from "react";
import {
  type Route,
  type Env,
  type Project,
  type KeyInfo,
  type Dict,
  json,
  demand,
  makeEnv,
  makeRoute,
  addResource,
  uid,
} from "@/lib/model";
import {
  Field,
  Switch,
  admin,
  shared,
  Pick,
  Flag,
  ObjectField,
  message,
} from "./controls";
import { download, parseTransfer } from "@/lib/transfer";

type Props = {
  p: Project;
  r: Route;
  e: Env;
  change: (fn: (d: Project) => void) => void;
  replace: (d: Project) => void;
  notify: (s: string) => void;
  goEnv: (id: string) => void;
  copy: (s: string) => void;
  close: () => void;
};
const split = (s: string) =>
  s
    .split(",")
    .map((k) => k.trim())
    .filter(Boolean);
function Tokens({
  name,
  values,
  set,
}: {
  name: string;
  values: string[];
  set: (v: string[]) => void;
}) {
  const [text, input] = useState(values.join(", "));
  return (
    <Field
      name={name}
      value={text}
      set={(v) => {
        input(v);
        set(split(v));
      }}
    />
  );
}
const policies = { public: "Public", api_key: "API Key" };
export function Settings({
  p,
  r,
  e,
  change,
  replace,
  notify,
  goEnv,
  copy,
  close,
}: Props) {
  const [tab, set] = useState("Project"),
    [scope, choose] = useState("project"),
    [keys, update] = useState<KeyInfo[]>([]),
    [secret, reveal] = useState(""),
    [error, warn] = useState(""),
    [dest, target] = useState("");
  const route = scope === "project" ? null : r.id;
  useEffect(() => {
    if (p.version)
      admin<KeyInfo[]>("keys", { id: p.id })
        .then(update)
        .catch((e) => warn(message(e)));
  }, [p.id, p.version]);
  const edit = (fn: (x: Env) => void) =>
    change((d) => fn(d.envs.find((x) => x.id === e.id)!));
  const endpoint = (fn: (x: Route) => void) =>
    change((d) => fn(d.routes.find((x) => x.id === r.id)!));
  const run = async (fn: () => Promise<void>) => {
    try {
      warn("");
      await fn();
    } catch (e) {
      warn(message(e));
    }
  };
  const reload = async () => update(await admin("keys", { id: p.id }));
  const overrides = p.routes.filter((x) => x.policy === "public");
  const to = p.envs.find((x) => x.id === dest);
  function copyEnvironment() {
    if (!to || !confirm("Ghi đè kịch bản và biến của " + to.name + "?")) return;
    change((d) => {
      d.envs.find((x) => x.id === dest)!.vars = structuredClone(e.vars);
      for (const x of d.routes)
        x.configs[dest] = structuredClone(x.configs[e.id]);
    });
    goEnv(dest);
    close();
  }
  function addEnv() {
    const next = makeEnv("env-" + uid().slice(0, 4));
    next.datasets = structuredClone(e.datasets);
    change((d) => {
      d.envs.push(next);
      for (const x of d.routes)
        x.configs[next.id] = structuredClone(x.configs[e.id]);
    });
    goEnv(next.id);
    target("");
  }
  function dropEndpoint() {
    if (
      !confirm(
        r.resource
          ? "Xóa cả resource, tất cả route liên quan và dữ liệu khi lưu?"
          : "Xóa endpoint này khi lưu?",
      )
    )
      return;
    const d = structuredClone(p);
    d.routes = d.routes.filter((x) =>
      r.resource ? x.resource !== r.resource : x.id !== r.id,
    );
    if (r.resource) for (const a of d.envs) delete a.datasets[r.resource];
    if (!d.routes.length) d.routes.push(makeRoute(d));
    replace(d);
  }
  return (
    <>
      <p>{shared}</p>
      <Switch
        value={tab}
        set={(s) => {
          set(s);
          reveal("");
          warn("");
        }}
        items={["Project", "Endpoint", "Môi trường", "API key"]}
      />
      {tab === "Project" && (
        <>
          <div className="row">
            <Field
              name="Tên project"
              value={p.name}
              set={(v) => change((d) => (d.name = v))}
            />
            <Field
              name="Slug · đổi URL"
              value={p.slug}
              set={(v) => change((d) => (d.slug = v))}
            />
          </div>
          <Pick
            title="Quyền project"
            value={p.policy}
            options={policies}
            set={(v) => change((d) => (d.policy = v as Project["policy"]))}
          >
            Quyền mặc định
          </Pick>
          {p.policy === "api_key" && (
            <p className="error">
              Endpoint vẫn public ·{" "}
              {overrides.map((x) => x.method + " " + x.path).join(", ") ||
                "Không có"}
            </p>
          )}
          <button
            disabled={!p.version}
            onClick={() =>
              run(async () => {
                const prev = await admin<Project | null>("previous", {
                  id: p.id,
                });
                demand(prev, "Chưa có phiên bản trước");
                if (confirm("Thay nháp bằng cấu hình v" + prev.version + "?"))
                  replace({ ...prev, version: p.version });
              })
            }
          >
            Khôi phục cấu hình trước vào bản nháp
          </button>
          <button
            className="error"
            disabled={!p.version}
            onClick={() =>
              run(async () => {
                if (
                  confirm("Xóa vĩnh viễn project, dữ liệu, khóa và lịch sử?")
                ) {
                  await admin("remove", { id: p.id, version: p.version });
                  location.reload();
                }
              })
            }
          >
            Xóa project
          </button>
        </>
      )}
      {tab === "Endpoint" && (
        <>
          <code>
            {r.method} {r.path}
          </code>
          <Field
            name="Thư mục"
            value={r.folder}
            set={(v) => endpoint((x) => (x.folder = v))}
          />
          <Pick
            title="Quyền endpoint"
            value={r.policy}
            options={{ inherit: "Kế thừa project", ...policies }}
            set={(v) => endpoint((x) => (x.policy = v as Route["policy"]))}
          >
            Quyền endpoint
          </Pick>
          <button
            onClick={() => {
              const d = structuredClone(p);
              d.routes.push({
                ...structuredClone(r),
                resource: "",
                path: r.path + "-copy",
                id: uid(),
                policy: "inherit",
              });
              replace(d);
            }}
            disabled={!!r.resource}
          >
            Nhân bản endpoint
          </button>
          {r.resource && (
            <button
              onClick={() =>
                run(async () => {
                  if (
                    confirm("Reset dữ liệu " + e.name + " về dataset ban đầu?")
                  ) {
                    await admin("reset", {
                      id: p.id,
                      env: e.id,
                      rid: r.resource,
                      version: p.version,
                    });
                    notify("Đã reset dataset");
                    close();
                  }
                })
              }
            >
              Reset dataset {e.name}
            </button>
          )}
          <button className="error" onClick={dropEndpoint}>
            Xóa {r.resource ? "resource" : "endpoint"}
          </button>
        </>
      )}
      {tab === "Môi trường" && (
        <div className="stack" key={e.id}>
          <div className="row">
            <Pick
              title="Môi trường đang sửa"
              value={e.id}
              options={Object.fromEntries(p.envs.map((y) => [y.id, y.name]))}
              set={(v) => {
                goEnv(v);
                target("");
              }}
            />
            <button onClick={addEnv}>Thêm từ {e.name}</button>
          </div>
          <div className="row">
            <Field
              name="Tên"
              value={e.name}
              set={(v) => edit((y) => (y.name = v))}
            />
            <Field
              name="Slug · đổi URL"
              value={e.slug}
              set={(v) => edit((y) => (y.slug = v))}
            />
          </div>
          <ObjectField
            title="Biến giả lập"
            value={e.vars}
            set={(v) => edit((y) => (y.vars = v))}
          />
          <Tokens
            name="CORS origins, cách nhau bằng dấu phẩy"
            values={e.origins}
            set={(v) => edit((y) => (y.origins = v))}
          />
          <Tokens
            name="Header CORS"
            values={e.allowed}
            set={(v) => edit((y) => (y.allowed = v))}
          />
          <Flag
            name="Lưu trích đoạn JSON đã che trong log"
            value={e.capture}
            set={(v) => edit((y) => (y.capture = v))}
          />
          <Tokens
            name="Tên trường cần che thêm"
            values={e.secret}
            set={(v) => edit((y) => (y.secret = v))}
          />
          <Pick
            title="Đích sao chép"
            value={dest}
            set={target}
            options={{
              "": "Sao chép cấu hình sang…",
              ...Object.fromEntries(
                p.envs.filter((x) => x.id !== e.id).map((y) => [y.id, y.name]),
              ),
            }}
          />
          {to && (
            <>
              <p>
                {e.name} → {to.name} · thay biến và kịch bản, giữ CORS, log và
                dữ liệu CRUD.
              </p>
              <pre>
                {JSON.stringify(
                  {
                    vars: e.vars,
                    routes: p.routes.map((x) => ({
                      path: x.path,
                      trước: x.configs[dest],
                      sau: x.configs[e.id],
                    })),
                  },
                  null,
                  2,
                )}
              </pre>
              <button onClick={copyEnvironment}>Sao chép vào nháp</button>
            </>
          )}
          <button
            disabled={p.envs.length === 1}
            className="error"
            onClick={() => {
              if (confirm("Xóa môi trường và dữ liệu liên quan khi lưu?")) {
                goEnv(p.envs.find((y) => y.id !== e.id)!.id);
                change((d) => {
                  d.envs = d.envs.filter((y) => y.id !== e.id);
                  for (const x of d.routes) delete x.configs[e.id];
                });
              }
            }}
          >
            Xóa môi trường
          </button>
        </div>
      )}
      {tab === "API key" && (
        <>
          <p>
            Khóa chỉ kiểm soát URL mock. Mọi người có thể cấp và thu hồi. Lưu
            project và endpoint trước khi cấp khóa.
          </p>
          <Pick
            title="Phạm vi"
            value={scope}
            set={(s) => {
              choose(s);
              reveal("");
            }}
            options={{
              project: "Project · " + p.name,
              route: r.method + " " + r.path,
            }}
          />
          <button
            disabled={!p.version}
            onClick={() =>
              run(async () => {
                const result = await admin<{ key: string }>("issue", {
                  id: p.id,
                  route,
                });
                reveal(result.key);
                await reload();
              })
            }
          >
            Cấp khóa mới
          </button>
          {secret && (
            <>
              <p>Chỉ hiển thị lần này</p>
              <code>{secret}</code>
              <button onClick={() => copy(secret)}>Sao chép khóa</button>
            </>
          )}
          {keys
            .filter((x) => x.route === route)
            .map((k) => (
              <div className="row" key={k.id}>
                <code>{k.prefix}…</code>
                <small>{new Date(k.created).toLocaleString("vi-VN")}</small>
                {k.revoked ? (
                  "Đã thu hồi"
                ) : (
                  <button
                    onClick={() =>
                      run(async () => {
                        if (
                          confirm(
                            "Thu hồi khóa? Nếu là khóa cuối, mọi request yêu cầu khóa sẽ bị từ chối.",
                          )
                        ) {
                          await admin("revoke", { id: p.id, keyId: k.id });
                          reveal("");
                          await reload();
                        }
                      })
                    }
                  >
                    Thu hồi
                  </button>
                )}
              </div>
            ))}
        </>
      )}
      {error && <p className="error">{error}</p>}
      <button className="primary" onClick={close}>
        Xong
      </button>
      <p>
        Thay đổi cấu hình áp dụng khi bấm Lưu. Thao tác với khóa và reset có
        hiệu lực ngay.
      </p>
    </>
  );
}
export function Resource({
  p,
  onAdd,
}: {
  p: Project;
  onAdd: (p: Project) => void;
}) {
  const [path, set] = useState("/customers"),
    [body, text] = useState('{"name":"Nguyễn An","city":"Huế"}'),
    [count, n] = useState("10"),
    [error, warn] = useState("");
  async function submit(generate: boolean) {
    try {
      const v = json(body),
        rows = Array.isArray(v) ? v : [v];
      demand(
        rows.length &&
          rows.every(
            (row) => row && typeof row === "object" && !Array.isArray(row),
          ),
        "Nhập object hoặc mảng object",
      );
      demand(
        /^\/[a-zA-Z0-9_-]+$/.test(path),
        "Dùng một path tĩnh như /customers",
      );
      const d = structuredClone(p);
      d.routes = d.routes.filter((x) => x.path);
      addResource(
        d,
        path,
        generate
          ? await admin<Dict[]>("generate", { sample: v, count: +count })
          : rows,
      );
      onAdd(d);
    } catch (e) {
      warn(message(e));
    }
  }
  return (
    <>
      <Field name="Path resource" value={path} set={set} />
      <label>
        Dataset JSON
        <textarea
          rows={6}
          value={body}
          onChange={(e) => text(e.target.value)}
        />
      </label>
      <Field number name="Số bản ghi Faker" value={count} set={n} />
      <p>Tạo 6 route cho mỗi môi trường. Bấm Lưu để áp dụng.</p>
      {error && <p className="error">{error}</p>}
      <div className="row">
        <button onClick={() => submit(true)}>Sinh với Faker</button>
        <button className="primary" onClick={() => submit(false)}>
          Dùng dữ liệu đã nhập
        </button>
      </div>
    </>
  );
}
export function Transfer({
  p,
  e,
  imported,
}: {
  p: Project;
  e: Env;
  imported: (p: Project) => void;
}) {
  const [preview, set] = useState<ReturnType<typeof parseTransfer>>(),
    [error, warn] = useState("");
  return (
    <>
      <p>
        Chỉ file MockForge giữ đầy đủ kịch bản phía server. Khóa API, log và bản
        ghi CRUD hiện tại không xuất theo project.
      </p>
      <div className="row">
        {["MockForge", "Postman", "Bruno"].map((k) => (
          <button
            key={k}
            onClick={() => {
              try {
                download(p, e, k);
              } catch (e) {
                warn(message(e));
              }
            }}
          >
            Xuất {k}
          </button>
        ))}
      </div>
      <label>
        Nhập MockForge, OpenAPI 3 hoặc Swagger 2
        <input
          type="file"
          accept=".json,.yaml,.yml"
          onChange={async (ev) => {
            const file = ev.target.files?.[0];
            if (!file) return;
            set(undefined);
            try {
              demand(file.size <= 800000, "File tối đa 800 KB");
              set(parseTransfer(await file.text(), p));
              warn("");
            } catch (e) {
              warn(message(e));
            }
          }}
        />
      </label>
      {preview && (
        <>
          <p>{preview.notes.join(" · ")}</p>
          <pre>{JSON.stringify(preview.project, null, 2)}</pre>
          <button
            disabled={preview.blocked}
            onClick={() => {
              if (confirm("Áp dụng bản xem trước vào nháp?"))
                imported(preview.project);
            }}
          >
            Nhập vào nháp
          </button>
        </>
      )}
      {error && <p className="error">{error}</p>}
    </>
  );
}
