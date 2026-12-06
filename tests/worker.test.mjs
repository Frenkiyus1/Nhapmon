import test from "node:test";
import assert from "node:assert/strict";
import worker from "../server/worker.mjs";

test("website and missing static paths are forwarded to Static Assets", async () => {
  for (const path of [
    "/",
    "/sensor.html",
    "/style.css",
    "/missing",
    "/api-example",
  ]) {
    const request = new Request("https://smarthome.example" + path);
    const expected = new Response("asset", { status: 200 });
    const response = await worker.fetch(request, {
      ASSETS: {
        fetch(received) {
          assert.equal(received, request);
          return expected;
        },
      },
    });
    assert.equal(response, expected);
  }
});

test("API paths reach backend even without a database binding", async () => {
  for (const path of ["/api", "/api/session", "/api/unknown"]) {
    const response = await worker.fetch(
      new Request("https://smarthome.example" + path),
      {},
    );
    assert.equal(response.status, 503);
    assert.match(response.headers.get("content-type"), /application\/json/);
  }
});
