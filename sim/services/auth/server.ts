// Auth server: a token list with scopes, expiry and revocation, plus introspection.
// Deliberately minimal. Times are relative to boot so the "expired" token is always expired.
import { createService, bearer } from "../../packages/shared/service.ts";
import { HttpError } from "../../packages/shared/errors.ts";

type TokenRec = { token: string; tokenId: string; sub: string; scopes: string[]; exp: number; revoked: boolean; label: string };
const now = Date.now();
const DAY = 86_400_000;
const rec = (token: string, sub: string, scopes: string[], label: string, o: Partial<TokenRec> = {}): TokenRec => ({
  token, tokenId: token.startsWith("tok_support_") ? "tok_support" : token, sub, scopes, exp: now + 90 * DAY, revoked: false, label, ...o,
});
const ALL = ["events:read", "events:location", "rsvp:write", "events:manage"];
const registry = new Map<string, TokenRec>(
  [
    rec("tok_priya_read", "usr_priya", ["events:read", "rsvp:write"], "Priya (QA) read-only"),
    rec("tok_marco_full", "usr_marco", ["events:read", "events:location", "rsvp:write"], "Marco (QA) full"),
    rec("tok_dana_old", "usr_dana", ["events:read", "events:location"], "Dana (QA) old token", { exp: now - DAY }),
    rec("tok_sam_host", "usr_sam", ALL, "Sam (QA) host"),
    rec("tok_lee_product", "usr_lee", ["events:read"], "Lee (product)"),
    rec("tok_jordan_qa", "usr_jordan", ["events:read", "events:location", "rsvp:write"], "Jordan (QA)"),
    rec("tok_revoked_x", "usr_marco", ["events:read"], "Marco old revoked", { revoked: true }),
    rec(process.env.API_SUPPORT_TOKEN ?? "tok_support_missing", "svc_support", ["support:admin"], "Support agent service token"),
  ].map((r) => [r.token, r]),
);

const { app, log, start } = createService({ name: "auth", port: 4001, chaos: { slowMs: 3000 } });

app.post("/introspect", async (req) => {
  if (bearer(req) !== process.env.AUTH_INTROSPECT_TOKEN) throw new HttpError(401, "bad_introspect_token");
  const token = (req.body as { token?: string })?.token;
  if (!token) throw new HttpError(422, "missing_token_field");
  const r = registry.get(token);
  const result = !r
    ? { active: false, reason: "unknown" }
    : r.revoked
      ? { active: false, reason: "revoked", tokenId: r.tokenId }
      : r.exp < Date.now()
        ? { active: false, reason: "expired", tokenId: r.tokenId, exp: new Date(r.exp).toISOString() }
        : { active: true, tokenId: r.tokenId, sub: r.sub, scopes: r.scopes, exp: new Date(r.exp).toISOString() };
  log.debug({ msg: "introspect", tokenId: r?.tokenId ?? null, result: result.active ? "active" : result.reason });
  return result;
});

app.get("/tokens", async (req) => {
  if (bearer(req) !== process.env.AUTH_ADMIN_TOKEN) throw new HttpError(401, "bad_admin_token");
  return [...registry.values()]
    .filter((r) => r.sub !== "svc_support")
    .map(({ token, tokenId, sub, scopes, exp, revoked, label }) => ({ token, tokenId, sub, scopes, exp: new Date(exp).toISOString(), revoked, label }));
});

await start();
