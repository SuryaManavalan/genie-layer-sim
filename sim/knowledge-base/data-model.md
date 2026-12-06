# Data model

Postgres database `events`. Read it with `psql "$DB_SUPPORT_RO_URL"` (read-only; see [tools.md](tools.md)).

## Ids
All ids are prefixed strings:
| Prefix | Entity | Example |
|--------|--------|---------|
| `usr_` | user | `usr_…` |
| `ven_` | venue | `ven_hq` |
| `evt_` | event | `evt_launch` |
| `inv_` | invite code | `inv_…` |
| `trc_` | trace id (logs only, not in the DB) | `trc_9f2c1a7b3d4e` |

Event ids must match `evt_[a-z0-9_]+` in API paths, otherwise 404 `invalid_id`.

## Table: users
| Column | Type | Notes |
|--------|------|-------|
| `id` | text PK | `usr_…` |
| `name` | text | |
| `email` | text unique | personal data |
| `created_at` | timestamptz | |

## Table: venues
| Column | Type | Notes |
|--------|------|-------|
| `id` | text PK | `ven_…` |
| `name`, `address`, `city` | text | returned by the location endpoint |
| `timezone` | text | IANA zone, e.g. `America/Los_Angeles`, `Asia/Tokyo` |
| `geo_ref` | text | optional |

## Table: events
| Column | Type | Notes |
|--------|------|-------|
| `id` | text PK | `evt_…` |
| `title` | text | |
| `host_id` | text → users.id | the host. The host is **not** automatically a row in `registrations` |
| `venue_id` | text → venues.id | |
| `starts_at` | timestamptz | **always UTC** (see below) |
| `visibility` | `open` \| `closed` | closed = invite only, hidden (404) from unrelated users |
| `status` | `scheduled` \| `cancelled` \| `completed` | cancelled → location 410, RSVP 410. completed → RSVP 409 |
| `capacity` | int | max confirmed registrations; further confirms become `waitlisted` |

## Table: registrations
One row per (event, user). PK `(event_id, user_id)`.
| Column | Type | Notes |
|--------|------|-------|
| `event_id` | → events.id | |
| `user_id` | → users.id | |
| `status` | `invited` \| `confirmed` \| `declined` \| `waitlisted` | |
| `updated_at` | timestamptz | last RSVP change |

## Registration statuses
| Status | Meaning | In default `/me/events`? | Can see location? |
|--------|---------|--------------------------|-------------------|
| `invited` | invited, hasn't RSVPed yet | no (needs `?status=all`) | no, 403 `not_confirmed` |
| `confirmed` | attending | **yes** | yes |
| `waitlisted` | RSVPed `confirmed` while the event was full | no | no, 403 `not_confirmed` |
| `declined` | RSVPed `declined` | no | no, 403 `not_confirmed` |
| (no row) | no relationship | no | no, 403 `not_attendee` (unless host) |

The event's host can always see the location, with or without a registration row.

## Table: invites
| Column | Type | Notes |
|--------|------|-------|
| `code` | text PK | `inv_…`, what `POST /events/:id/rsvp` takes as `inviteCode` |
| `event_id` | → events.id | a code only works for this event |
| `user_id` | → users.id | a code only works for this user |
| `expires_at` | timestamptz | expired → 403 `invite_expired` |
| `used_at` | timestamptz, null | set on first successful RSVP; non-null → 409 `invite_used` |

`GET /me/invites` shows only rows with `used_at IS NULL AND expires_at > now()`. Having **any** invite row (even used or expired) makes a closed event visible to that user in `GET /events/:id`.

## Visibility rule (closed events)
A closed event is visible to a user if **any** of: they are `events.host_id`; they have a `registrations` row (any status); they have an `invites` row. Otherwise 404 `hidden`.

## Times: UTC vs venue timezone
- `events.starts_at` is stored and returned in **UTC** (API: `"startsAt":"2026-12-15T23:30:00.000Z"`).
- The venue's local zone is `venues.timezone`, returned separately by the location endpoint as `timezone`. The API never converts.
- Near midnight UTC the local **date** differs. Example: 23:30 UTC on Dec 15 is **08:30 on Dec 16** in `Asia/Tokyo`, and 18:00 UTC is 10:00 the same day in `America/Los_Angeles`. A "wrong date" report is usually this.
- Convert in SQL:
  ```sql
  SELECT e.id, e.starts_at, v.timezone, e.starts_at AT TIME ZONE v.timezone AS local_start
  FROM events e JOIN venues v ON v.id = e.venue_id WHERE e.id = 'evt_tokyo';
  ```
- All other timestamps (`expires_at`, `used_at`, `updated_at`, token `exp`, log `ts`) are UTC too.

## Useful queries
```sql
-- everything about one user's relationship to one event
SELECT 'registration' AS kind, status, updated_at::text AS detail FROM registrations WHERE event_id = 'evt_launch' AND user_id = 'usr_…'
UNION ALL SELECT 'invite', code, 'expires ' || expires_at || ' used ' || coalesce(used_at::text, 'never') FROM invites WHERE event_id = 'evt_launch' AND user_id = 'usr_…'
UNION ALL SELECT 'host', host_id, title FROM events WHERE id = 'evt_launch' AND host_id = 'usr_…';

-- capacity check: is the event full?
SELECT e.id, e.capacity, count(r.*) FILTER (WHERE r.status = 'confirmed') AS confirmed
FROM events e LEFT JOIN registrations r ON r.event_id = e.id WHERE e.id = 'evt_meetup' GROUP BY e.id;

-- all of a user's registrations (what /me/events?status=all would show)
SELECT r.event_id, e.title, e.starts_at, r.status FROM registrations r JOIN events e ON e.id = r.event_id
WHERE r.user_id = 'usr_…' ORDER BY e.starts_at;
```
