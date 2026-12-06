import { tracedFetch } from "../../../../packages/shared/trace.ts";
import { HttpError } from "../../../../packages/shared/errors.ts";

const AUTH_URL = process.env.AUTH_URL || "http://localhost:4001";

type Introspection =
  | { active: true; tokenId: string; sub: string; scopes: string[] }
  | { active: false; reason: "expired" | "revoked" | "unknown"; tokenId?: string };

export async function introspect(token: string): Promise<Introspection> {
  let res: Response;
  try {
    res = await tracedFetch(`${AUTH_URL}/introspect`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${process.env.AUTH_INTROSPECT_TOKEN}` },
      body: JSON.stringify({ token }),
      timeoutMs: 2000,
    });
  } catch (err) {
    throw new HttpError(503, "auth_unavailable", { error: String(err) });
  }
  if (!res.ok) throw new HttpError(503, "auth_unavailable", { upstreamStatus: res.status });
  return (await res.json()) as Introspection;
}
