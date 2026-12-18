import { Dialog } from "@base-ui/react/dialog";
import { createContext, useContext, useEffect, useRef, useState } from "react";

type Question = {
  title: string;
  message: string;
  action: string;
  danger?: boolean;
  copyText?: string;
};
type Pending = Question & { id: number; resolve: (ok: boolean) => void };
type Ask = (
  title: string,
  message: string,
  action: string,
  danger?: boolean,
) => Promise<boolean>;
export const QuestionContext = createContext<Ask | null>(null);
export function useQuestion() {
  const ask = useContext(QuestionContext);
  if (!ask) throw Error("Thiếu QuestionContext");
  return ask;
}

export function useDialogs() {
  const [pending, setPending] = useState<Pending>();
  const active = useRef<Pending | null>(null);
  const sequence = useRef(0);
  useEffect(
    () => () => {
      active.current?.resolve(false);
      active.current = null;
    },
    [],
  );
  function request(options: Question) {
    return new Promise<boolean>((resolve) => {
      if (active.current) return resolve(false);
      const item = { ...options, id: ++sequence.current, resolve };
      active.current = item;
      setPending(item);
    });
  }
  const ask: Ask = (title, message, action, danger) =>
    request({ title, message, action, danger });
  function manualCopy(text: string) {
    return request({
      title: "Sao chép nội dung",
      message:
        "Trình duyệt chưa cho phép sao chép tự động. Hãy sao chép phần văn bản bên dưới.",
      action: "Đóng",
      copyText: text,
    });
  }
  function finish(ok: boolean) {
    if (!pending || pending !== active.current) return;
    active.current = null;
    setPending(undefined);
    pending.resolve(ok);
  }
  const popup = pending && (
    <Dialog.Root
      key={pending.id}
      open
      onOpenChange={(open) => {
        if (!open) finish(false);
      }}
    >
      <Dialog.Portal>
        <Dialog.Backdrop forceRender className="shade decisionShade" />
        <Dialog.Popup className="modal decision" initialFocus={() => true}>
          <Dialog.Title>{pending.title}</Dialog.Title>
          <Dialog.Description>{pending.message}</Dialog.Description>
          {pending.copyText !== undefined && (
            <textarea
              aria-label="Nội dung cần sao chép"
              rows={6}
              readOnly
              value={pending.copyText}
              onFocus={(e) => e.currentTarget.select()}
            />
          )}
          <div className="row">
            {pending.copyText === undefined && <Dialog.Close>Hủy</Dialog.Close>}
            <button
              className={pending.danger ? "primary danger" : "primary"}
              onClick={() => finish(true)}
            >
              {pending.action}
            </button>
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
  return { ask, manualCopy, popup };
}
