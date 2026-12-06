CREATE TABLE users (
  id INTEGER PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  password_iterations INTEGER NOT NULL DEFAULT 100000,
  enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1))
);
CREATE TABLE sensors (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  device_id TEXT NOT NULL,
  topic_base TEXT NOT NULL UNIQUE
);
CREATE TABLE user_sensors (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  sensor_id TEXT NOT NULL REFERENCES sensors(id) ON DELETE CASCADE,
  can_control INTEGER NOT NULL DEFAULT 1 CHECK (can_control IN (0, 1)),
  PRIMARY KEY (user_id, sensor_id)
);
CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);
CREATE INDEX sessions_expires ON sessions(expires_at);
CREATE TABLE login_windows (
  key TEXT PRIMARY KEY,
  started_at INTEGER NOT NULL,
  attempts INTEGER NOT NULL
);
