-- Initial schema for the Secret Santa app.

CREATE TABLE users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Only a SHA-256 hash of the session token is stored.
CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);
CREATE INDEX sessions_user ON sessions(user_id);

CREATE TABLE events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT 'secret-santa',
  theme TEXT NOT NULL DEFAULT 'christmas',
  description TEXT,
  event_date TEXT,
  budget TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX events_owner ON events(owner_id);

-- A person on an event's list. `claimed_by` is the account that said
-- "this is me"; `giftee_id` is the person they were drawn to give a gift to.
CREATE TABLE participants (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  claimed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  claimed_at TEXT,
  giftee_id INTEGER REFERENCES participants(id),
  CHECK (giftee_id IS NULL OR giftee_id <> id)
);
-- One name per account per event, each name drawn at most once, no duplicate names.
CREATE UNIQUE INDEX participants_claimed_by ON participants(event_id, claimed_by);
CREATE UNIQUE INDEX participants_giftee ON participants(event_id, giftee_id);
CREATE UNIQUE INDEX participants_name ON participants(event_id, name COLLATE NOCASE);

-- Events an account has entered the code for.
CREATE TABLE memberships (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  joined_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, event_id)
);
CREATE INDEX memberships_event ON memberships(event_id);
