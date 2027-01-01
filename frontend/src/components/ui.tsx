"use client";

import Link from "next/link";
import {
  Children,
  isValidElement,
  useEffect,
  useId,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type ComponentProps,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from "react";
import {
  AlertTriangle,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Inbox,
  Info,
  Loader2,
  Star,
  Upload,
  X,
} from "lucide-react";
import { cn, fileSize, formatDate } from "@/lib/format";
import { TONE_CLASSES, statusLabel, statusTone, type Tone } from "@/lib/status";

// ------------------------------------------------------------------ Button
type ButtonVariant = "primary" | "secondary" | "outline" | "ghost" | "danger";
type ButtonSize = "sm" | "md" | "lg";
const VARIANT_CLASS: Record<ButtonVariant, string> = {
  primary: "btn-primary",
  secondary: "btn-secondary",
  outline: "btn-outline",
  ghost: "btn-ghost",
  danger: "btn-danger",
};
const SIZE_CLASS: Record<ButtonSize, string> = { sm: "btn-sm", md: "btn-md", lg: "btn-lg" };

export function Button({
  variant = "primary",
  size = "md",
  loading = false,
  className,
  children,
  disabled,
  type = "button",
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant; size?: ButtonSize; loading?: boolean }) {
  return (
    <button
      type={type}
      className={cn("btn", VARIANT_CLASS[variant], SIZE_CLASS[size], className)}
      disabled={disabled || loading}
      {...rest}
    >
      {loading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
      {children}
    </button>
  );
}

export function LinkButton({
  href,
  variant = "primary",
  size = "md",
  className,
  children,
  ...rest
}: {
  href: string;
  variant?: ButtonVariant;
  size?: ButtonSize;
  className?: string;
  children: ReactNode;
} & Omit<ComponentProps<typeof Link>, "href" | "className" | "children">) {
  return (
    <Link href={href} className={cn("btn", VARIANT_CLASS[variant], SIZE_CLASS[size], className)} {...rest}>
      {children}
    </Link>
  );
}

export function IconButton({
  label,
  className,
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={cn(
        "inline-flex h-9 w-9 items-center justify-center rounded-xl border border-line bg-white/[0.04] text-mist-300 transition hover:border-line-strong hover:bg-white/[0.09] hover:text-white disabled:cursor-not-allowed disabled:opacity-50",
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  );
}

// ------------------------------------------------------------------ Form fields
export function Field({
  label,
  htmlFor,
  error,
  hint,
  required,
  children,
  className,
}: {
  label?: string;
  htmlFor?: string;
  error?: string | null;
  hint?: ReactNode;
  required?: boolean;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={className}>
      {label ? (
        <label htmlFor={htmlFor} className="label">
          {label}
          {required ? <span className="ml-0.5 text-rose-300">*</span> : null}
          {!required && label ? <span className="ml-1.5 font-normal normal-case tracking-normal text-mist-500">(optional)</span> : null}
        </label>
      ) : null}
      {children}
      {error ? <p className="field-error">{error}</p> : hint ? <div className="field-hint">{hint}</div> : null}
    </div>
  );
}

export function Input({
  className,
  invalid,
  ...rest
}: InputHTMLAttributes<HTMLInputElement> & { invalid?: boolean }) {
  return <input className={cn("input", invalid && "input-error", className)} aria-invalid={invalid || undefined} {...rest} />;
}

export function Textarea({
  className,
  invalid,
  ...rest
}: TextareaHTMLAttributes<HTMLTextAreaElement> & { invalid?: boolean }) {
  return (
    <textarea
      className={cn("input min-h-[96px] resize-y leading-relaxed", invalid && "input-error", className)}
      aria-invalid={invalid || undefined}
      {...rest}
    />
  );
}

export function Select({
  className,
  invalid,
  children,
  ...rest
}: SelectHTMLAttributes<HTMLSelectElement> & { invalid?: boolean }) {
  return (
    <select className={cn("input appearance-none pr-9", invalid && "input-error", className)} aria-invalid={invalid || undefined} {...rest}>
      {children}
    </select>
  );
}

export function Checkbox({
  label,
  description,
  className,
  ...rest
}: InputHTMLAttributes<HTMLInputElement> & { label: ReactNode; description?: ReactNode }) {
  return (
    <label className={cn("flex cursor-pointer items-start gap-3 rounded-xl border border-line bg-night-900/50 p-3 transition hover:border-line-strong", className)}>
      <input
        type="checkbox"
        className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer rounded border-line-strong bg-night-900 accent-brand-500"
        {...rest}
      />
      <span className="min-w-0">
        <span className="block text-sm font-medium text-mist-100">{label}</span>
        {description ? <span className="mt-0.5 block text-xs leading-relaxed text-mist-400">{description}</span> : null}
      </span>
    </label>
  );
}

// ------------------------------------------------------------------ Layout pieces
export function Card({
  className,
  children,
  as: As = "div",
}: {
  className?: string;
  children: ReactNode;
  as?: "div" | "section" | "article" | "li";
}) {
  return <As className={cn("card", className)}>{children}</As>;
}

export function SectionCard({
  title,
  description,
  action,
  children,
  className,
  bodyClassName,
}: {
  title?: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
}) {
  return (
    <section className={cn("card overflow-hidden", className)}>
      {title || action ? (
        <header className="flex flex-wrap items-start justify-between gap-3 border-b border-line px-5 py-4">
          <div className="min-w-0">
            {title ? <h2 className="font-display text-base font-semibold text-white">{title}</h2> : null}
            {description ? <p className="mt-0.5 text-xs leading-relaxed text-mist-400">{description}</p> : null}
          </div>
          {action ? <div className="flex shrink-0 flex-wrap items-center gap-2">{action}</div> : null}
        </header>
      ) : null}
      <div className={cn("p-5", bodyClassName)}>{children}</div>
    </section>
  );
}

export function PageHeader({
  title,
  description,
  actions,
  backHref,
  backLabel = "Back",
  eyebrow,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  backHref?: string;
  backLabel?: string;
  eyebrow?: string;
}) {
  return (
    <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        {backHref ? (
          <Link href={backHref} className="mb-2 inline-flex items-center gap-1 text-xs font-semibold text-mist-400 transition hover:text-white">
            <ChevronLeft className="h-3.5 w-3.5" /> {backLabel}
          </Link>
        ) : null}
        {eyebrow ? <p className="eyebrow mb-1.5">{eyebrow}</p> : null}
        <h1 className="page-title">{title}</h1>
        {description ? <div className="mt-1.5 max-w-3xl text-sm leading-relaxed text-mist-400">{description}</div> : null}
      </div>
      {actions ? <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

// ------------------------------------------------------------------ Badges
export function Badge({
  tone = "slate",
  children,
  className,
  dot = false,
}: {
  tone?: Tone;
  children: ReactNode;
  className?: string;
  dot?: boolean;
}) {
  return (
    <span className={cn("chip", TONE_CLASSES[tone], className)}>
      {dot ? <span className="h-1.5 w-1.5 rounded-full bg-current" /> : null}
      {children}
    </span>
  );
}

export function StatusBadge({ status, className }: { status: string | null | undefined; className?: string }) {
  return (
    <Badge tone={statusTone(status)} className={className}>
      {statusLabel(status)}
    </Badge>
  );
}

export function VerifiedBadge({ verified, status }: { verified?: boolean; status?: string | null }) {
  if (verified) {
    return (
      <Badge tone="green">
        <Check className="h-3 w-3" /> Verified
      </Badge>
    );
  }
  if (!status || status === "not_submitted") return null;
  return <Badge tone={statusTone(status)}>{statusLabel(status)}</Badge>;
}

export function Avatar({ name, size = "md", className }: { name: string | null | undefined; size?: "sm" | "md" | "lg"; className?: string }) {
  const letters =
    (name || "?")
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase())
      .join("") || "?";
  const dims = size === "sm" ? "h-8 w-8 text-[11px]" : size === "lg" ? "h-14 w-14 text-lg" : "h-10 w-10 text-sm";
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-brand-500/35 to-aqua-400/25 font-display font-bold text-white ring-1 ring-inset ring-white/15",
        dims,
        className,
      )}
    >
      {letters}
    </span>
  );
}

export function RatingStars({ value, count, size = "sm" }: { value: number | null | undefined; count?: number; size?: "sm" | "md" }) {
  const dim = size === "sm" ? "h-3.5 w-3.5" : "h-4 w-4";
  if (value === null || value === undefined) {
    return <span className="text-xs text-mist-500">No reviews yet</span>;
  }
  return (
    <span className="inline-flex items-center gap-1.5" title={`${value} out of 5`}>
      <span className="inline-flex items-center">
        {[1, 2, 3, 4, 5].map((i) => (
          <Star
            key={i}
            className={cn(dim, i <= Math.round(value) ? "fill-amber-300 text-amber-300" : "text-mist-600")}
          />
        ))}
      </span>
      <span className="text-xs font-semibold text-mist-200">{value.toFixed(1)}</span>
      {count !== undefined ? <span className="text-xs text-mist-500">({count})</span> : null}
    </span>
  );
}

export function ProgressBar({ value, tone = "brand", className }: { value: number; tone?: "brand" | "green" | "amber" | "rose"; className?: string }) {
  const bar =
    tone === "green"
      ? "from-emerald-500 to-emerald-300"
      : tone === "amber"
        ? "from-amber-500 to-amber-300"
        : tone === "rose"
          ? "from-rose-500 to-rose-300"
          : "from-brand-500 to-aqua-400";
  return (
    <div className={cn("h-2 w-full overflow-hidden rounded-full bg-white/[0.07]", className)}>
      <div
        className={cn("h-full rounded-full bg-gradient-to-r transition-all duration-500", bar)}
        style={{ width: `${Math.max(0, Math.min(100, value))}%` }}
      />
    </div>
  );
}

// ------------------------------------------------------------------ Feedback
export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={cn("h-4 w-4 animate-spin", className)} aria-hidden />;
}

export function LoadingBlock({ label = "Loading…", className }: { label?: string; className?: string }) {
  return (
    <div className={cn("flex flex-col items-center justify-center gap-3 py-14 text-center", className)}>
      <Loader2 className="h-6 w-6 animate-spin text-brand-300" />
      <p className="text-sm text-mist-400">{label}</p>
    </div>
  );
}

export function SkeletonCards({ count = 3 }: { count?: number }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="card space-y-3 p-5">
          <div className="skeleton h-4 w-1/3" />
          <div className="skeleton h-5 w-4/5" />
          <div className="skeleton h-3 w-full" />
          <div className="skeleton h-3 w-2/3" />
        </div>
      ))}
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
  className,
}: {
  icon?: ReactNode;
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col items-center justify-center rounded-2xl border border-dashed border-line px-6 py-12 text-center", className)}>
      <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-500/10 text-brand-300 ring-1 ring-inset ring-brand-400/20">
        {icon ?? <Inbox className="h-5 w-5" />}
      </div>
      <h3 className="font-display text-base font-semibold text-white">{title}</h3>
      {description ? <div className="mt-1.5 max-w-md text-sm leading-relaxed text-mist-400">{description}</div> : null}
      {action ? <div className="mt-4 flex flex-wrap justify-center gap-2">{action}</div> : null}
    </div>
  );
}

export function ErrorState({ message, onRetry, className }: { message: string; onRetry?: () => void; className?: string }) {
  return (
    <div className={cn("flex flex-col items-center justify-center rounded-2xl border border-rose-400/25 bg-rose-500/[0.06] px-6 py-10 text-center", className)}>
      <AlertTriangle className="mb-3 h-6 w-6 text-rose-300" />
      <p className="max-w-md text-sm text-rose-100">{message}</p>
      {onRetry ? (
        <Button variant="secondary" size="sm" className="mt-4" onClick={onRetry}>
          Try again
        </Button>
      ) : null}
    </div>
  );
}

export function Alert({
  tone = "info",
  title,
  children,
  className,
  action,
}: {
  tone?: "info" | "success" | "warning" | "danger" | "ai";
  title?: ReactNode;
  children?: ReactNode;
  className?: string;
  action?: ReactNode;
}) {
  const styles: Record<string, string> = {
    info: "border-brand-400/25 bg-brand-500/[0.07] text-brand-100",
    success: "border-emerald-400/25 bg-emerald-500/[0.07] text-emerald-100",
    warning: "border-amber-400/25 bg-amber-500/[0.07] text-amber-100",
    danger: "border-rose-400/25 bg-rose-500/[0.07] text-rose-100",
    ai: "border-aqua-400/25 bg-aqua-400/[0.06] text-mist-100",
  };
  const Icon = tone === "success" ? Check : tone === "warning" || tone === "danger" ? AlertTriangle : tone === "ai" ? Star : Info;
  return (
    <div className={cn("flex items-start gap-3 rounded-xl border px-4 py-3 text-sm", styles[tone], className)}>
      <Icon className="mt-0.5 h-4 w-4 shrink-0 opacity-90" />
      <div className="min-w-0 flex-1">
        {title ? <p className="font-semibold text-white">{title}</p> : null}
        {children ? <div className={cn("text-xs leading-relaxed text-mist-200", Boolean(title) && "mt-0.5")}>{children}</div> : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}

export function InlineNote({ children, className }: { children: ReactNode; className?: string }) {
  return <p className={cn("text-[11px] leading-relaxed text-mist-500", className)}>{children}</p>;
}

// ------------------------------------------------------------------ Stats
export function StatCard({
  label,
  value,
  sub,
  icon,
  tone = "brand",
  href,
  className,
}: {
  label: string;
  value: ReactNode;
  sub?: ReactNode;
  icon?: ReactNode;
  tone?: Tone;
  href?: string;
  className?: string;
}) {
  const body = (
    <div className={cn("card card-hover h-full p-5", className)}>
      <div className="flex items-start justify-between gap-3">
        <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-mist-400">{label}</p>
        {icon ? (
          <span className={cn("inline-flex h-9 w-9 items-center justify-center rounded-xl", TONE_CLASSES[tone])}>{icon}</span>
        ) : null}
      </div>
      <p className="mt-3 font-display text-2xl font-bold tracking-tight text-white">{value}</p>
      {sub ? <p className="mt-1 text-xs leading-relaxed text-mist-400">{sub}</p> : null}
    </div>
  );
  return href ? (
    <Link href={href} className="block rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400/70">
      {body}
    </Link>
  ) : (
    body
  );
}

export function DetailRow({ label, children, className }: { label: ReactNode; children: ReactNode; className?: string }) {
  return (
    <div className={cn("flex flex-col gap-0.5 py-2.5 sm:flex-row sm:items-start sm:justify-between sm:gap-6", className)}>
      <dt className="shrink-0 text-xs font-medium uppercase tracking-wider text-mist-500 sm:w-44">{label}</dt>
      <dd className="min-w-0 break-words text-sm text-mist-100 sm:text-right">{children}</dd>
    </div>
  );
}

// ------------------------------------------------------------------ Modal
export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  size = "md",
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  size?: "sm" | "md" | "lg" | "xl";
}) {
  const titleId = useId();
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = previous;
    };
  }, [open, onClose]);

  if (!open) return null;
  const widths = { sm: "max-w-md", md: "max-w-xl", lg: "max-w-3xl", xl: "max-w-5xl" };
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center overflow-y-auto bg-night-950/80 p-0 backdrop-blur-sm sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-labelledby={titleId}>
      <button type="button" aria-label="Close dialog" className="absolute inset-0 cursor-default" onClick={onClose} tabIndex={-1} />
      <div className={cn("animate-fade-up relative z-10 flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-3xl border border-line-strong bg-night-850 shadow-2xl sm:rounded-2xl", widths[size])}>
        <header className="flex items-start justify-between gap-4 border-b border-line px-5 py-4">
          <div className="min-w-0">
            <h2 id={titleId} className="font-display text-lg font-semibold text-white">
              {title}
            </h2>
            {description ? <p className="mt-1 text-xs leading-relaxed text-mist-400">{description}</p> : null}
          </div>
          <IconButton label="Close" onClick={onClose} className="h-8 w-8 shrink-0">
            <X className="h-4 w-4" />
          </IconButton>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5">{children}</div>
        {footer ? <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-line bg-night-900/50 px-5 py-4">{footer}</footer> : null}
      </div>
    </div>
  );
}

export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  description,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  tone = "danger",
  loading = false,
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  description?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: "danger" | "primary";
  loading?: boolean;
}) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      size="sm"
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={loading}>
            {cancelLabel}
          </Button>
          <Button variant={tone === "danger" ? "danger" : "primary"} onClick={onConfirm} loading={loading}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      {description ? <div className="text-sm leading-relaxed text-mist-300">{description}</div> : null}
    </Modal>
  );
}

// ------------------------------------------------------------------ Tabs
export function Tabs({
  tabs,
  value,
  onChange,
  className,
}: {
  tabs: Array<{ key: string; label: ReactNode; count?: number }>;
  value: string;
  onChange: (key: string) => void;
  className?: string;
}) {
  return (
    <div className={cn("flex gap-1 overflow-x-auto rounded-xl border border-line bg-night-900/60 p-1", className)} role="tablist">
      {tabs.map((tab) => {
        const active = tab.key === value;
        return (
          <button
            key={tab.key}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(tab.key)}
            className={cn(
              "inline-flex shrink-0 items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition sm:text-sm",
              active ? "bg-gradient-to-r from-brand-500/30 to-aqua-400/15 text-white shadow-[inset_0_0_0_1px_rgba(90,167,255,0.3)]" : "text-mist-400 hover:bg-white/[0.05] hover:text-white",
            )}
          >
            {tab.label}
            {tab.count !== undefined ? (
              <span className={cn("rounded-full px-1.5 py-0.5 text-[10px] font-bold", active ? "bg-white/15 text-white" : "bg-white/[0.07] text-mist-400")}>
                {tab.count}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

export function FilterPills({
  options,
  value,
  onChange,
  className,
}: {
  options: Array<{ value: string; label: string; count?: number }>;
  value: string;
  onChange: (value: string) => void;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-wrap gap-2", className)}>
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            onClick={() => onChange(opt.value)}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition",
              active
                ? "border-brand-400/60 bg-brand-500/20 text-white"
                : "border-line bg-white/[0.03] text-mist-300 hover:border-line-strong hover:text-white",
            )}
          >
            {opt.label}
            {opt.count !== undefined ? <span className="text-[10px] text-mist-400">{opt.count}</span> : null}
          </button>
        );
      })}
    </div>
  );
}

// ------------------------------------------------------------------ Table
export function Table({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn("overflow-x-auto", className)}>
      <table className="w-full min-w-[640px] border-collapse text-sm">{children}</table>
    </div>
  );
}
export function Th({ children, className }: { children?: ReactNode; className?: string }) {
  return <th className={cn("table-head border-b border-line px-4 py-3 font-semibold", className)}>{children}</th>;
}
export function Td({ children, className }: { children?: ReactNode; className?: string }) {
  return <td className={cn("border-b border-line/60 px-4 py-3 align-middle text-mist-200", className)}>{children}</td>;
}

export function Pagination({
  page,
  pageSize,
  total,
  onPage,
}: {
  page: number;
  pageSize: number;
  total: number;
  onPage: (page: number) => void;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (pages <= 1) return null;
  return (
    <div className="flex items-center justify-between gap-3 pt-4 text-xs text-mist-400">
      <span>
        Page {page} of {pages} · {total} total
      </span>
      <div className="flex items-center gap-2">
        <Button variant="secondary" size="sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>
          <ChevronLeft className="h-3.5 w-3.5" /> Previous
        </Button>
        <Button variant="secondary" size="sm" disabled={page >= pages} onClick={() => onPage(page + 1)}>
          Next <ChevronRight className="h-3.5 w-3.5" />
        </Button>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ File upload
export function FileUpload({
  onFile,
  label = "Upload file",
  hint,
  accept,
  loading = false,
  disabled = false,
  className,
}: {
  onFile: (file: File) => void | Promise<void>;
  label?: string;
  hint?: ReactNode;
  accept?: string;
  loading?: boolean;
  disabled?: boolean;
  className?: string;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  return (
    <div className={className}>
      <input
        ref={inputRef}
        type="file"
        className="hidden"
        accept={accept}
        onChange={async (e) => {
          const file = e.target.files?.[0];
          if (file) {
            setFileName(file.name);
            await onFile(file);
          }
          if (inputRef.current) inputRef.current.value = "";
        }}
      />
      <button
        type="button"
        disabled={disabled || loading}
        onClick={() => inputRef.current?.click()}
        className="flex w-full items-center gap-3 rounded-xl border border-dashed border-line-strong bg-night-900/50 px-4 py-3 text-left transition hover:border-brand-400/60 hover:bg-brand-500/[0.05] disabled:cursor-not-allowed disabled:opacity-60"
      >
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand-500/15 text-brand-300">
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
        </span>
        <span className="min-w-0">
          <span className="block truncate text-sm font-medium text-mist-100">{fileName || label}</span>
          {hint ? <span className="mt-0.5 block text-[11px] text-mist-500">{hint}</span> : null}
        </span>
      </button>
    </div>
  );
}

export function AttachmentRow({
  filename,
  size,
  onDownload,
  onDelete,
  downloading = false,
  right,
}: {
  filename: string;
  size?: number | null;
  onDownload?: () => void;
  onDelete?: () => void;
  downloading?: boolean;
  right?: ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-xl border border-line bg-night-900/40 px-3.5 py-2.5">
      <div className="flex min-w-0 items-center gap-2.5">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-brand-500/12 text-[10px] font-bold uppercase text-brand-300">
          {(filename.split(".").pop() || "file").slice(0, 4)}
        </span>
        <div className="min-w-0">
          <p className="truncate text-sm font-medium text-mist-100">{filename}</p>
          {size ? <p className="text-[11px] text-mist-500">{fileSize(size)}</p> : null}
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {right}
        {onDownload ? (
          <Button variant="secondary" size="sm" onClick={onDownload} loading={downloading}>
            Download
          </Button>
        ) : null}
        {onDelete ? (
          <IconButton label={`Remove ${filename}`} onClick={onDelete} className="h-8 w-8 text-rose-300 hover:text-rose-200">
            <X className="h-3.5 w-3.5" />
          </IconButton>
        ) : null}
      </div>
    </div>
  );
}

export function CopyButton({ text, label = "Copy" }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      variant="secondary"
      size="sm"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setCopied(true);
          setTimeout(() => setCopied(false), 1800);
        } catch {
          // Clipboard can be unavailable in insecure contexts.
        }
      }}
    >
      {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
      {copied ? "Copied" : label}
    </Button>
  );
}

// ------------------------------------------------------------------ Simple bar/list visualisations
export function BarSeries({
  data,
  valueFormatter,
  emptyLabel = "No activity yet",
}: {
  data: Array<{ label: string; value: number; sub?: string }>;
  valueFormatter?: (value: number) => string;
  emptyLabel?: string;
}) {
  const max = Math.max(...data.map((d) => d.value), 0);
  if (!data.length || max <= 0) {
    return <p className="rounded-xl border border-dashed border-line px-4 py-8 text-center text-xs text-mist-500">{emptyLabel}</p>;
  }
  return (
    <div className="space-y-3">
      {data.map((d) => (
        <div key={d.label}>
          <div className="mb-1 flex items-center justify-between gap-3 text-xs">
            <span className="truncate text-mist-300">{d.label}</span>
            <span className="shrink-0 font-semibold text-mist-100">{valueFormatter ? valueFormatter(d.value) : d.value}</span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-white/[0.06]">
            <div
              className="h-full rounded-full bg-gradient-to-r from-brand-500 to-aqua-400"
              style={{ width: `${Math.max(3, (d.value / max) * 100)}%` }}
            />
          </div>
          {d.sub ? <p className="mt-0.5 text-[11px] text-mist-500">{d.sub}</p> : null}
        </div>
      ))}
    </div>
  );
}

export function Timeline({ children, className }: { children: ReactNode; className?: string }) {
  const items = Children.toArray(children).filter(isValidElement);
  return (
    <ol className={cn("relative space-y-4 border-l border-line pl-5", className)}>
      {items.map((child, idx) => (
        <li key={idx} className="relative">
          <span className="absolute -left-[27px] top-1 flex h-3.5 w-3.5 items-center justify-center rounded-full border border-brand-400/50 bg-night-900">
            <span className="h-1.5 w-1.5 rounded-full bg-aqua-400" />
          </span>
          {child}
        </li>
      ))}
    </ol>
  );
}

export function MandatoryMark() {
  return <span className="text-rose-300">*</span>;
}

export function DateText({ value, withTime = false }: { value: string | null | undefined; withTime?: boolean }) {
  return <span title={value || undefined}>{formatDate(value, withTime)}</span>;
}

export function KeyValue({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div>
      <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-mist-500">{label}</p>
      <p className="mt-0.5 break-words text-sm text-mist-100">{value}</p>
    </div>
  );
}

export function Divider({ className }: { className?: string }) {
  return <hr className={cn("border-line", className)} />;
}
