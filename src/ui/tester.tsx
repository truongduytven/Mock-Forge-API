import { useQuestion } from "./dialogs";
import { useState, useEffect, useRef } from "react";
import {
  PaperPlaneRight,
  ArrowSquareOut,
  ClockCounterClockwise,
  Trash,
  Copy,
  TerminalWindow,
  CaretDown,
  Key,
  ArrowCounterClockwise,
  Code,
  Flask,
} from "@phosphor-icons/react";
import {
  type Project,
  type Route,
  type Env,
  type Trace,
  type Sample,
  type Log,
  type Dict,
  label,
  json,
  demand,
} from "@/lib/model";
import { build, snippet } from "@/lib/request";
import {
  Switch,
  Pick,
  Tip,
  Pop,
  admin,
  message,
  pretty,
  short,
} from "./controls";
export type Result = {
  status: number;
  ms: number;
  raw: string;
  headers: Record<string, string>;
  trace: Trace;
  version: number;
  draft: boolean;
  method: string;
  path: string;
};
type Props = {
  p: Project;
  r: Route;
  e: Env;
  saved: Project | null;
  show: (result: Result) => void;
  copy: (s: string) => void;
  replay?: Sample;
  notify: (s: string) => void;
};
const stringify = (x: object) => JSON.stringify(x, null, 2);
function object(s: string) {
  const v = json(s || "{}");
  demand(v && typeof v === "object" && !Array.isArray(v), "Cần JSON object");
  return v as Dict;
}
export function Tester({ p, r, e, saved, show, copy, replay, notify }: Props) {
  const sample = replay ?? r.sample;
  const [fields, setFields] = useState({
    Body: sample.body,
    Params: stringify(sample.params),
    Query: stringify(sample.query),
    Headers: stringify(sample.headers),
  });
  const [tab, setTab] = useState<keyof typeof fields>(
    sample.body ? "Body" : r.path.includes(":") ? "Params" : "Query",
  );
  const [key, setKey] = useState(""),
    [view, setView] = useState("Pretty"),
    [busy, sending] = useState(false);
  const [error, warn] = useState(""),
    [result, display] = useState<Result>();
  const existing = saved?.routes.find((x) => x.id === r.id);
  const [target, choose] = useState(existing ? "live" : "draft");
  const draft = target === "draft" || !existing;
  const secured = (r.policy === "inherit" ? p.policy : r.policy) === "api_key";
  const secure =
    secured ||
    !!(
      existing &&
      saved &&
      (existing.policy === "inherit" ? saved.policy : existing.policy) ===
        "api_key"
    );
  function make(live = false) {
    const env = live ? saved?.envs.find((x) => x.id === e.id) : e;
    demand(env, "Môi trường chưa được lưu");
    const headers = object(fields.Headers);
    demand(
      !Object.keys(headers).some((k) => k.toLowerCase() === "x-mock-key"),
      "Nhập X-Mock-Key ở ô khóa riêng",
    );
    return build(
      location.origin,
      live ? saved! : p,
      env,
      live ? existing! : r,
      {
        body: fields.Body,
        params: object(fields.Params),
        query: object(fields.Query),
        headers: Object.fromEntries(
          Object.entries(headers).map(([k, v]) => [k, String(v)]),
        ),
      },
    );
  }
  function code(kind: string) {
    try {
      const req = make();
      copy(kind === "URL" ? req.url : snippet(req, secure, kind));
    } catch (e) {
      notify(message(e));
    }
  }
  async function send() {
    sending(true);
    warn("");
    try {
      const request = make(!draft);
      if (key) request.headers["x-mock-key"] = key;
      let res: Result;
      if (draft) res = await admin<Result>("draft", { project: p, request });
      else {
        const start = performance.now();
        const response = await fetch(request.url, {
          method: request.method,
          headers: request.headers,
          body: request.body || undefined,
          redirect: "manual",
          cache: "no-store",
          credentials: "omit",
          signal: AbortSignal.timeout(15000),
        });
        const raw = await response.text();
        const ms = Math.round(performance.now() - start);
        const id = Number(response.headers.get("x-mock-log"));
        const item = id
          ? (await admin<Log[]>("logs", { env: e.id, cursor: id - 1 })).find(
              (x) => x.id === id,
            )
          : undefined;
        res = {
          status: response.status,
          headers: Object.fromEntries(response.headers),
          raw,
          ms,
          version: item?.version ?? 0,
          trace: item?.detail ?? {
            name: "HTTP",
            slug: "",
            source: "Không có log",
            route: r.id,
            reason: [],
          },
          method: r.method,
          path: r.path,
          draft,
        };
      }
      const final = {
        ...res,
        draft,
        method: request.method,
        path: (draft ? r : existing!).path,
      };
      display(final);
      show(final);
    } catch (e) {
      warn(
        e instanceof Error && e.name === "TimeoutError"
          ? "Client hết thời gian đợi sau 15 giây. Chưa nhận HTTP 504."
          : message(e),
      );
    } finally {
      sending(false);
    }
  }
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const f = () => ref.current?.click(),
      g = () => code("cURL");
    window.addEventListener("testmock", f);
    window.addEventListener("curlmock", g);
    return () => {
      window.removeEventListener("testmock", f);
      window.removeEventListener("curlmock", g);
    };
  });
  return (
    <>
      <div className="row">
        <h3>
          <Flask />
          Gửi thử
        </h3>
        <div className="grow" />
        <Pop
          title="Sao chép mã"
          items={Object.fromEntries(
            ["URL", "cURL", "fetch", "Axios"].map((k) => [
              "Sao chép " + k,
              () => code(k),
            ]),
          )}
        >
          <Code size={18} />
          <CaretDown size={12} />
        </Pop>
      </div>
      <div className="row">
        <Pick
          title="Đích gửi thử"
          value={draft ? "draft" : "live"}
          set={choose}
          options={
            existing
              ? { live: "Gọi URL đã lưu", draft: "Thử bản nháp" }
              : { draft: "Thử bản nháp" }
          }
          className="grow"
        />
        <button ref={ref} className="send" disabled={busy} onClick={send}>
          {busy ? "Đang gửi…" : "Gửi thử"}
          <PaperPlaneRight weight="fill" />
        </button>
      </div>
      {secure && (
        <label className="row">
          <Key />
          <input
            type="password"
            autoComplete="off"
            aria-label="X-Mock-Key"
            value={key}
            onChange={(e) => setKey(e.target.value)}
            placeholder="X-Mock-Key · chỉ trong bộ nhớ"
          />
        </label>
      )}
      <Switch
        items={["Params", "Query", "Headers", "Body"]}
        value={tab}
        set={(s) => setTab(s as typeof tab)}
      />
      <textarea
        spellCheck={false}
        className="request"
        rows={6}
        aria-label={"Request " + tab}
        value={fields[tab]}
        onChange={(e) => setFields({ ...fields, [tab]: e.target.value })}
        placeholder={tab === "Body" ? "Nội dung request" : "{}"}
      />
      <p>
        {tab === "Body"
          ? ["GET", "HEAD"].includes(r.method)
            ? r.method + " không gửi body."
            : "Mặc định gửi application/json."
          : "Nhập " + tab.toLowerCase() + " dưới dạng JSON object."}
      </p>
      {error && <p className="error">{error}</p>}
      <div className="rule" />
      <div className="row">
        <h3>
          <TerminalWindow />
          Phản hồi
        </h3>
        <div className="grow" />
        {result && (
          <Tip text="Sao chép phản hồi" click={() => copy(result.raw)}>
            <Copy />
          </Tip>
        )}
      </div>
      {result ? (
        <>
          <div className="row wrap mono">
            <b className={"http" + Math.floor(result.status / 100)}>
              {label(result.status)}
            </b>
            <small>
              {result.ms} ms · {new Blob([result.raw]).size} B
            </small>
          </div>
          <p className="ok">
            {result.draft ? "Bản nháp" : "v" + result.version} ·{" "}
            {result.trace.source} · {result.trace.name}
          </p>
          <Switch
            items={["Pretty", "Raw", "Headers", "Rule"]}
            value={view}
            set={setView}
          />
          <pre>
            {view === "Rule"
              ? result.trace.reason.join("\n") || result.trace.source
              : view === "Headers"
                ? stringify(result.headers)
                : view === "Raw"
                  ? result.raw
                  : pretty(result.raw)}
          </pre>
        </>
      ) : (
        <div className="empty">
          <svg
            viewBox="0 0 132 64"
            width="132"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
          >
            <path
              d="M5 34h32c18 0 21-21 40-21h35M37 34c18 0 21 18 40 18h35"
              strokeDasharray="4 4"
            />
            <path d="M38 34h29c13 0 14-21 29-21h16m-6-5 6 5-6 5" />
            <circle cx="32" cy="34" r="5" fill="var(--soft)" />
            <rect x="114" y="47" width="10" height="10" rx="2" />
          </svg>
          <strong>Chưa có phản hồi</strong>
          <p>Gửi thử để kiểm tra status, body và kịch bản đã khớp.</p>
        </div>
      )}
    </>
  );
}
export function History({
  e,
  close,
  replay,
  notify,
}: {
  e: Env;
  close: () => void;
  replay: (l: Log) => void;
  notify: (s: string) => void;
}) {
  const ask = useQuestion();
  const [rows, set] = useState<Log[]>([]),
    [filter, search] = useState(""),
    [open, expand] = useState(0);
  const cursor = useRef(0);
  useEffect(() => {
    let alive = true,
      busy = false;
    const poll = async () => {
      if (document.hidden || busy) return;
      busy = true;
      try {
        const items = await admin<Log[]>("logs", {
          env: e.id,
          cursor: cursor.current,
        });
        if (alive && items.length) {
          cursor.current = items[0].id;
          set((r) => [...items, ...r].slice(0, 500));
        }
      } catch (e) {
        notify(message(e));
      } finally {
        busy = false;
      }
    };
    void poll();
    const timer = setInterval(poll, 3000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [e.id, notify]);
  return (
    <div className="history">
      <div className="row">
        <h3>
          <ClockCounterClockwise />
          Lịch sử
        </h3>
        <input
          aria-label="Lọc log"
          className="grow"
          placeholder="Method, path, status, kịch bản…"
          value={filter}
          onChange={(e) => search(e.target.value)}
        />
        <Tip
          text="Xóa log"
          click={async () => {
            if (
              await ask(
                "Xóa log?",
                "Toàn bộ log của môi trường " + e.name + " sẽ bị xóa.",
                "Xóa log",
                true,
              )
            ) {
              await admin("clear", { env: e.id });
              set([]);
              cursor.current = 0;
            }
          }}
        >
          <Trash />
        </Tip>
        <Tip text="Thu gọn" click={close}>
          <CaretDown />
        </Tip>
      </div>
      {!rows.length && <p>Chưa có request đến URL đã lưu.</p>}
      {rows
        .filter((x) =>
          [x.method, x.path, x.status, x.detail.name, x.detail.slug]
            .join(" ")
            .toLowerCase()
            .includes(filter.toLowerCase()),
        )
        .map((x) => (
          <div key={x.id}>
            <button
              className="log plain"
              onClick={() => expand(x.id === open ? 0 : x.id)}
            >
              <small>{new Date(x.at).toLocaleTimeString("vi-VN")}</small>
              <b>{x.method}</b>
              <code title={x.path}>{short(x.path)}</code>
              <span className={"http" + Math.floor(x.status / 100)}>
                {label(x.status)}
              </span>
              <span>{x.ms} ms</span>
              <span>
                {x.detail.source} · {x.detail.name}
              </span>
              <small>v{x.version}</small>
              <ArrowSquareOut />
            </button>
            {open === x.id && (
              <>
                <button onClick={() => replay(x)}>
                  <ArrowCounterClockwise />
                  Đưa vào khung thử
                </button>
                <pre>{stringify(x.detail)}</pre>
              </>
            )}
          </div>
        ))}
    </div>
  );
}
