"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { AlertCircleIcon, CheckCircle2Icon, XIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type ToastTone = "success" | "danger";

type ToastLook = "console" | "site";

export type ToastInput = {
  title: string;
  description?: string;
  tone?: ToastTone;
  undoLabel?: string;
  onUndo?: () => void;
};

type Toast = Required<Pick<ToastInput, "title">> & {
  id: number;
  description?: string;
  tone: ToastTone;
  undoLabel?: string;
  onUndo?: () => void;
};

type ToastContextValue = {
  toast: (input: ToastInput) => void;
  dismiss: (id: number) => void;
};

const ToastContext = createContext<ToastContextValue | null>(null);

const AUTO_DISMISS_MS = 5000;
// errors on the participant site stay longer so newcomers can read them
const siteDangerDismissMs = 9000;

export function ToastProvider({
  children,
  look = "console",
}: {
  children: React.ReactNode;
  look?: ToastLook;
}) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const nextId = useRef(1);
  const timers = useRef(new Map<number, ReturnType<typeof setTimeout>>());

  const dismiss = useCallback((id: number) => {
    const timer = timers.current.get(id);
    if (timer) {
      clearTimeout(timer);
      timers.current.delete(id);
    }
    setToasts((current) => current.filter((t) => t.id !== id));
  }, []);

  const toast = useCallback(
    (input: ToastInput) => {
      const id = nextId.current++;
      setToasts((current) => [
        ...current.filter((t) => t.title !== input.title),
        {
          id,
          title: input.title,
          description: input.description,
          tone: input.tone ?? "success",
          undoLabel: input.undoLabel,
          onUndo: input.onUndo,
        },
      ]);
      timers.current.set(
        id,
        setTimeout(
          () => dismiss(id),
          look === "site" && input.tone === "danger"
            ? siteDangerDismissMs
            : AUTO_DISMISS_MS,
        ),
      );
    },
    [dismiss, look],
  );

  useEffect(() => {
    const pending = timers.current;
    return () => {
      for (const timer of pending.values()) clearTimeout(timer);
      pending.clear();
    };
  }, []);

  const value = useMemo(() => ({ toast, dismiss }), [toast, dismiss]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      {look === "site" ? (
        <SiteToastViewport toasts={toasts} onDismiss={dismiss} />
      ) : (
        <ToastViewport toasts={toasts} onDismiss={dismiss} />
      )}
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const context = useContext(ToastContext);
  return context ?? { toast: () => {}, dismiss: () => {} };
}

function ToastViewport({
  toasts,
  onDismiss,
}: {
  toasts: Toast[];
  onDismiss: (id: number) => void;
}) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 bottom-0 z-[60] flex flex-col items-center gap-2 p-4 sm:items-end"
    >
      {toasts.map((t) => (
        <div
          key={t.id}
          className={cn(
            "pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-lg border bg-popover p-3 text-popover-foreground shadow-console",
            t.tone === "success"
              ? "border-status-success-border"
              : "border-status-danger-border",
          )}
        >
          {t.tone === "success" ? (
            <CheckCircle2Icon className="mt-0.5 size-4 shrink-0 text-status-success-dot" />
          ) : (
            <AlertCircleIcon className="mt-0.5 size-4 shrink-0 text-status-danger-dot" />
          )}
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium">{t.title}</p>
            {t.description && (
              <p className="mt-0.5 text-xs text-muted-foreground">
                {t.description}
              </p>
            )}
          </div>
          {t.undoLabel && t.onUndo && (
            <Button
              type="button"
              variant="outline"
              size="xs"
              className="shrink-0"
              onClick={() => {
                t.onUndo?.();
                onDismiss(t.id);
              }}
            >
              {t.undoLabel}
            </Button>
          )}
          <button
            type="button"
            onClick={() => onDismiss(t.id)}
            className="shrink-0 rounded-md p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
            aria-label="Dismiss notification"
          >
            <XIcon className="size-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
}

function SiteToastViewport({
  toasts,
  onDismiss,
}: {
  toasts: Toast[];
  onDismiss: (id: number) => void;
}) {
  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 bottom-0 z-[60] flex flex-col items-center gap-3 px-4 pb-12 sm:items-end sm:px-6"
    >
      {toasts.map((toast) => {
        const danger = toast.tone === "danger";
        return (
          <div
            key={toast.id}
            role={danger ? "alert" : "status"}
            className="pointer-events-auto flex w-full max-w-sm animate-in items-start gap-2.5 rounded-xl border border-black/10 bg-white px-3.5 py-3 font-polysans text-govuk-black shadow-lg shadow-black/10 fade-in slide-in-from-bottom-2 duration-150 motion-reduce:animate-none dark:border-white/10 dark:bg-[#1c1c1c] dark:text-white dark:shadow-black/40"
          >
            {danger ? (
              <AlertCircleIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-govuk-red" />
            ) : (
              <CheckCircle2Icon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-govuk-green dark:text-[#3fbf86]" />
            )}
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium leading-5">{toast.title}</p>
              {toast.description && (
                <p className="mt-0.5 text-sm leading-snug text-black/60 dark:text-white/60">
                  {toast.description}
                </p>
              )}
              {toast.undoLabel && toast.onUndo && (
                <button
                  type="button"
                  onClick={() => {
                    toast.onUndo?.();
                    onDismiss(toast.id);
                  }}
                  className="mt-2 rounded-lg bg-govuk-black px-3 py-1 text-xs font-medium text-white hover:opacity-85 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-govuk-blue dark:bg-[#ecebe8] dark:text-[#0b0c0c]"
                >
                  {toast.undoLabel}
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={() => onDismiss(toast.id)}
              className="-mr-1 -mt-0.5 shrink-0 rounded-md p-1 text-black/50 transition-colors hover:bg-black/5 hover:text-black focus-visible:outline-3 focus-visible:outline-govuk-blue dark:text-white/50 dark:hover:bg-white/10 dark:hover:text-white"
              aria-label="Dismiss notification"
            >
              <XIcon className="size-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
