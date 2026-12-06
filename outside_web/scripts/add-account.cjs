const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

const [username, sensor, permission = "control"] = process.argv.slice(2);
if (
  !/^[A-Za-z0-9_-]{1,49}$/.test(username || "") ||
  !/^[A-Za-z0-9_-]{1,80}$/.test(sensor || "") ||
  !["control", "read"].includes(permission)
) {
  console.error("Usage: node outside_web/scripts/add-account.cjs UID_04 sensor_A [control|read]");
  process.exit(1);
}

const password = "Ete9-" + crypto.randomBytes(12).toString("base64url");
const salt = crypto.randomBytes(16).toString("hex");
const hash = crypto
  .pbkdf2Sync(password, Buffer.from(salt, "hex"), 100000, 32, "sha256")
  .toString("hex");
const directory = path.resolve(__dirname, "../.local");
const stem = `add-${username}-${Date.now()}-${crypto.randomBytes(3).toString("hex")}`;
fs.mkdirSync(directory, { recursive: true });
// The NOT NULL constraint rejects a missing sensor before creating the user.
// The unique username constraint prevents overwriting an existing account.
const sql = `INSERT INTO users (username, display_name, password_hash, password_salt)
VALUES ('${username}', '${username}',
  CASE WHEN EXISTS (SELECT 1 FROM sensors WHERE id = '${sensor}') THEN '${hash}' ELSE NULL END,
  '${salt}');
INSERT INTO user_sensors (user_id, sensor_id, can_control)
VALUES ((SELECT id FROM users WHERE username = '${username}'), '${sensor}', ${permission === "control" ? 1 : 0});
`;
fs.writeFileSync(path.join(directory, stem + ".sql"), sql, { flag: "wx" });
fs.writeFileSync(
  path.join(directory, stem + ".txt"),
  `Username: ${username}\nPassword: ${password}\nSensor: ${sensor}\nPermission: ${permission}\n`,
  { flag: "wx" },
);
console.log(`Created outside_web/.local/${stem}.sql`);
console.log(`Credentials: outside_web/.local/${stem}.txt (keep private)`);
console.log("Apply to Cloudflare D1:");
console.log(`npx.cmd wrangler d1 execute DB --remote --file=outside_web/.local/${stem}.sql`);
