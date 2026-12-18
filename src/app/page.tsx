"use client";
import {
  useState,
  useCallback,
  useEffect,
  useRef,
  type CSSProperties,
} from "react";
import { QuestionContext, useDialogs } from "@/ui/dialogs";
import { Tooltip } from "@base-ui/react";
import { MotionConfig, motion, AnimatePresence } from "motion/react";
import {
  Plus,
  GearSix,
  Command,
  ClockCounterClockwise,
  SidebarSimple,
  FolderSimple,
  DotsThree,
  CaretDown,
  MagnifyingGlass,
  FloppyDisk,
  Copy,
  GlobeHemisphereWest,
  LockKey,
  ArrowRight,
  GitBranch,
  Sun,
  Moon,
  Monitor,
  Stack,
  ArrowsLeftRight,
  WarningCircle,
  Database,
  FilePlus,
} from "@phosphor-icons/react";
import {
  type Route,
  type Project,
  type Sample,
  makeProject,
  makeRoute,
  methods,
  label,
  modes,
  validate,
  uid,
} from "@/lib/model";
import { projectDiff, checkedConfig } from "@/lib/updates";
import { base, build } from "@/lib/request";
import {
  Tip,
  Pick,
  Pop,
  Modal,
  Switch,
  admin,
  message,
  short,
  shared,
} from "@/ui/controls";
import { Scenarios } from "@/ui/scenarios";
import { Tester, History, type Result } from "@/ui/tester";
import { Settings, Transfer, Resource } from "@/ui/settings";
import style from "./desk.module.css";
type Summary = Pick<Project, "id" | "name" | "slug" | "version">;
function blank(slug = "sandbox") {
  const p = makeProject(slug);
  p.routes.push(makeRoute(p));
  return p;
}
function savePref(k: string, v: string) {
  localStorage.setItem("mf." + k, v);
}
const pref = (k: string) => localStorage.getItem("mf." + k) || "";
function diff(a: unknown, b: unknown, path = ""): string[] {
  if (JSON.stringify(a) === JSON.stringify(b)) return [];
  if (a && b && typeof a === "object" && typeof b === "object") {
    const left = a as Record<string, unknown>,
      right = b as typeof left;
    return [...new Set([...Object.keys(left), ...Object.keys(right)])].flatMap(
      (k) => diff(left[k], right[k], path + "." + k),
    );
  }
  return [path + "\n− " + JSON.stringify(a) + "\n+ " + JSON.stringify(b)];
}
export default function Home() {
  const dialogs = useDialogs();
  return (
    <QuestionContext.Provider value={dialogs.ask}>
      <Workspace {...dialogs} />
    </QuestionContext.Provider>
  );
}

function Workspace({ ask, manualCopy, popup }: ReturnType<typeof useDialogs>) {
  const leaving = useRef(false);
  const [project, setProject] = useState<Project>(),
    [original, setOriginal] = useState<Project | null>(null),
    [list, setList] = useState<Summary[]>([]);
  const [env, environment] = useState(""),
    [route, endpoint] = useState(""),
    [chosen, select] = useState(""),
    [tab, setTab] = useState("Body");
  const [dirty, mark] = useState(false),
    [busy, loading] = useState(false),
    [problem, warn] = useState(""),
    [toast, tell] = useState("");
  const [issued, showIssued] = useState<Record<string, string>>({});
  const [folderEdit, setFolderEdit] = useState({ before: "", name: "" });
  const [dialog, modal] = useState(""),
    [remote, conflict] = useState<Project>(),
    [search, query] = useState("");
  const [theme, mode] = useState("light"),
    [system, systemMode] = useState(false),
    [screen, screenTo] = useState("Soạn");
  const [collapsed, collapse] = useState(false),
    [width, resize] = useState([248, 348]),
    [history, drawer] = useState(false);
  const [result, show] = useState<Result>(),
    [replay, replayWith] = useState<Sample>();
  const focus = useRef<HTMLInputElement>(null),
    timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const notify = useCallback((s: string) => {
    tell(s);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => tell(""), 3000);
  }, []);
  const dark = theme === "dark" || (theme === "auto" && system);
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? "dark" : "light";
  }, [dark]);
  function open(p: Project, rid = "", eid = "") {
    const ready = p.version > 0;
    setOriginal(ready ? p : null);
    const data = p.routes.length ? p : { ...p, routes: [makeRoute(p)] };
    setProject(data);
    environment(p.envs.find((x) => x.id === eid)?.id ?? p.envs[0].id);
    endpoint(p.routes.find((x) => x.id === rid)?.id ?? data.routes[0].id);
    mark(false);
    warn("");
    query("");
    select("");
    show(undefined);
    replayWith(undefined);
    setTab("Body");
    modal("");
    screenTo("Soạn");
  }
  useEffect(() => {
    let alive = true;
    const media = matchMedia("(prefers-color-scheme: dark)");
    const sync = () => systemMode(media.matches);
    media.addEventListener("change", sync);
    async function init() {
      try {
        sync();
        mode(pref("theme") || "light");
        resize([+pref("left") || 248, +pref("right") || 348]);
        const items = await admin<Summary[]>("list");
        const id =
          items.find((x) => x.id === pref("project"))?.id ?? items[0]?.id;
        const p = id ? await admin<Project>("get", { id }) : null;
        if (alive) {
          setList(items);
          open(p ?? blank(), pref("route"), pref("env"));
        }
      } catch (e) {
        if (alive) warn(message(e));
      }
    }
    void init();
    return () => {
      alive = false;
      media.removeEventListener("change", sync);
    };
  }, []);
  useEffect(() => {
    if (original) {
      savePref("project", original.id);
      savePref("route", route);
      savePref("env", env);
    }
  }, [original, route, env]);
  useEffect(() => {
    if (!dirty) return;
    const f = (e: BeforeUnloadEvent) => {
      if (leaving.current) return;
      e.preventDefault();
      e.returnValue = true;
    };
    window.addEventListener("beforeunload", f);
    return () => window.removeEventListener("beforeunload", f);
  }, [dirty]);
  const p = project!,
    r = p?.routes.find((x) => x.id === route) ?? p?.routes[0],
    e = p?.envs.find((x) => x.id === env) ?? p?.envs[0],
    c = r?.configs[e?.id];
  function change(fn: (d: Project) => void) {
    const d = structuredClone(p);
    fn(d);
    setProject(d);
    mark(true);
    warn("");
  }
  function edit(fn: (d: Route) => void) {
    change((d) => fn(d.routes.find((x) => x.id === r.id)!));
  }
  function moveFolder(folder: string, name: string) {
    change((d) => {
      for (const item of d.routes)
        if (item.folder === folder) item.folder = name;
    });
    query("");
  }
  async function removeFolder(folder: string) {
    if (!folder || busy) return;
    const count = p.routes.filter((x) => x.folder === folder).length;
    if (
      !(await ask(
        "Xóa thư mục?",
        "Chuyển toàn bộ " +
          count +
          " endpoint trong “" +
          folder +
          "” về nhóm gốc. Các kịch bản và dữ liệu vẫn được giữ nguyên.",
        "Xóa thư mục",
        true,
      ))
    )
      return;
    moveFolder(folder, "");
    notify("Đã xóa thư mục trong bản nháp. Bấm Lưu để áp dụng.");
  }
  function navigate(id: string, sample?: Sample) {
    endpoint(id);
    select("");
    setTab("Body");
    screenTo("Soạn");
    show(undefined);
    replayWith(sample);
  }
  function add(folder = "") {
    if (!r.path && (!folder || r.folder === folder)) {
      screenTo("Soạn");
      focus.current?.focus();
      return;
    }
    const next = makeRoute(p);
    next.folder = folder;
    if (folder) query("");
    change((d) => d.routes.push(next));
    navigate(next.id);
    setTimeout(() => focus.current?.focus(), 10);
  }
  function test() {
    collapse(false);
    screenTo("Thử");
    setTimeout(() => window.dispatchEvent(new Event("testmock")), 50);
  }
  function find() {
    screenTo("Endpoint");
    setTimeout(() => document.getElementById("search")?.focus(), 50);
  }
  async function switchTo(id: string) {
    if (
      dirty &&
      !(await ask(
        "Bỏ thay đổi chưa lưu?",
        "Các chỉnh sửa trong project hiện tại sẽ bị mất.",
        "Bỏ thay đổi",
        true,
      ))
    )
      return;
    if (id === "new") {
      open(blank("project-" + uid().slice(0, 5)));
      modal("Cài đặt");
      return;
    }
    loading(true);
    try {
      const next =
        id === "demo"
          ? await admin<Project>("demo")
          : await admin<Project>("get", { id });
      if (!next) throw Error("Project đã bị xóa");
      open(next);
      setList(await admin("list"));
    } catch (e) {
      warn(message(e));
    } finally {
      loading(false);
    }
  }
  async function copy(s: string) {
    try {
      await navigator.clipboard.writeText(s);
      notify("Đã sao chép");
    } catch {
      await manualCopy(s);
    }
  }
  async function save() {
    if (busy) return;
    try {
      const deletingLast =
        original?.routes.length &&
        p.routes.length === 1 &&
        !p.routes[0].path &&
        !original.routes.some((x) => x.id === p.routes[0].id) &&
        !p.routes.some((x) => original.routes.some((y) => x.id === y.id));
      const draft = deletingLast ? { ...p, routes: [] } : p;
      const delta = original && projectDiff(original, draft);
      let payload: Project;
      if (original && delta?.action === "updateConfig") {
        const { index, env } = delta.patch;
        const routes = original.routes.slice();
        const row = routes[index];
        const config = checkedConfig(row.configs[env], delta.patch, row);
        routes[index] = { ...row, configs: { ...row.configs, [env]: config } };
        payload = { ...original, routes };
      } else payload = validate(draft);
      if (
        original &&
        (p.policy !== original.policy ||
          p.routes.some(
            (n) =>
              n.policy !==
              (original.routes.find((x) => x.id === n.id)?.policy ?? "inherit"),
          )) &&
        !(await ask(
          "Đổi quyền gọi API?",
          "Quyền mới sẽ áp dụng cho tất cả người dùng sau khi lưu.",
          "Đổi quyền",
        ))
      )
        return;
      if (
        original &&
        (original.slug !== p.slug ||
          p.envs.some((x) =>
            original.envs.some((y) => x.id === y.id && x.slug !== y.slug),
          )) &&
        !(await ask(
          "Đổi slug?",
          "Client sẽ cần dùng URL mới để gọi API.",
          "Đổi slug",
        ))
      )
        return;
      const initKeys =
        !payload.version &&
        (payload.policy === "api_key" ||
          payload.routes.some((x) => x.policy === "api_key"));
      if (
        initKeys &&
        !(await ask(
          "Cấp khóa và lưu project?",
          "Mỗi phạm vi yêu cầu API key sẽ nhận một khóa mới. Mỗi khóa chỉ hiển thị một lần.",
          "Cấp khóa và lưu",
        ))
      )
        return;
      loading(true);
      const created = initKeys
        ? await admin<{ project: Project; issued: Record<string, string> }>(
            "createProtected",
            { project: payload },
          )
        : null;
      let next: Project;
      const update =
        delta?.action === "updateConfig"
          ? delta
          : original && projectDiff(original, payload);
      if (created) next = created.project;
      else if (!original)
        next = await admin<Project>("save", { project: payload });
      else if (update) {
        const saved = await admin<{ version: number }>(update.action, {
          id: original.id,
          version: original.version,
          patch: update.patch,
        });
        next = { ...payload, version: saved.version };
      } else next = original;
      setOriginal(next);
      if (!next.routes.length) open(next);
      else {
        setProject(next);
        mark(false);
        warn("");
        modal("");
      }
      if (created) {
        showIssued(created.issued);
        modal("Khóa mới");
      }
      notify("Đã lưu · v" + next.version);
      const { id, name, slug, version } = next;
      setList((items) => [
        { id, name, slug, version },
        ...items.filter((item) => item.id !== id),
      ]);
    } catch (err) {
      warn(message(err));
      if ((err as { status?: number }).status === 409 && original) {
        const other = await admin<Project>("get", { id: p.id });
        if (other) {
          conflict(other);
          modal("Xung đột phiên bản");
        }
      }
    } finally {
      loading(false);
    }
  }
  useEffect(() => {
    const handle = (event: KeyboardEvent) => {
      if (
        !p ||
        event.defaultPrevented ||
        !(event.metaKey || event.ctrlKey) ||
        event.altKey
      )
        return;
      const k = event.key.toLowerCase();
      if (["s", "enter", "k"].includes(k)) {
        event.preventDefault();
        if (popup || dialog === "Đổi tên thư mục") return;
        if (k === "s" && dialog !== "Khóa mới") void save();
        if (!dialog) {
          if (k === "enter") test();
          if (k === "k") find();
        }
      }
    };
    window.addEventListener("keydown", handle);
    return () => window.removeEventListener("keydown", handle);
  });
  function widthTo(i: number, value: number) {
    const next = [...width];
    next[i] = value;
    resize(next);
    savePref(i ? "right" : "left", String(value));
  }
  function divider(i: number) {
    return (
      <div
        className="divider"
        title="Kéo để thay đổi, nhấp đúp để khôi phục"
        onDoubleClick={() => widthTo(i, i ? 348 : 248)}
        onPointerDown={(ev) => {
          const x = ev.clientX;
          const move = (evt: PointerEvent) =>
            widthTo(
              i,
              Math.min(
                i ? 440 : 320,
                Math.max(
                  i ? 300 : 196,
                  width[i] + (evt.clientX - x) * (i ? -1 : 1),
                ),
              ),
            );
          window.addEventListener("pointermove", move);
          window.addEventListener(
            "pointerup",
            () => window.removeEventListener("pointermove", move),
            { once: true },
          );
        }}
      />
    );
  }
  if (!p)
    return (
      <div className="loading">
        <span className="logo" />
        MockForge{" "}
        {problem ? (
          <>
            <p className="error">{problem}</p>
            <button onClick={() => location.reload()}>Thử lại</button>
          </>
        ) : (
          "· Đang mở workspace…"
        )}
      </div>
    );
  const policy = r.policy === "inherit" ? p.policy : r.policy;
  const url =
    location.origin + base(p, e) + (r.path.startsWith("/") ? "" : "/") + r.path;
  function copyURL() {
    try {
      void copy(build(location.origin, p, e, r, r.sample).url);
    } catch (err) {
      warn(message(err));
    }
  }
  const filtered = p.routes.filter((x) =>
    (x.method + " " + x.path + " " + x.folder)
      .toLowerCase()
      .includes(search.toLowerCase()),
  );
  const folders = Array.from(new Set(filtered.map((x) => x.folder)));
  const folderName = folderEdit.name.trim();
  const duplicateFolder =
    folderName !== folderEdit.before &&
    !!folderName &&
    p.routes.some((x) => x.folder === folderName);
  const first = !list.length && !original;
  const projects = [...list.filter((item) => item.id !== p.id), p];
  const names = Object.fromEntries(
    projects.map((item) => [
      item.id,
      projects.some((other) => other.id !== item.id && other.name === item.name)
        ? item.name + " · " + item.slug
        : item.name,
    ]),
  );
  const close = () => {
    showIssued({});
    modal("");
  };
  const settings = () => modal("Cài đặt");
  const quick: Record<string, () => void> = {
    "Tạo endpoint": add,
    "Tạo resource CRUD": () => modal("Tạo resource CRUD"),
    "Tìm endpoint · ⌘ K": find,
    "Tìm kịch bản": () => modal("Tìm kịch bản"),
    "Xem lịch sử": () => drawer(true),
    "Sao chép cURL": () => {
      collapse(false);
      setTimeout(() => window.dispatchEvent(new Event("curlmock")), 30);
    },
    "Nhập và xuất": () => modal("Nhập và xuất"),
    "Mở project mẫu": () => switchTo("demo"),
    "Giao diện sáng": () => {
      mode("light");
      savePref("theme", "light");
    },
    "Giao diện tối": () => {
      mode("dark");
      savePref("theme", "dark");
    },
    "Theo hệ thống": () => {
      mode("auto");
      savePref("theme", "auto");
    },
    "Khôi phục độ rộng": () => {
      resize([248, 348]);
      savePref("left", "248");
      savePref("right", "348");
    },
  };
  function goEnv(id: string) {
    environment(id);
    select("");
    show(undefined);
    replayWith(undefined);
  }
  for (const item of p.envs)
    quick["Chuyển sang " + item.name] = () => goEnv(item.id);
  const nameOf = (c: (typeof p.routes)[number]["configs"][string]) =>
    c.pin
      ? "Ghim " + (c.cases.find((x) => x.id === c.pin)?.name ?? "không hợp lệ")
      : modes[c.mode];
  const live = original?.routes.find((x) => x.id === r.id)?.configs[e.id];
  const saveButton = (
    <button className="primary" disabled={busy} onClick={save}>
      <FloppyDisk />
      {busy ? "Đang lưu…" : "Lưu"}
      <kbd aria-hidden="true">⌘ S</kbd>
    </button>
  );
  const effective = nameOf(c);
  return (
    <MotionConfig
      reducedMotion="user"
      transition={{ duration: 0.18, ease: "easeOut" }}
    >
      <Tooltip.Provider delay={350}>
        <main
          className={style.desk}
          data-screen={screen}
          data-collapse={collapsed}
          style={
            {
              "--left": width[0] + "px",
              "--right": width[1] + "px",
            } as CSSProperties
          }
        >
          <header className={style.bar}>
            <div className="brand">
              <span className="logo" />
              <span>MockForge</span>
            </div>
            <Pick
              title="Project"
              className="plain project"
              value={p.id}
              set={switchTo}
              options={{ ...names, new: "+ Tạo project" }}
            >
              <Stack />
            </Pick>
            <Pick
              title="Môi trường"
              className="environment"
              value={e.id}
              set={goEnv}
              options={Object.fromEntries(p.envs.map((x) => [x.id, x.name]))}
            >
              <i className="dot" />
            </Pick>
            <Tip text="Cài đặt project và API key" click={settings}>
              <GearSix />
            </Tip>
            <div className="grow" />
            <Pop title="Thao tác nhanh" items={quick}>
              <Command size={18} />
              <span className="wide">Thao tác nhanh</span>
              <CaretDown size={12} />
            </Pop>
            <div className="wide">
              <Pick
                title="Giao diện"
                value={theme}
                options={{ light: "Sáng", dark: "Tối", auto: "Hệ thống" }}
                set={(v) => {
                  mode(v);
                  savePref("theme", v);
                }}
                className="plain theme"
              >
                {theme === "auto" ? <Monitor /> : dark ? <Moon /> : <Sun />}
              </Pick>
            </div>
            <div className="desktop">
              <Tip
                text="Thu mở khung gửi thử"
                click={() => collapse(!collapsed)}
              >
                <SidebarSimple style={{ transform: "rotate(180deg)" }} />
              </Tip>
            </div>
          </header>
          <div className={style.nav}>
            <Switch
              value={screen}
              set={(s) => {
                screenTo(s);
                if (s === "Endpoint") find();
              }}
              items={["Endpoint", "Soạn", "Thử"]}
            />
            {saveButton}
          </div>
          <div className={style.body} inert={busy}>
            <aside className={style.left}>
              <div className="row">
                <h3>Endpoint</h3>
                <div className="grow" />
                <Tip text="Tạo endpoint" click={() => add()}>
                  <Plus weight="bold" />
                </Tip>
              </div>
              <div className="search row">
                <MagnifyingGlass />
                <input
                  id="search"
                  placeholder="Tìm endpoint"
                  value={search}
                  onChange={(ev) => query(ev.target.value)}
                  onKeyDown={(ev) => {
                    if (ev.key === "Enter" && filtered.length)
                      navigate(filtered[0].id);
                  }}
                />
                <kbd>⌘ K</kbd>
              </div>
              <div className="tree grow">
                {folders.map((folder) => (
                  <div className="folderGroup" key={folder}>
                    <details open>
                      <summary>
                        <CaretDown />
                        <FolderSimple weight="duotone" />
                        <span title={folder || p.name}>{folder || p.name}</span>
                        <small>
                          {filtered.filter((x) => x.folder === folder).length}
                        </small>
                      </summary>
                      {filtered
                        .filter((x) => x.folder === folder)
                        .map((x) => (
                          <button
                            key={x.id}
                            title={x.path}
                            className={"plain " + (x === r ? "current" : "")}
                            onClick={() => navigate(x.id)}
                          >
                            <b data-method={x.method}>{x.method}</b>
                            <code>{short(x.path || "Endpoint mới", 22)}</code>
                          </button>
                        ))}
                    </details>
                    {folder && (
                      <Pop
                        className="plain icon folderActions"
                        title={"Thao tác thư mục " + folder}
                        disabled={busy}
                        danger="Xóa thư mục"
                        items={{
                          "Tạo endpoint": () => add(folder),
                          "Đổi tên": () => {
                            setFolderEdit({ before: folder, name: folder });
                            modal("Đổi tên thư mục");
                          },
                          "Xóa thư mục": () => removeFolder(folder),
                        }}
                      >
                        <DotsThree weight="bold" />
                      </Pop>
                    )}
                  </div>
                ))}
                {!filtered.length && <p>Không có endpoint phù hợp.</p>}
                <button className="plain" onClick={() => add()}>
                  <Plus />
                  Tạo endpoint
                </button>
              </div>
              <button
                className="plain"
                onClick={() => modal("Tạo resource CRUD")}
              >
                <Database />
                Tạo resource CRUD
              </button>
              <button className="plain" onClick={() => modal("Nhập và xuất")}>
                <ArrowsLeftRight />
                Nhập và xuất
              </button>
              <button className="plain" onClick={settings}>
                <GearSix />
                Cài đặt project
              </button>
            </aside>
            {divider(0)}
            <div className={style.center}>
              <div className={style.address}>
                <div className="row">
                  <Pick
                    title="Method"
                    value={r.method}
                    options={r.resource ? [r.method] : methods}
                    set={(v) => edit((s) => (s.method = v as Route["method"]))}
                    className={"method " + r.method}
                  />
                  <input
                    className="path grow"
                    aria-label="Path"
                    ref={focus}
                    value={r.path}
                    onChange={(ev) => {
                      const value = ev.target.value;
                      if (!r.resource) edit((s) => (s.path = value));
                      else
                        change((d) => {
                          const root = value.replace(/\/:id$/, "");
                          for (const a of d.routes.filter(
                            (x) => x.resource === r.resource,
                          ))
                            a.path =
                              root + (a.path.endsWith("/:id") ? "/:id" : "");
                        });
                    }}
                    placeholder="/users/:id"
                  />
                  <Tip text="Sao chép URL" click={copyURL}>
                    <Copy />
                  </Tip>
                  <div className="wide">{saveButton}</div>
                </div>
                <div className="row url">
                  <button
                    className="plain mono truncate"
                    title={url}
                    onClick={() => modal("URL đầy đủ")}
                  >
                    <span>{short(url, 64)}</span>
                  </button>
                  <div className="grow" />
                  <button className="plain" onClick={settings}>
                    {policy === "public" ? (
                      <GlobeHemisphereWest />
                    ) : (
                      <LockKey />
                    )}
                    {policy === "public" ? "Public" : "API Key"} ·{" "}
                    {r.policy === "inherit" ? "kế thừa" : "riêng"}
                  </button>
                </div>
                <div className="trace row wrap">
                  <GitBranch weight="bold" />
                  {!result ? (
                    "Gửi thử để xem đường đi của request."
                  ) : (
                    <>
                      <button
                        onClick={() => focus.current?.focus()}
                        className="plain mono"
                      >
                        {result.method} {short(result.path, 24)}
                      </button>
                      <ArrowRight />
                      <button
                        className="plain"
                        onClick={() => {
                          select(
                            c.cases.find((x) => x.slug === result.trace.slug)
                              ?.id ?? "",
                          );
                          setTab("Điều kiện");
                        }}
                      >
                        {result.trace.name || result.trace.source}
                      </button>
                      <ArrowRight />
                      <button
                        className="plain mono"
                        onClick={() => {
                          select(
                            c.cases.find((x) => x.slug === result.trace.slug)
                              ?.id ?? "",
                          );
                          setTab("Body");
                        }}
                      >
                        {label(result.status)} · {result.ms} ms
                      </button>
                      {result.draft && <small>Nháp</small>}
                      {(dirty || result.version !== p.version) && (
                        <small>Đã sửa cấu hình</small>
                      )}
                    </>
                  )}
                </div>
                {dirty && (
                  <small className="impact">
                    {live ? "Đang chạy · " + nameOf(live) : "URL mới"} → Sau lưu
                    · {effective} cho mọi client {e.name}
                  </small>
                )}
                {problem && (
                  <div role="alert" className="error">
                    <WarningCircle /> {problem}
                  </div>
                )}
              </div>
              <div className={style.scroll} key={r.id + e.id}>
                {first && (
                  <div className="intro">
                    <div className="row wrap">
                      <h2>API đầu tiên của bạn</h2>
                      <div className="grow" />
                      <button onClick={() => switchTo("demo")}>
                        <Stack />
                        Mở project mẫu
                      </button>
                    </div>
                    <p>{shared}</p>
                    <button
                      className="link plain"
                      onClick={() => focus.current?.focus()}
                    >
                      <FilePlus />
                      Tạo API đầu tiên
                    </button>
                  </div>
                )}
                <Scenarios
                  r={r}
                  c={c}
                  dark={dark}
                  selected={chosen}
                  select={select}
                  tab={tab}
                  setTab={setTab}
                  notify={notify}
                  update={(fn) => edit((d) => fn(d.configs[e.id]))}
                />
              </div>
            </div>
            {!collapsed && divider(1)}
            <motion.aside
              className={style.right}
              initial={{ opacity: 0, x: 6 }}
              animate={{ opacity: 1, x: 0 }}
            >
              <Tester
                key={
                  p.id +
                  r.id +
                  e.id +
                  !!original?.routes.some((x) => x.id === r.id) +
                  JSON.stringify(replay)
                }
                p={p}
                e={e}
                r={r}
                saved={original}
                show={show}
                copy={copy}
                notify={notify}
                replay={replay}
              />
            </motion.aside>
          </div>
          <AnimatePresence>
            {history && (
              <motion.div
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 6 }}
              >
                <History
                  key={e.id}
                  e={e}
                  notify={notify}
                  close={() => drawer(false)}
                  replay={(x) => {
                    if (p.routes.some((y) => y.id === x.detail.route)) {
                      navigate(x.detail.route, x.detail.request);
                      drawer(false);
                      collapse(false);
                      screenTo("Thử");
                      notify("Kiểm tra dữ liệu đã che trước khi gửi");
                    } else notify("Route không còn tồn tại");
                  }}
                />
              </motion.div>
            )}
          </AnimatePresence>
          <footer className={style.footer}>
            <button className="plain" onClick={() => drawer(!history)}>
              <ClockCounterClockwise />
              Lịch sử<span className="wide">request</span>
            </button>
            <div className="grow" />
            {toast ? (
              <strong className="ok" role="status">
                {toast}
              </strong>
            ) : (
              <>
                {dirty ? (
                  <span className="unsaved">● Chưa lưu</span>
                ) : (
                  <small>{p.version ? "v" + p.version : "Bản nháp"}</small>
                )}
                <span className="wide">
                  {dirty ? "Sau lưu, tất cả client · " : ""}
                  {e.name} · {effective}
                </span>
              </>
            )}
          </footer>
          {dialog && (
            <Modal title={dialog} close={close}>
              {dialog === "Đổi tên thư mục" && (
                <form
                  className="stack"
                  onSubmit={(ev) => {
                    ev.preventDefault();
                    if (
                      !folderName ||
                      folderName === folderEdit.before ||
                      duplicateFolder
                    )
                      return;
                    moveFolder(folderEdit.before, folderName);
                    close();
                    notify(
                      "Đã đổi tên thư mục trong bản nháp. Bấm Lưu để áp dụng.",
                    );
                  }}
                >
                  <label>
                    Tên thư mục
                    <input
                      autoFocus
                      maxLength={80}
                      value={folderEdit.name}
                      onChange={(ev) =>
                        setFolderEdit({ ...folderEdit, name: ev.target.value })
                      }
                    />
                  </label>
                  {duplicateFolder && (
                    <p role="alert" className="error">
                      Tên thư mục đã tồn tại.
                    </p>
                  )}
                  <div className="row">
                    <div className="grow" />
                    <button type="button" onClick={close}>
                      Hủy
                    </button>
                    <button
                      className="primary"
                      type="submit"
                      disabled={
                        !folderName ||
                        folderName === folderEdit.before ||
                        duplicateFolder
                      }
                    >
                      Đổi tên
                    </button>
                  </div>
                </form>
              )}
              {dialog === "Khóa mới" && (
                <>
                  <p>Chỉ hiển thị lần này. Sao chép khóa trước khi đóng.</p>
                  {Object.entries(issued).map(([id, key]) => {
                    const item = p.routes.find((x) => x.id === id);
                    return (
                      <div className="stack" key={id}>
                        <b>
                          {item ? item.method + " " + item.path : "Project"}
                        </b>
                        <code>{key}</code>
                        <button onClick={() => copy(key)}>Sao chép khóa</button>
                      </div>
                    );
                  })}
                </>
              )}
              {dialog === "URL đầy đủ" && (
                <>
                  <code>{url}</code>
                  <button onClick={() => copy(url)}>Sao chép URL gốc</button>
                  <button onClick={copyURL}>Sao chép với params mẫu</button>
                </>
              )}
              {dialog === "Cài đặt" && (
                <Settings
                  {...{ p, r, e, change, goEnv, notify, copy, close }}
                  removed={() => {
                    leaving.current = true;
                    location.reload();
                  }}
                  replace={(d) => {
                    setProject(d);
                    if (!d.routes.find((x) => x.id === r.id))
                      navigate(d.routes[0].id);
                    if (!d.envs.find((x) => x.id === e.id)) goEnv(d.envs[0].id);
                    mark(true);
                    close();
                  }}
                />
              )}
              {dialog === "Tạo resource CRUD" && (
                <Resource
                  onAdd={(d) => {
                    setProject(d);
                    mark(true);
                    navigate(d.routes.at(-6)!.id);
                    close();
                  }}
                  p={p}
                />
              )}
              {dialog === "Nhập và xuất" && (
                <Transfer
                  p={p}
                  e={e}
                  dirty={dirty}
                  placeholder={!dirty && !original?.routes.length}
                  imported={(d) => {
                    if (d.id !== p.id) {
                      if (dirty) return;
                      open(d);
                    } else {
                      const firstNew = d.routes.find(
                        (row) => !p.routes.some((old) => old.id === row.id),
                      );
                      if (!firstNew) return;
                      setProject(d);
                      navigate(firstNew.id);
                    }
                    mark(true);
                    close();
                  }}
                />
              )}
              {dialog === "Tìm kịch bản" && (
                <ScenarioSearch
                  items={c.cases}
                  choose={(id) => {
                    select(id);
                    close();
                    screenTo("Soạn");
                  }}
                />
              )}
              {dialog === "Xung đột phiên bản" && remote && (
                <>
                  <p>
                    Server đã có v{remote.version}. So sánh bản nháp (−) với
                    server (+).
                  </p>
                  <pre>{diff(p, remote).join("\n")}</pre>
                  <div className="row wrap">
                    <button onClick={close}>Giữ bản nháp</button>
                    <button
                      onClick={async () => {
                        if (
                          await ask(
                            "Bỏ bản nháp?",
                            "Mở phiên bản mới trên máy chủ sẽ xóa các thay đổi chưa lưu.",
                            "Mở bản mới",
                            true,
                          )
                        )
                          open(remote, r.id, e.id);
                      }}
                    >
                      Mở bản mới
                    </button>
                    <button
                      onClick={async () => {
                        if (
                          await ask(
                            "Chuẩn bị ghi đè?",
                            "Lần lưu tới sẽ thay cấu hình trên máy chủ bằng bản nháp này.",
                            "Chuẩn bị ghi đè",
                            true,
                          )
                        ) {
                          setOriginal(remote);
                          change((d) => (d.version = remote.version));
                          close();
                        }
                      }}
                    >
                      Chuẩn bị ghi đè
                    </button>
                  </div>
                </>
              )}
              {popup}
            </Modal>
          )}
          {!dialog && popup}
        </main>
      </Tooltip.Provider>
    </MotionConfig>
  );
}
function ScenarioSearch({
  items,
  choose,
}: {
  items: { id: string; name: string }[];
  choose: (id: string) => void;
}) {
  const [s, set] = useState("");
  return (
    <>
      <input
        placeholder="Tên kịch bản"
        value={s}
        onChange={(e) => set(e.target.value)}
      />
      {items
        .filter((x) => x.name.toLowerCase().includes(s.toLowerCase()))
        .map((x) => (
          <button key={x.id} onClick={() => choose(x.id)}>
            {x.name}
          </button>
        ))}
    </>
  );
}
