-- Event API schema. Ids are prefixed strings (usr_, evt_, ven_, inv_).
DROP TABLE IF EXISTS invites, registrations, events, venues, users CASCADE;

CREATE TABLE users (
  id          text PRIMARY KEY,
  name        text NOT NULL,
  email       text NOT NULL UNIQUE,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE venues (
  id        text PRIMARY KEY,
  name      text NOT NULL,
  address   text NOT NULL,
  city      text NOT NULL,
  timezone  text NOT NULL,
  geo_ref   text
);

CREATE TABLE events (
  id          text PRIMARY KEY,
  title       text NOT NULL,
  host_id     text NOT NULL REFERENCES users(id),
  venue_id    text NOT NULL REFERENCES venues(id),
  starts_at   timestamptz NOT NULL,            -- always UTC; venue.timezone is separate (I9)
  visibility  text NOT NULL CHECK (visibility IN ('open', 'closed')),
  status      text NOT NULL CHECK (status IN ('scheduled', 'cancelled', 'completed')),
  capacity    int  NOT NULL
);

CREATE TABLE registrations (
  event_id    text NOT NULL REFERENCES events(id),
  user_id     text NOT NULL REFERENCES users(id),
  status      text NOT NULL CHECK (status IN ('invited', 'confirmed', 'declined', 'waitlisted')),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (event_id, user_id)
);

CREATE TABLE invites (
  code        text PRIMARY KEY,
  event_id    text NOT NULL REFERENCES events(id),
  user_id     text NOT NULL REFERENCES users(id),
  expires_at  timestamptz NOT NULL,
  used_at     timestamptz
);
