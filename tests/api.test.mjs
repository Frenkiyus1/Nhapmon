import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import worker from "../server/worker.mjs";
import { onRequest } from "../server/api.mjs";
import { D1SQLite, fixtureDb } from "./helpers/d1.mjs";
const origin = "https://smarthome.example";
function request(
  db,
  path,
  { method = "GET", data, cookie, requestOrigin = origin, headers = {} } = {},
) {
  return worker.fetch(
    new Request(origin + "/api/" + path, {
      method,
      headers: {
        ...(method === "POST"
          ? { Origin: requestOrigin, "Content-Type": "application/json" }
          : {}),
        ...(cookie ? { Cookie: cookie } : {}),
        ...headers,
      },
      ...(data !== undefined ? { body: JSON.stringify(data) } : {}),
    }),
    { DB: db },
  );
}
async function login(db, username = "UID_01") {
  const response = await request(db, "login", {
    method: "POST",
    data: { username, password: "Test-only-password!" },
  });
  assert.equal(response.status, 200);
  return response.headers.get("set-cookie").split(";")[0];
}
test("three seed accounts are hashed and each has an assigned sensor", () => {
  const db = new D1SQLite();
  db.sqlite.exec(
    readFileSync(
      new URL("../migrations/0001_schema.sql", import.meta.url),
      "utf8",
    ),
  );
  db.sqlite.exec(
    readFileSync(
      new URL("../migrations/0002_initial_accounts.sql", import.meta.url),
      "utf8",
    ),
  );
  const rows = db.sqlite.prepare("SELECT * FROM users").all();
  assert.equal(rows.length, 3);
  for (const row of rows) {
    assert.match(row.password_hash, /^[a-f0-9]{64}$/);
    assert.match(row.password_salt, /^[a-f0-9]{32}$/);
  }
  assert.equal(
    db.sqlite.prepare("SELECT count(*) AS n FROM user_sensors").get().n,
    3,
  );
  db.close();
});
test("login, cookie session, sensor authorization and logout", async () => {
  const db = await fixtureDb();
  assert.equal((await request(db, "sensors")).status, 401);
  const bad = await request(db, "login", {
    method: "POST",
    data: { username: "UID_01", password: "wrong" },
  });
  assert.equal(bad.status, 401);
  const response = await request(db, "login", {
    method: "POST",
    data: { username: "UID_01", password: "Test-only-password!" },
  });
  assert.equal(response.status, 200);
  const cookie = response.headers.get("set-cookie");
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /Secure/);
  assert.match(cookie, /SameSite=Strict/);
  assert.equal((await response.json()).user.username, "UID_01");
  const token = cookie.split(";")[0];
  assert.equal(
    (await (await request(db, "session", { cookie: token })).json()).user
      .username,
    "UID_01",
  );
  const sensors = await (
    await request(db, "sensors", { cookie: token })
  ).json();
  assert.deepEqual(
    sensors.sensors.map((s) => s.id),
    ["sensor_A"],
  );
  assert.equal(
    (await request(db, "sensors/sensor_B", { cookie: token })).status,
    404,
  );
  const descriptor = await (
    await request(db, "sensors/sensor_A", { cookie: token })
  ).json();
  assert.equal(descriptor.brokerUrl, "wss://test.mosquitto.org:8081/mqtt");
  assert.equal(
    descriptor.topics.telemetry,
    "test/project/UID_01/sensor_A/telemetry",
  );
  assert.equal("password" in descriptor, false);
  assert.equal("password_hash" in sensors.sensors[0], false);
  const stored = db.sqlite.prepare("SELECT token_hash FROM sessions").get();
  assert.notEqual(stored.token_hash, token.split("=")[1]);
  const logout = await request(db, "logout", {
    method: "POST",
    cookie: token,
    data: {},
  });
  assert.equal(logout.status, 200);
  assert.match(logout.headers.get("set-cookie"), /Max-Age=0/);
  assert.equal((await request(db, "session", { cookie: token })).status, 401);
  db.close();
});
test("CSRF, JSON validation, SQL injection, disabled/expired/rotated sessions", async () => {
  const db = await fixtureDb();
  assert.equal(
    (
      await request(db, "login", {
        method: "POST",
        data: {},
        requestOrigin: "https://evil.example",
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await request(db, "login", {
        method: "POST",
        data: { username: "' OR 1=1 --", password: "x" },
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await request(db, "login", {
        method: "POST",
        data: { username: "missing", password: "x" },
      })
    ).status,
    401,
  );
  assert.equal(
    (
      await request(db, "login", {
        method: "POST",
        data: { username: "UID_01", password: "x".repeat(5000) },
      })
    ).status,
    413,
  );
  const old = await login(db);
  const rotated = await request(db, "login", {
    method: "POST",
    cookie: old,
    data: { username: "UID_01", password: "Test-only-password!" },
  });
  assert.equal((await request(db, "session", { cookie: old })).status, 401);
  const active = rotated.headers.get("set-cookie").split(";")[0];
  db.sqlite.exec("UPDATE users SET enabled=0 WHERE id=1");
  assert.equal((await request(db, "session", { cookie: active })).status, 401);
  db.sqlite.exec(
    "UPDATE users SET enabled=1 WHERE id=1; UPDATE sessions SET expires_at=0;",
  );
  assert.equal((await request(db, "session", { cookie: active })).status, 401);
  assert.equal(
    (
      await onRequest({
        env: {},
        request: new Request(origin + "/api/session"),
      })
    ).status,
    503,
  );
  db.close();
});
test("login rate limit and read-only sensor permission", async () => {
  const db = await fixtureDb();
  const cookie = await login(db);
  db.sqlite.exec("UPDATE user_sensors SET can_control=0 WHERE user_id=1");
  assert.equal(
    (await (await request(db, "sensors/sensor_A", { cookie })).json())
      .canControl,
    false,
  );
  db.sqlite.exec("UPDATE login_windows SET attempts=30");
  const limited = await request(db, "login", {
    method: "POST",
    data: { username: "UID_01", password: "Test-only-password!" },
  });
  assert.equal(limited.status, 429);
  assert.equal(limited.headers.get("retry-after"), "900");
  db.close();
});
