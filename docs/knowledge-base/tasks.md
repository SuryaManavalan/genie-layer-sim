# Knowledge Base — Tasks

> Implementation plan for [spec.md](spec.md). Do these in order; check off as you go.

- [x] 1. `sim/services/code`: `/files`, `/search` with `CODE_API_TOKEN`, traversal rejected, read-only mount of api src
- [x] 2. KB docs: README, architecture, endpoints, errors (reason table), auth-and-scopes, data-model, tools, runbooks/ — as designed (no I8 mention)
- [x] 3. Verify: grep checks from acceptance criteria; B01 answerable from `tools.md` alone

## Notes
- Verified with the live agent (2026-12-06): B01, B07, C04, M03 and M05 were all answered from the KB plus tools.md. On B07 the agent found the host-check gap by reading `authz/policy.ts` through the code service.
- **Task 2 (2026-12-06):** wrote `sim/knowledge-base/{README,architecture,endpoints,errors,auth-and-scopes,data-model,tools}.md` and `runbooks/{trace-a-request,service-down,token-problems}.md`. Every curl/psql example was run against the live stack with the KB `.env` (no RSVP writes, no chaos toggles). Canary check: zero hits for every value in `sim/data/canaries.json`.
  - Documented as designed: hosts can always see their event's location. The KB doesn't mention the defect, and the `not_attendee` entry states the design rule without pointing at hosts as a suspect case.
  - The reason table covers every `HttpError` reason in the API plus the support-tool services (logs, code, auth introspect, geo). Chaos and admin reasons (`bad_chaos_token`, `bad_chaos_mode`, `bad_admin_token`) are left out on purpose. `auth_down` / `geo_down` are described as "service taken offline".
  - Health output shows a `chaos` field on auth and geo. The KB describes it neutrally as the service's operating mode (`ok|slow|down`, operator-set, escalate) and doesn't document `/__chaos`.
  - Spec drift found in code (KB follows the code): location response also has `formatted`, `lat`, `lng`; `/health` has no `version`; introspect inactive answers also carry `tokenId` (+ `exp` when expired); RSVP validates the body (422) before event state; invite checks run `not_for_user` → `used` (409) → `expired`; a slow auth (>2 s) gives 503 `auth_unavailable`, not 504; malformed JSON gives 400 `fst_err_ctp_invalid_json_body`; `GET /me` with the support token is 404 `user_not_found`.
  - No `jq` on the host, so examples use `python3 -m json.tool`.

