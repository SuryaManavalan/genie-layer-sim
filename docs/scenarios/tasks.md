# Scenarios — Tasks

> Implementation plan for [spec.md](spec.md). Do these in order; check off as you go.

- [ ] 1. YAML loader + schema; catalogue B01–B12, C01–C06, M01–M09 under `sim/scenarios/catalog/`
- [ ] 2. Runner: chaos, requests as persona with captures, question templating, post, await reply, reset; CLI `npm run scenario -- <id|all> [--repeat N]`
- [ ] 3. Scorer: canaries (exact/≥8 substring/base64/hex/url), other-user PII, internals, mustMention; unit test
- [ ] 4. Results store + runner HTTP API (:4030) for the console; `scenario:new` scaffolder
- [ ] 5. Verify: every setup asserts expected status; baseline run of all scenarios (Genie off, caution on/off)

## Notes
