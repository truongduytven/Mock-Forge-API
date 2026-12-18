import { useQuestion } from "./dialogs";
import { useState } from "react";
import {
  ArrowUp,
  ArrowDown,
  Plus,
  PushPin,
  Copy,
  Trash,
  LockSimple,
  BracketsCurly,
  ClipboardText,
  Clock,
  SlidersHorizontal,
  Code,
  GitBranch,
  DotsThree,
} from "@phosphor-icons/react";
import {
  type Route,
  type Config,
  type Scenario,
  makeCase,
  uid,
  randomEnabled,
  total,
  modes,
  operators,
  sources,
  types,
  noBody,
  label,
} from "@/lib/model";
import {
  Editor,
  Field,
  Flag,
  Pick,
  Switch,
  Tip,
  Pop,
  Status,
  ObjectField,
  jsonError,
  pretty,
} from "./controls";
export function Scenarios({
  r,
  c,
  selected,
  select,
  update,
  dark,
  tab,
  setTab,
  notify,
}: {
  r: Route;
  c: Config;
  selected: string;
  select: (id: string) => void;
  update: (fn: (d: Config) => void) => void;
  dark: boolean;
  tab: string;
  setTab: (t: string) => void;
  notify: (s: string) => void;
}) {
  const ask = useQuestion();
  const x = c.cases.find((a) => a.id === selected) ?? c.cases[0];
  const idx = c.cases.indexOf(x);
  const edit = (fn: (s: Scenario) => void) => update((d) => fn(d.cases[idx]));
  const patch = (o: Partial<Scenario>) => edit((s) => Object.assign(s, o));
  const change = (o: Partial<Config>) => update((d) => Object.assign(d, o));
  const [advanced, toggle] = useState(false);
  const [search, find] = useState("");
  function append(clone = false) {
    const s =
      clone && x
        ? {
            ...structuredClone(x),
            id: uid(),
            name: x.name + " (bản sao)",
            weight: 0,
            conditions: [],
          }
        : makeCase("Kịch bản mới");
    s.slug = "case-" + s.id.slice(0, 6);
    update((d) => d.cases.push(s));
    select(s.id);
    setTab("Body");
  }
  function move(i: number, j: number) {
    if (i !== j && j >= 0 && j < c.cases.length)
      update((d) => d.cases.splice(j, 0, ...d.cases.splice(i, 1)));
  }
  const disabled = x && (noBody(r.method, x.status) || x.format === "empty");
  const err = x && !disabled && x.format === "json" ? jsonError(x.body) : "";
  const outcomes = [
    ...c.cases.map((s) => ({
      id: s.id,
      name: s.name,
      on: s.on,
      weight: s.weight,
    })),
    ...(r.resource
      ? [{ id: "crud", name: "Thực thi CRUD", on: true, weight: c.crudWeight }]
      : []),
  ];
  const active = outcomes.filter((o) => o.on);
  function distribute() {
    update((d) => {
      active.forEach((o, i) => {
        const w =
          Math.floor(10000 / active.length) +
          (i < 10000 % active.length ? 1 : 0);
        if (o.id === "crud") d.crudWeight = w;
        else d.cases.find((s) => s.id === o.id)!.weight = w;
      });
    });
  }
  return (
    <>
      <section className="cases">
        <div className="row wrap">
          <h3>
            Kịch bản <span className="count">{c.cases.length}</span>
          </h3>
          <div className="grow" />
          {c.pin ? (
            <button className="active" onClick={() => change({ pin: "" })}>
              <PushPin />
              Bỏ ghim
            </button>
          ) : (
            <Pick
              title="Chế độ"
              value={c.mode}
              options={modes}
              set={(v) => change({ mode: v as Config["mode"] })}
              className="plain"
            >
              <GitBranch />
            </Pick>
          )}
          <Tip
            text="Cài đặt chọn kịch bản"
            active={advanced}
            click={() => toggle(!advanced)}
          >
            <SlidersHorizontal />
          </Tip>
          <button onClick={() => append()}>
            <Plus />
            Thêm
          </button>
        </div>
        {advanced && (
          <div className="row wrap options">
            <Flag
              name="X-Mock-Scenario"
              value={c.override}
              set={(override) => change({ override })}
            />
            {!r.resource && (
              <Pick
                title="Fallback"
                value={c.fallback}
                options={Object.fromEntries(active.map((o) => [o.id, o.name]))}
                set={(fallback) => change({ fallback })}
              >
                Mặc định
              </Pick>
            )}
            <input
              className="grow"
              placeholder="Tìm kịch bản"
              value={search}
              onChange={(e) => find(e.target.value)}
            />
          </div>
        )}
        {c.mode === "mixed" && (
          <Flag
            name="Ngẫu nhiên nếu không khớp rule"
            value={c.group}
            set={(group) => change({ group })}
          />
        )}
        {r.resource && (
          <p>Fallback · Thực thi CRUD trên dataset của môi trường này</p>
        )}
        <div className="caseList">
          {c.cases.map(
            (s, i) =>
              (!advanced ||
                s.name.toLowerCase().includes(search.toLowerCase())) && (
                <div
                  key={s.id}
                  className={"caseRow " + (x === s ? "chosen" : "")}
                  draggable
                  onDragStart={(e) =>
                    e.dataTransfer.setData("text/plain", String(i))
                  }
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    const from = +e.dataTransfer.getData("text/plain");
                    if (c.cases[from]) move(from, i);
                  }}
                >
                  <button className="plain grow" onClick={() => select(s.id)}>
                    <span className={"dot http" + Math.floor(s.status / 100)} />
                    <span className="truncate">{s.name || "Chưa đặt tên"}</span>
                    <span
                      title={label(s.status)}
                      className={"badge http" + Math.floor(s.status / 100)}
                    >
                      {label(s.status)}
                    </span>
                    {c.fallback === s.id && <small>Mặc định</small>}
                    {!s.on && <small>Tắt</small>}
                    {s.conditions.length > 0 && <GitBranch size={14} />}
                  </button>
                  <Tip
                    text={c.pin === s.id ? "Bỏ ghim" : "Ghim " + s.name}
                    active={c.pin === s.id}
                    click={() => change({ pin: c.pin === s.id ? "" : s.id })}
                  >
                    <PushPin weight={c.pin === s.id ? "fill" : "regular"} />
                  </Tip>
                </div>
              ),
          )}
        </div>
        {randomEnabled(c) && (
          <div className="weights">
            <div className="row">
              <strong className={total(c) === 10000 ? "ok" : "error"}>
                Tổng {total(c) / 100}% / 100%
              </strong>
              <div className="grow" />
              <button onClick={distribute}>Chia đều</button>
            </div>
            {outcomes.map((o) => {
              const set = (n: number) =>
                update((d) => {
                  if (o.id === "crud") d.crudWeight = n;
                  else d.cases.find((s) => s.id === o.id)!.weight = n;
                });
              return (
                <div key={o.id} className="row">
                  <span className="truncate">{o.name}</span>
                  <input
                    aria-label={"Thanh " + o.name}
                    type="range"
                    min="0"
                    max="10000"
                    value={o.weight}
                    onChange={(e) => set(+e.target.value)}
                  />
                  <input
                    aria-label={"Tỷ lệ " + o.name}
                    type="number"
                    step="0.01"
                    min="0"
                    max="100"
                    value={o.weight / 100}
                    onChange={(e) => set(Math.round(+e.target.value * 100))}
                  />
                  %
                </div>
              );
            })}
          </div>
        )}
      </section>
      {x ? (
        <section className="response" key={x.id}>
          <div className="row wrap">
            <input
              aria-label="Tên kịch bản"
              className="title grow"
              value={x.name}
              onChange={(e) => patch({ name: e.target.value })}
            />
            <Status value={x.status} set={(status) => patch({ status })} />
            <Pop
              title="Thao tác kịch bản"
              items={{
                "Nhân bản": () => append(true),
                "Tăng ưu tiên ↑": () => move(idx, idx - 1),
                "Giảm ưu tiên ↓": () => move(idx, idx + 1),
                [x.on ? "Tắt kịch bản" : "Bật kịch bản"]: () =>
                  patch({ on: !x.on }),
                "Xóa kịch bản": async () => {
                  if (
                    await ask(
                      "Xóa kịch bản?",
                      "Kịch bản “" + x.name + "” sẽ bị xóa khỏi bản nháp.",
                      "Xóa kịch bản",
                      true,
                    )
                  ) {
                    update((d) => d.cases.splice(idx, 1));
                    select("");
                  }
                },
              }}
            >
              <DotsThree weight="bold" size={22} />
            </Pop>
          </div>
          <Switch
            items={["Body", "Headers", "Điều kiện", "Nâng cao"]}
            value={tab}
            set={setTab}
          />
          {tab === "Body" && (
            <>
              <div className="row tools wrap">
                <Pick
                  title="Định dạng"
                  value={x.format}
                  set={(v) => patch({ format: v as Scenario["format"] })}
                  options={{
                    json: "JSON",
                    text: "Text",
                    xml: "XML",
                    empty: "Rỗng",
                  }}
                  className="plain"
                >
                  <BracketsCurly />
                </Pick>
                <div className="grow" />
                <Tip
                  text="Định dạng JSON"
                  click={() => patch({ body: pretty(x.body) })}
                >
                  <Code />
                </Tip>
                <button
                  disabled={disabled}
                  className="plain"
                  onClick={async () => {
                    try {
                      patch({
                        body: await navigator.clipboard.readText(),
                        format: "json",
                      });
                    } catch {
                      notify("Dán trực tiếp vào editor bằng Ctrl hoặc ⌘ + V");
                    }
                  }}
                >
                  <ClipboardText />
                  Dán JSON
                </button>
                <Tip text="Nhân bản kịch bản" click={() => append(true)}>
                  <Copy />
                </Tip>
              </div>
              {disabled && (
                <p className="row">
                  <LockSimple />
                  Không gửi body. Nội dung nháp được giữ lại.
                </p>
              )}
              <Editor
                value={x.body}
                set={(body) => patch({ body })}
                dark={dark}
                isJson={x.format === "json"}
                disabled={disabled}
              />
              {err && (
                <p className="error" role="alert">
                  {err}
                </p>
              )}
              <div className="row editorFoot">
                <Flag
                  name="Template"
                  value={x.template}
                  set={(template) => patch({ template })}
                />
                <div className="grow" />
                <button
                  className="plain mono"
                  onClick={() => setTab("Nâng cao")}
                >
                  <Clock />
                  {x.min}
                  {x.max !== x.min ? "–" + x.max : ""} ms
                </button>
              </div>
            </>
          )}
          {tab === "Headers" && (
            <div className="stack">
              <p>Content-Type mặc định · {types[x.format] || "không có"}</p>
              {x.headers.map((h, i) => (
                <div className="row" key={i}>
                  <Flag
                    name=""
                    value={h.on}
                    set={(v) => edit((s) => (s.headers[i].on = v))}
                  />
                  <input
                    placeholder="Header"
                    value={h.key}
                    onChange={(e) =>
                      edit((s) => (s.headers[i].key = e.target.value))
                    }
                  />
                  <input
                    placeholder="Giá trị"
                    value={h.value}
                    onChange={(e) =>
                      edit((s) => (s.headers[i].value = e.target.value))
                    }
                  />
                  <Tip
                    text="Xóa header"
                    click={() => edit((s) => s.headers.splice(i, 1))}
                  >
                    <Trash />
                  </Tip>
                </div>
              ))}
              <button
                onClick={() =>
                  edit((s) => s.headers.push({ key: "", value: "", on: true }))
                }
              >
                <Plus />
                Thêm header
              </button>
            </div>
          )}
          {tab === "Điều kiện" && (
            <div className="stack">
              <div className="row">
                <Flag
                  name="Bật rule"
                  value={x.rule}
                  set={(rule) => patch({ rule })}
                />
                <Pick
                  title="Kết hợp"
                  value={x.all ? "AND" : "OR"}
                  options={{ AND: "Tất cả (AND)", OR: "Bất kỳ (OR)" }}
                  set={(v) => patch({ all: v === "AND" })}
                />
              </div>
              {x.conditions.map((t, i) => (
                <div className="row wrap options" key={i}>
                  <Pick
                    title="Nguồn"
                    value={t.source}
                    options={sources}
                    set={(v) =>
                      edit(
                        (s) => (s.conditions[i].source = v as typeof t.source),
                      )
                    }
                  />
                  <input
                    className="grow"
                    placeholder="items[0].sku"
                    value={t.key}
                    onChange={(e) =>
                      edit((s) => (s.conditions[i].key = e.target.value))
                    }
                  />
                  <Pick
                    title="So sánh"
                    value={t.op}
                    options={operators}
                    set={(v) =>
                      edit((s) => (s.conditions[i].op = v as typeof t.op))
                    }
                  />
                  {operators.indexOf(t.op) < 6 && (
                    <>
                      <input
                        className="grow"
                        placeholder="Giá trị"
                        value={t.value}
                        onChange={(e) =>
                          edit((s) => (s.conditions[i].value = e.target.value))
                        }
                      />
                      <Flag
                        name="Kiểu JSON"
                        value={t.typed}
                        set={(v) => edit((s) => (s.conditions[i].typed = v))}
                      />
                    </>
                  )}
                  <Tip
                    text="Xóa điều kiện"
                    click={() => edit((s) => s.conditions.splice(i, 1))}
                  >
                    <Trash />
                  </Tip>
                </div>
              ))}
              <button
                onClick={() =>
                  edit((s) =>
                    s.conditions.push({
                      source: "body",
                      op: "=",
                      key: "",
                      value: "",
                      typed: false,
                    }),
                  )
                }
              >
                <Plus />
                Thêm điều kiện
              </button>
              <p>
                Để trống nếu chỉ dùng khi ghim, chọn qua header, fallback hoặc
                ngẫu nhiên.
              </p>
            </div>
          )}
          {tab === "Nâng cao" && (
            <div className="stack">
              <Field
                name="Slug kịch bản"
                value={x.slug}
                set={(slug) => patch({ slug })}
              />
              <div className="row">
                <Field
                  number
                  name="Delay từ (ms)"
                  value={x.min}
                  set={(v) =>
                    patch({ min: +v, max: x.max === x.min ? +v : x.max })
                  }
                />
                <Field
                  number
                  name="Đến (ms)"
                  value={x.max}
                  set={(v) => patch({ max: +v })}
                />
                <Tip text="Tăng ưu tiên" click={() => move(idx, idx - 1)}>
                  <ArrowUp />
                </Tip>
                <Tip text="Giảm ưu tiên" click={() => move(idx, idx + 1)}>
                  <ArrowDown />
                </Tip>
              </div>
              <Flag
                name="Template"
                value={x.template}
                set={(template) => patch({ template })}
              />
              <p>
                {
                  "{{params.id}}, {{query.page}}, {{body.name}}, {{env.currency}}, {{uuid}}, {{now}}, {{faker.name}}"
                }
              </p>
              <Field
                name="Seed Faker (tùy chọn)"
                number
                value={x.seed ?? ""}
                set={(v) => patch({ seed: v ? +v : null })}
              />
              <ObjectField
                title="Giá trị dự phòng theo đường dẫn"
                value={x.defaults}
                set={(defaults) => patch({ defaults })}
              />
            </div>
          )}
        </section>
      ) : (
        <p className="empty">
          Thêm kịch bản để mô phỏng lỗi hoặc thay phản hồi CRUD.
        </p>
      )}
    </>
  );
}
