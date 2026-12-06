import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, writeFileSync, readdirSync, readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
test("deploy assets exclude database seeds, account passwords and stale files", () => {
  mkdirSync("dist", { recursive: true });
  writeFileSync("dist/private-marker.txt", "not-an-asset");
  execFileSync(process.execPath, ["outside_web/scripts/build.cjs"]);
  const assets = readdirSync("dist");
  assert.ok(assets.includes("index.html"));
  assert.ok(assets.includes("client-api.js"));
  for (const page of ["index.html", "sensor.html"]) {
    const html = readFileSync("dist/" + page, "utf8");
    for (const [, asset] of html.matchAll(/(?:src|href)="\.\/([^"?#]+)"/g)) {
      assert.ok(existsSync("dist/" + asset), `${page} references missing asset ${asset}`);
    }
  }
  for (const forbidden of [
    "private-marker.txt",
    "accounts.txt",
    "accounts.json",
    "migrations",
    "outside_web",
    "server",
    ".local",
    "0002_initial_accounts.sql",
    "config.js",
    "mqtt-lab.js",
    "_routes.json",
  ])
    assert.equal(assets.includes(forbidden), false);
  if (existsSync("outside_web/.local/accounts.json")) {
    const accounts = JSON.parse(readFileSync("outside_web/.local/accounts.json", "utf8"));
    for (const file of assets) {
      const text = readFileSync("dist/" + file, "utf8");
      for (const account of accounts)
        assert.equal(text.includes(account.password), false, "Password leaked into " + file);
    }
  }
});
