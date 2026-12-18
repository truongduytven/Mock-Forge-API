import { useState, useEffect, useRef } from "react";
import { Select, Dialog, Tooltip, Tabs, Menu, Combobox } from "@base-ui/react";
import { CaretDown, X } from "@phosphor-icons/react";
import { motion } from "motion/react";
import { label, presets } from "@/lib/model";
import { parse, type ParseError } from "jsonc-parser";
import { basicSetup, EditorView } from "codemirror";
import { json, jsonParseLinter } from "@codemirror/lang-json";
import { linter } from "@codemirror/lint";
import { oneDark } from "@codemirror/theme-one-dark";
import { EditorState } from "@codemirror/state";

export async function admin<T>(action: string, data: object = {}): Promise<T> {
  const res = await fetch("/api/admin", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, ...data }),
  });
  const obj = await res.json();
  if (!res.ok)
    throw Object.assign(new Error(obj.error), { status: res.status });
  return obj;
}
export const message = (e: unknown) =>
  e instanceof Error ? e.message : "Không thể thực hiện";
export const pretty = (s: string) => {
  try {
    return JSON.stringify(JSON.parse(s), null, 2);
  } catch {
    return s;
  }
};
export const short = (s: string, n = 36) =>
  s.length > n ? s.slice(0, n / 2) + "…" + s.slice(-n / 2) : s;
export const shared =
  "Workspace dùng chung. Mọi người có đường dẫn đều có thể sửa cấu hình và thay đổi quyền gọi API. Chỉ sử dụng dữ liệu giả.";
export function Pick({
  value,
  set,
  options,
  title,
  children,
  className = "",
}: {
  value: string;
  set: (v: string) => void;
  options: Record<string, string> | readonly string[];
  title: string;
  children?: React.ReactNode;
  className?: string;
}) {
  const items: Record<string, string> = Array.isArray(options)
    ? Object.fromEntries(options.map((k) => [k, k]))
    : options;
  return (
    <Select.Root
      value={value}
      onValueChange={(v) => {
        if (v !== null) set(v);
      }}
    >
      <Select.Trigger aria-label={title} className={"pick " + className}>
        {children}
        <span>{items[value] ?? value}</span>
        <CaretDown size={12} />
      </Select.Trigger>
      <Select.Portal>
        <Select.Positioner
          sideOffset={5}
          alignItemWithTrigger={false}
          className="layer"
        >
          <Select.Popup className="popup">
            {Object.entries(items).map(([k, v]) => (
              <Select.Item key={k} value={k} className="item">
                <Select.ItemText>{v}</Select.ItemText>
              </Select.Item>
            ))}
          </Select.Popup>
        </Select.Positioner>
      </Select.Portal>
    </Select.Root>
  );
}
export function Status({
  value,
  set,
}: {
  value: number;
  set: (v: number) => void;
}) {
  return (
    <Combobox.Root
      items={presets.map(label)}
      onValueChange={(s) => s && set(parseInt(String(s)))}
      inputValue={String(value || "")}
      onInputValueChange={(s, event) => {
        if (event.reason === "input-change" && /^\d{0,3}$/.test(s)) set(+s);
      }}
      filter={() => true}
    >
      <div className="statusSelect">
        <Combobox.Input aria-label="HTTP status" inputMode="numeric" />
        <Combobox.Trigger>
          {label(value).split(" ").slice(1).join(" ")} <CaretDown size={12} />
        </Combobox.Trigger>
      </div>
      <Combobox.Portal>
        <Combobox.Positioner className="layer" sideOffset={4}>
          <Combobox.Popup className="popup">
            <Combobox.List>
              {(s) => (
                <Combobox.Item className="item mono" value={s} key={s}>
                  {s}
                </Combobox.Item>
              )}
            </Combobox.List>
          </Combobox.Popup>
        </Combobox.Positioner>
      </Combobox.Portal>
    </Combobox.Root>
  );
}
export function Pop({
  title,
  items,
  children,
  className = "plain",
  disabled,
  danger,
}: {
  title: string;
  items: Record<string, () => void>;
  children: React.ReactNode;
  className?: string;
  disabled?: boolean;
  danger?: string;
}) {
  return (
    <Menu.Root>
      <Menu.Trigger
        aria-label={title}
        title={title}
        className={className}
        disabled={disabled}
      >
        {children}
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner className="layer" sideOffset={6}>
          <Menu.Popup className="popup">
            {Object.entries(items).map(([s, fn]) => (
              <Menu.Item
                key={s}
                className={s === danger ? "item danger" : "item"}
                onClick={fn}
              >
                {s}
              </Menu.Item>
            ))}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}
export function Tip({
  text,
  children,
  click,
  active = false,
}: {
  text: string;
  children: React.ReactNode;
  click: () => void;
  active?: boolean;
}) {
  return (
    <Tooltip.Root>
      <Tooltip.Trigger
        aria-label={text}
        onClick={click}
        className={"plain icon " + (active ? "active" : "")}
      >
        {children}
      </Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Positioner sideOffset={5} className="layer">
          <Tooltip.Popup className="hint">{text}</Tooltip.Popup>
        </Tooltip.Positioner>
      </Tooltip.Portal>
    </Tooltip.Root>
  );
}
export function Modal({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: React.ReactNode;
}) {
  return (
    <Dialog.Root
      open
      onOpenChange={(v) => {
        if (!v) close();
      }}
    >
      <Dialog.Portal>
        <Dialog.Backdrop className="shade" />
        <Dialog.Popup className="modal">
          <div className="row">
            <Dialog.Title>{title}</Dialog.Title>
            <div className="grow" />
            <Dialog.Close className="plain" aria-label="Đóng">
              <X />
            </Dialog.Close>
          </div>
          {children}
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
export function Switch({
  items,
  value,
  set,
}: {
  items: string[];
  value: string;
  set: (v: string) => void;
}) {
  return (
    <Tabs.Root value={value} onValueChange={(s) => set(String(s))}>
      <Tabs.List className="tabs">
        {items.map((s) => (
          <Tabs.Tab key={s} value={s}>
            {s}
            {s === value && (
              <motion.i
                layoutId={items.join("-")}
                transition={{ duration: 0.18, ease: "easeOut" }}
              />
            )}
          </Tabs.Tab>
        ))}
      </Tabs.List>
    </Tabs.Root>
  );
}
export function Flag({
  name,
  value,
  set,
}: {
  name: string;
  value: boolean;
  set: (v: boolean) => void;
}) {
  return (
    <label className="flag">
      <input
        type="checkbox"
        checked={value}
        onChange={(e) => set(e.target.checked)}
      />
      {name}
    </label>
  );
}
export function Field({
  name,
  value,
  set,
  placeholder,
  number = false,
}: {
  name: string;
  value: string | number;
  set: (v: string) => void;
  placeholder?: string;
  number?: boolean;
}) {
  return (
    <label>
      {name}
      <input
        placeholder={placeholder}
        type={number ? "number" : "text"}
        value={value}
        onChange={(e) => set(e.target.value)}
      />
    </label>
  );
}
export function ObjectField({
  title,
  value,
  set,
}: {
  title: string;
  value: object;
  set: (v: Record<string, unknown>) => void;
}) {
  const [raw, change] = useState(JSON.stringify(value, null, 2));
  const [bad, error] = useState(false);
  return (
    <label>
      {title}
      <textarea
        rows={4}
        value={raw}
        onChange={(e) => {
          change(e.target.value);
          try {
            const v = JSON.parse(e.target.value || "{}");
            if (!v || typeof v !== "object" || Array.isArray(v)) throw Error();
            set(v);
            error(false);
          } catch {
            error(true);
          }
        }}
      />
      {bad && <b className="error">Cần JSON object hợp lệ. Chưa áp dụng.</b>}
    </label>
  );
}
export function jsonError(s: string) {
  const errors: ParseError[] = [];
  parse(s, errors, { disallowComments: true });
  if (!errors.length) {
    try {
      JSON.parse(s);
      return "";
    } catch {
      return "JSON không hợp lệ";
    }
  }
  const lines = s.slice(0, errors[0].offset).split("\n");
  return (
    "JSON sai ở dòng " +
    lines.length +
    ", cột " +
    (lines.at(-1)!.length + 1) +
    ". Kiểm tra dấu nháy, dấu phẩy và ngoặc."
  );
}
export function Editor({
  value,
  set,
  dark,
  isJson,
  disabled,
}: {
  value: string;
  set: (s: string) => void;
  dark: boolean;
  isJson: boolean;
  disabled: boolean;
}) {
  const container = useRef<HTMLDivElement>(null),
    editor = useRef<EditorView | null>(null),
    sync = useRef(false),
    callback = useRef(set);
  useEffect(() => {
    callback.current = set;
  });
  useEffect(() => {
    const ed = new EditorView({
      parent: container.current!,
      extensions: [
        basicSetup,
        EditorView.contentAttributes.of({ "aria-label": "Response body" }),
        ...(isJson ? [json(), linter(jsonParseLinter())] : []),
        ...(dark ? [oneDark] : []),
        EditorState.readOnly.of(disabled),
        EditorView.editable.of(!disabled),
        EditorView.updateListener.of((u) => {
          if (u.docChanged && !sync.current)
            callback.current(u.state.doc.toString());
        }),
      ],
    });
    editor.current = ed;
    return () => {
      ed.destroy();
      editor.current = null;
    };
  }, [isJson, dark, disabled]);
  useEffect(() => {
    const ed = editor.current;
    if (ed && ed.state.doc.toString() !== value) {
      sync.current = true;
      ed.dispatch({
        changes: { from: 0, to: ed.state.doc.length, insert: value },
      });
      sync.current = false;
    }
  }, [value, isJson, dark, disabled]);
  return (
    <div ref={container} className={"editor " + (disabled ? "disabled" : "")} />
  );
}
