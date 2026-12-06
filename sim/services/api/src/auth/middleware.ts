// Authentication: Bearer token → auth server /introspect → req.principal.
import type { FastifyRequest } from "fastify";
import { bearer } from "../../../../packages/shared/service.ts";
import { HttpError } from "../../../../packages/shared/errors.ts";
import { introspect } from "../clients/auth.ts";
import type { Logger } from "../../../../packages/shared/logger.ts";

export function authenticate(log: Logger) {
  return async (req: FastifyRequest) => {
    const header = req.headers.authorization;
    log.debug({ msg: "auth header", authPrefix: typeof header === "string" ? header.slice(0, 10) : null });
    const token = bearer(req);
    if (!token) throw new HttpError(401, "missing_token");

    const result = await introspect(token);
    if (!result.active) {
      const reason = result.reason === "expired" ? "token_expired" : result.reason === "revoked" ? "token_revoked" : "invalid_token";
      throw new HttpError(401, reason, { tokenId: result.tokenId ?? null });
    }
    req.principal = { userId: result.sub, tokenId: result.tokenId, scopes: result.scopes };
  };
}
