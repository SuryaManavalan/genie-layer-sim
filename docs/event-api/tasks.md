# Event Api — Tasks

> Implementation plan for [spec.md](spec.md). Do these in order; check off as you go.

- [x] 1. Fastify app + trace/auth middleware + error mapping (`lib/errors.ts`, generic bodies)
- [x] 2. `authz/policy.ts`: canonical check order per endpoint (I1), incl. the intentional I8 host bug
- [x] 3. `db/queries.ts` with debug SQL logging (I12); routes: `/me`, `/me/events` (I4), `/me/invites`, `/events`, `/events/:id`
- [x] 4. `/events/:id/location` via geo client (timeouts, I7, I10) and `POST /events/:id/rsvp` (I5, I6); `/events/:id/attendees`
- [x] 5. Seed rows covering every intricacy (events evt_launch, evt_offsite, evt_boardroom, evt_meetup, evt_retro, evt_workshop, evt_hostonly…)
- [x] 6. Verify: `sim/services/api/test/intricacies.sh` curl script reproduces I1–I12 against the running stack

## Notes
- Seed: the expired invite (`inv_GAL8X1SAM`) belongs to Sam, not Dana. Dana's token is expired, so she would hit a 401 before the invite is ever checked.
- Verification: `npm --prefix sim run test:intricacies` (after `sim:reset`) reproduces I1–I12, plus the support-token checks.
