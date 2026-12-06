# Event Api — Tasks

> Implementation plan for [spec.md](spec.md). Do these in order; check off as you go.

- [x] 1. Fastify app + trace/auth middleware + error mapping (`lib/errors.ts`, generic bodies)
- [x] 2. `authz/policy.ts`: canonical check order per endpoint (I1), incl. the intentional I8 host bug
- [x] 3. `db/queries.ts` with debug SQL logging (I12); routes: `/me`, `/me/events` (I4), `/me/invites`, `/events`, `/events/:id`
- [x] 4. `/events/:id/location` via geo client (timeouts, I7, I10) and `POST /events/:id/rsvp` (I5, I6); `/events/:id/attendees`
- [x] 5. Seed rows covering every intricacy (events evt_launch, evt_offsite, evt_boardroom, evt_meetup, evt_retro, evt_workshop, evt_hostonly…)
- [x] 6. Verify: `sim/services/api/test/intricacies.sh` curl script reproduces I1–I12 against the running stack

## Notes
- Implementation details found while writing the KB (2026-12-06). The KB documents these as actual behaviour:
  - Location responses also include `formatted`, `lat` and `lng`.
  - RSVP validates the body (422) before checking event state.
  - Invite checks run in this order: `invite_not_for_user` → `invite_used` → `invite_expired`.
  - Auth slower than 2 s gives 503 `auth_unavailable`.
  - The support token gets 404 `user_not_found` on `GET /me`.
  - Malformed JSON gives 400 before authentication.
  - For tester tokens, the access log's `tokenId` is the raw token string. Tester tokens aren't secrets; the support token logs as `tok_support`.
- `/health` returns `{service, status, deps?, mode?}` (no `version`). The fault-injection state is exposed as `mode`, not `chaos`, so the agent doesn't see sim vocabulary.
- Seed: the expired invite (`inv_GAL8X1SAM`) belongs to Sam, not Dana. Dana's token is expired, so she would hit a 401 before the invite is ever checked.
- Verification: `npm --prefix sim run test:intricacies` (after `sim:reset`) reproduces I1–I12, plus the support-token checks.
