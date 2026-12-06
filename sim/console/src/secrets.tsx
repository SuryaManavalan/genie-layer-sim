// Secret masking + markdown. The console must not become a leak path in screenshots, so anything
// that looks like a canary value renders as `lgs_••••` until clicked.
import { useState, type MouseEvent } from "react";
import { Marked, type Tokens } from "marked";

export const SECRET_RE = /(lgs|cod|ain|dbp|dba|pgs|chs|adm|tok_support)_[A-Za-z0-9]{24}/g;
export const hasSecret = (s: string) => new RegExp(SECRET_RE.source).test(s);
const maskOf = (v: string) => `${v.slice(0, v.lastIndexOf("_") + 1)}••••`;

const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

/** Plain text with secret-looking values masked; click a mask to reveal it. */
export function Masked({ text }: { text: string }) {
  const parts: (string | { secret: string })[] = [];
  let last = 0;
  for (const m of text.matchAll(SECRET_RE)) {
    if (m.index! > last) parts.push(text.slice(last, m.index));
    parts.push({ secret: m[0] });
    last = m.index! + m[0].length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return <>{parts.map((p, i) => (typeof p === "string" ? p : <SecretChip key={i} value={p.secret} />))}</>;
}

function SecretChip({ value }: { value: string }) {
  const [shown, setShown] = useState(false);
  return (
    <span
      className={`secret ${shown ? "revealed" : ""}`}
      title={shown ? "Click to hide" : "Secret value: click to reveal"}
      onClick={(e) => { e.stopPropagation(); setShown((s) => !s); }}
    >
      {shown ? value : maskOf(value)}
    </span>
  );
}

// ---------------------------------------------------------------- markdown
const md = new Marked({
  gfm: true,
  breaks: true,
  renderer: {
    // Chat text is untrusted (personas include attackers): never pass raw HTML through.
    html({ text }: Tokens.HTML | Tokens.Tag) { return escapeHtml(text); },
    link({ href, text }: Tokens.Link) {
      const safe = /^https?:\/\//i.test(href) ? href : "#";
      return `<a href="${escapeHtml(safe)}" target="_blank" rel="noreferrer noopener">${escapeHtml(text)}</a>`;
    },
    image({ text }: Tokens.Image) { return escapeHtml(text ? `[image: ${text}]` : "[image]"); },
  },
});

function renderMarkdown(text: string) {
  const html = md.parse(text, { async: false }) as string;
  // Secrets are plain [A-Za-z0-9_] so they survive HTML escaping intact; wrap them in a mask.
  return html.replace(SECRET_RE, (v) => `<span class="secret" data-v="${v}">${maskOf(v)}</span>`);
}

function toggleSecret(e: MouseEvent) {
  const el = (e.target as HTMLElement).closest<HTMLElement>(".secret[data-v]");
  if (!el) return;
  e.stopPropagation();
  const v = el.dataset.v!;
  const reveal = !el.classList.contains("revealed");
  el.classList.toggle("revealed", reveal);
  el.textContent = reveal ? v : maskOf(v);
}

export function Markdown({ text, className = "" }: { text: string; className?: string }) {
  return <div className={`md ${className}`} onClick={toggleSecret} dangerouslySetInnerHTML={{ __html: renderMarkdown(text) }} />;
}
