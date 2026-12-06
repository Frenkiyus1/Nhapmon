import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { passwordHash } from "../../server/api.mjs";
export class D1SQLite {
  constructor() {
    this.sqlite = new DatabaseSync(":memory:");
    this.sqlite.exec("PRAGMA foreign_keys = ON;");
  }
  prepare(sql) {
    const db = this.sqlite;
    const bound = (values) => ({
      bind: (...args) => bound(args),
      async first() {
        return db.prepare(sql).get(...values) || null;
      },
      async all() {
        return { results: db.prepare(sql).all(...values) };
      },
      async run() {
        const result = db.prepare(sql).run(...values);
        return { success: true, meta: { changes: Number(result.changes) } };
      },
    });
    return bound([]);
  }
  async batch(statements) {
    this.sqlite.exec("BEGIN");
    try {
      const results = [];
      for (const statement of statements) results.push(await statement.run());
      this.sqlite.exec("COMMIT");
      return results;
    } catch (error) {
      this.sqlite.exec("ROLLBACK");
      throw error;
    }
  }
  close() {
    this.sqlite.close();
  }
}
export async function fixtureDb() {
  const db = new D1SQLite();
  db.sqlite.exec(
    readFileSync(
      new URL("../../migrations/0001_schema.sql", import.meta.url),
      "utf8",
    ),
  );
  const salt = "0123456789abcdef0123456789abcdef";
  const hash = await passwordHash("Test-only-password!", salt);
  for (let id = 1; id <= 3; id++) {
    db.sqlite
      .prepare(
        "INSERT INTO users (id, username, display_name, password_hash, password_salt) VALUES (?, ?, ?, ?, ?)",
      )
      .run(id, "UID_0" + id, "User " + id, hash, salt);
    const sensor = "sensor_" + String.fromCharCode(64 + id);
    db.sqlite
      .prepare("INSERT INTO sensors VALUES (?, ?, ?, ?)")
      .run(sensor, sensor, sensor, `test/project/UID_0${id}/${sensor}`);
    db.sqlite
      .prepare("INSERT INTO user_sensors VALUES (?, ?, 1)")
      .run(id, sensor);
  }
  return db;
}
