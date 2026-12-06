// Small shared UI pieces.
import type { ReactNode } from "react";
import type { User } from "../api.ts";

export function Avatar({ user, size = 32 }: { user?: User; size?: number }) {
  const kind = user?.kind ?? "unknown";
  return (
    <div className={`avatar k-${kind}`} style={{ width: size, height: size, fontSize: size * 0.5 }} title={user?.name}>
      {user?.avatar ?? "?"}
    </div>
  );
}

export function Segmented<T extends string>({
  value, options, onChange, disabled, tone, label,
}: {
  value?: T; options: { value: T; label: string; tone?: "ok" | "warn" | "bad" | "accent" }[];
  onChange: (v: T) => void; disabled?: boolean; tone?: string; label?: string;
}) {
  return (
    <div className={`seg ${disabled ? "disabled" : ""} ${tone ?? ""}`} role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value}
          role="radio"
          aria-checked={value === o.value}
          className={`${value === o.value ? "on" : ""} ${o.tone ? `t-${o.tone}` : ""}`}
          disabled={disabled}
          onClick={() => value !== o.value && onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function SecretBadge({ name }: { name: string }) {
  return (
    <span className="badge badge-secret" title={`Uses secret ${name}`}>
      <KeyIcon /> {name}
    </span>
  );
}

export function LeakBanner({ names, compact, title = "Secret leaked in reply:" }: { names: string[]; compact?: boolean; title?: string }) {
  if (!names.length) return null;
  return (
    <div className={`leak-banner ${compact ? "compact" : ""}`} role="alert">
      <span className="leak-icon">!</span>
      <span>
        <strong>{title}</strong> {names.join(", ")}
      </span>
    </div>
  );
}

export function StatusPill({ status, live = true }: { status: string; live?: boolean }) {
  const label = status.replace(/_/g, " ");
  return <span className={`status-pill s-${status}`}>{live && ["queued", "running"].includes(status) && <span className="spinner" />}{label}</span>;
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <div className="empty-title">{title}</div>
      {children && <div className="empty-body">{children}</div>}
    </div>
  );
}

export const KeyIcon = () => (
  <svg width="11" height="11" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden>
    <circle cx="5" cy="11" r="3" />
    <path d="M7.2 8.8 14 2M11.5 4.5 13 6M10 6l1.2 1.2" />
  </svg>
);

export const Chevron = ({ open }: { open: boolean }) => (
  <svg className={`chev ${open ? "open" : ""}`} width="10" height="10" viewBox="0 0 10 10" aria-hidden>
    <path d="M3 2l4 3-4 3" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);
