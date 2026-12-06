const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve(__dirname, "..");
const output = path.join(root, "dist");
if (output !== path.join(root, "dist") || output === root)
  throw new Error("Unexpected output directory");
if (fs.existsSync(output)) {
  if (fs.lstatSync(output).isSymbolicLink())
    throw new Error("dist must not be a symlink");
  fs.rmSync(output, { recursive: true, force: true });
}
// Allowlist only browser assets. Never upload migrations, password handoff, or backend source as assets.
const assets = [
  "index.html",
  "sensor.html",
  "style.css",
  "config.js",
  "client-api.js",
  "app.js",
  "sensor.js",
  "mqtt-lab.js",
];
fs.mkdirSync(output, { recursive: true });
for (const file of assets)
  fs.copyFileSync(path.join(root, file), path.join(output, file));
fs.writeFileSync(
  path.join(output, "_routes.json"),
  JSON.stringify({ version: 1, include: ["/api/*"], exclude: [] }, null, 2),
);
fs.writeFileSync(
  path.join(output, "_headers"),
  "/*\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: same-origin\n  X-Frame-Options: DENY\n",
);
console.log(
  "Prepared dist/ for Pages. functions/ is bundled by Wrangler; only browser files are public.",
);
