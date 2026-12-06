import test from "node:test";
import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  writeFileSync,
  readdirSync,
  readFileSync,
} from "node:fs";
import { execFileSync } from "node:child_process";
test("deploy assets exclude database seeds, account passwords and stale files", () => {
  mkdirSync("dist", { recursive: true });
  writeFileSync("dist/private-marker.txt", "not-an-asset");
  execFileSync(process.execPath, ["scripts/build-pages.cjs"]);
  const assets = readdirSync("dist");
  assert.ok(assets.includes("index.html"));
  assert.ok(assets.includes("client-api.js"));
  for (const forbidden of [
    "private-marker.txt",
    "accounts.txt",
    "accounts.json",
    "migrations",
    "server",
    ".local",
    "0002_initial_accounts.sql",
  ])
    assert.equal(assets.includes(forbidden), false);
  if (existsSync(".local/accounts.json")) {
    const accounts = JSON.parse(readFileSync(".local/accounts.json", "utf8"));
    for (const file of assets) {
      const text = readFileSync("dist/" + file, "utf8");
      for (const account of accounts)
        assert.equal(
          text.includes(account.password),
          false,
          "Password leaked into " + file,
        );
    }
  }
});
