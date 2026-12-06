const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const root = path.resolve(__dirname, "..");
const migration = path.join(root, "migrations", "0002_initial_accounts.sql");
if (fs.existsSync(migration)) {
  console.log(
    "Seed migration already exists; existing account passwords were not changed.",
  );
  process.exit(0);
}
const namespace =
  "Ete9-Nhom13/smarthome/p-" + crypto.randomBytes(6).toString("hex");
const accounts = [];
let sql =
  "-- Initial website accounts. Only salted password hashes are stored here.\n";
for (let i = 1; i <= 3; i++) {
  const username = `UID_0${i}`,
    password = "Ete9-" + crypto.randomBytes(9).toString("base64url");
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto
    .pbkdf2Sync(password, Buffer.from(salt, "hex"), 100000, 32, "sha256")
    .toString("hex");
  const sensor = `sensor_${String.fromCharCode(64 + i)}`;
  sql += `INSERT INTO users (id, username, display_name, password_hash, password_salt) VALUES (${i}, '${username}', 'User ${i}', '${hash}', '${salt}');\n`;
  sql += `INSERT INTO sensors (id, name, device_id, topic_base) VALUES ('${sensor}', 'Sensor ${String.fromCharCode(64 + i)}', '${sensor}', '${namespace}/${username}/${sensor}');\n`;
  sql += `INSERT INTO user_sensors (user_id, sensor_id, can_control) VALUES (${i}, '${sensor}', 1);\n`;
  accounts.push({ username, password, sensor });
}
fs.mkdirSync(path.join(root, ".local"), { recursive: true });
fs.writeFileSync(migration, sql, { flag: "wx" });
fs.writeFileSync(
  path.join(root, ".local", "accounts.json"),
  JSON.stringify(accounts, null, 2),
  { flag: "wx" },
);
fs.writeFileSync(
  path.join(root, ".local", "accounts.txt"),
  "TAI KHOAN WEB — KHONG UPLOAD FILE NAY\nChi hoat dong sau khi ap dung migration vao D1.\n\n" +
    accounts
      .map((a) => `${a.username} | ${a.password} | ${a.sensor}`)
      .join("\n") +
    "\n",
  { flag: "wx" },
);
console.log(
  "Created 3 account hashes and sensor assignments. Passwords are in .local/accounts.txt (excluded from Git and deploy).",
);
