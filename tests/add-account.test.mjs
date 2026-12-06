import test from "node:test";
import assert from "node:assert/strict";
import {
  mkdtempSync,
  mkdirSync,
  copyFileSync,
  readdirSync,
  readFileSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import { passwordHash } from "../server/api.mjs";

test("account generator creates a working password and sensor grant, rejecting duplicates and missing sensors", async () => {
  const root = mkdtempSync(path.join(tmpdir(), "smarthome-account-"));
  const db = new DatabaseSync(":memory:");
  try {
    mkdirSync(path.join(root, "scripts"));
    const script = path.join(root, "scripts/add-account.cjs");
    copyFileSync("scripts/add-account.cjs", script);
    db.exec("PRAGMA foreign_keys = ON");
    db.exec(readFileSync("migrations/0001_schema.sql", "utf8"));
    db.exec(readFileSync("migrations/0002_initial_accounts.sql", "utf8"));
    for (const [username, sensor, permission] of [
      ["UID_04", "sensor_A", "read"],
      ["UID_05", "missing_sensor", "control"],
    ]) {
      execFileSync(process.execPath, [script, username, sensor, permission]);
      const dir = path.join(root, ".local");
      const sqlFile = readdirSync(dir).find(
        (name) => name.startsWith(`add-${username}-`) && name.endsWith(".sql"),
      );
      const sql = readFileSync(path.join(dir, sqlFile), "utf8");
      if (username === "UID_05") {
        assert.throws(() => db.exec(sql), /NOT NULL/);
        assert.equal(
          db.prepare("SELECT * FROM users WHERE username = ?").get(username),
          undefined,
        );
        continue;
      }
      db.exec(sql);
      const user = db
        .prepare("SELECT * FROM users WHERE username = ?")
        .get(username);
      const credentials = readFileSync(
        path.join(dir, sqlFile.replace(/\.sql$/, ".txt")),
        "utf8",
      );
      const password = credentials.match(/^Password: (.+)$/m)[1];
      assert.equal(
        await passwordHash(password, user.password_salt),
        user.password_hash,
      );
      assert.equal(sql.includes(password), false);
      assert.equal(
        db
          .prepare("SELECT can_control FROM user_sensors WHERE user_id = ?")
          .get(user.id).can_control,
        0,
      );
      assert.throws(() => db.exec(sql), /UNIQUE/);
    }
  } finally {
    db.close();
    rmSync(root, { recursive: true, force: true });
  }
});
