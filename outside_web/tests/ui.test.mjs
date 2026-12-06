import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";
import { handleApi } from "../../server/api.mjs";
import { fixtureDb } from "./helpers/d1.mjs";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(fn, name) {
  for (let i = 0; i < 150; i++) {
    if (fn()) return;
    await sleep(5);
  }
  throw Error("Timed out: " + name);
}
class BrokerDouble {
  clients = [];
  messages = [];
  retained = new Map();
  connect(url, config) {
    const broker = this,
      events = {};
    const client = {
      config,
      connected: false,
      filters: [],
      on(name, fn) {
        events[name] = fn;
        return this;
      },
      emit(name, ...args) {
        return events[name]?.(...args);
      },
      subscribe(topics, options, cb) {
        this.filters = [...new Set([...this.filters, ...[].concat(topics)])];
        queueMicrotask(() => {
          cb(
            null,
            [].concat(topics).map((topic) => ({ topic, qos: 1 })),
          );
          for (const [topic, payload] of broker.retained)
            if (this.filters.includes(topic))
              this.emit("message", topic, Buffer.from(payload), {
                retain: true,
              });
        });
      },
      unsubscribe(topics, cb) {
        this.filters = this.filters.filter((topic) => ![].concat(topics).includes(topic));
        queueMicrotask(() => cb?.());
      },
      publish(topic, payload, opts, cb) {
        broker.messages.push({ topic, payload, opts });
        if (opts.retain) broker.retained.set(topic, payload);
        queueMicrotask(() => cb?.());
        for (const target of broker.clients)
          if (target.connected && target.filters.includes(topic))
            queueMicrotask(() => {
              if (target.connected)
                target.emit("message", topic, Buffer.from(payload), {
                  retain: false,
                });
            });
      },
      end(force, opts, cb) {
        if (force && this.connected && config.will)
          this.publish(config.will.topic, config.will.payload, {
            qos: 1,
            retain: true,
          });
        this.connected = false;
        queueMicrotask(() => {
          this.emit("close");
          cb?.();
        });
      },
    };
    broker.clients.push(client);
    setTimeout(() => {
      client.connected = true;
      client.emit("connect");
    }, 1);
    return client;
  }
}
function page(file, scripts, db, broker, cookieJar) {
  const dom = new JSDOM(readFileSync(new URL("../../" + file, import.meta.url), "utf8"), {
    url: "https://smarthome.example/" + file,
    runScripts: "outside-only",
  });
  const w = dom.window,
    $ = (id) => w.document.getElementById(id),
    errors = [];
  w.addEventListener("error", (event) => errors.push(event.error));
  // The test fetch adapter uses Node Request, so its AbortSignal must come from Node too.
  w.AbortController = globalThis.AbortController;
  const timer = w.setTimeout.bind(w),
    interval = w.setInterval.bind(w);
  w.setTimeout = (fn, ms, ...args) => timer(fn, ms === 10000 ? 500 : ms, ...args);
  w.setInterval = (fn, ms, ...args) => interval(fn, ms === 3000 ? 30 : ms, ...args);
  w.fetch = async (path, options = {}) => {
    const headers = new Headers(options.headers);
    if (cookieJar.value) headers.set("cookie", cookieJar.value);
    if (options.method === "POST") headers.set("origin", w.location.origin);
    const response = await handleApi({
      env: { DB: db },
      request: new Request(new URL(path, w.location.href), {
        ...options,
        headers,
      }),
    });
    const cookie = response.headers.get("set-cookie");
    if (cookie) cookieJar.value = cookie.split(";")[0];
    return response;
  };
  w.mqtt = { connect: (...args) => broker.connect(...args) };
  for (const script of scripts)
    w.eval(readFileSync(new URL("../../" + script, import.meta.url), "utf8"));
  return {
    dom,
    w,
    $,
    errors,
    submit: (id) => $(id).dispatchEvent(new w.Event("submit", { cancelable: true })),
  };
}
test("D1 login → selected sensor SUBSCRIBE → two-client ON/OFF roundtrip", async (t) => {
  const db = await fixtureDb(),
    broker = new BrokerDouble(),
    jar = { value: "" };
  const web = page("index.html", ["client-api.js", "mqtt-view.js", "app.js"], db, broker, jar);
  let sensor;
  t.after(() => {
    web.dom.window.close();
    sensor?.dom.window.close();
    db.close();
  });
  await until(() => !web.$("loginButton").disabled, "login ready");
  web.$("uid").value = "UID_01";
  web.$("password").value = "wrong";
  web.submit("loginForm");
  await until(() => !web.$("loginButton").disabled, "bad password response");
  assert.equal(web.$("dashboard").hidden, true);
  web.$("password").value = "Test-only-password!";
  web.submit("loginForm");
  await until(() => !web.$("dashboard").hidden, "D1 login").catch((error) => {
    error.message += ": " + web.$("loginMessage").textContent;
    throw error;
  });
  assert.equal(broker.clients.length, 0, "Login must not connect broker or send web password");
  assert.equal(web.$("devices").children.length, 1);
  assert.match(web.$("devices").textContent, /sensor_A/);
  assert.doesNotMatch(web.$("devices").textContent, /sensor_B/);
  assert.equal(web.$("brokerUrl"), null);
  assert.equal(web.$("topicPrefix"), null);
  sensor = page("sensor.html", ["client-api.js", "sensor.js"], db, broker, jar);
  await until(() => !sensor.$("sensorForm").hidden, "shared session in sensor tab");
  assert.equal(sensor.$("sensorChoice").options.length, 1);
  sensor.submit("sensorForm");
  await until(() => sensor.$("sensorState").textContent === "ON", "sensor client online");
  assert.equal(web.$("onCount").textContent, "0", "No sensor data until user subscribes");
  web.$("devices").querySelector(".watch-btn").click();
  await until(
    () => web.$("devices").textContent.includes("Nhiệt độ") && web.$("onCount").textContent === "1",
    "watch subscribes real topics",
  );
  assert.equal(broker.clients.length, 2);
  for (const client of broker.clients) {
    assert.equal(client.config.username, undefined);
    assert.equal(client.config.password, undefined);
  }
  const viewer = broker.clients.find((client) => !client.config.will);
  assert.deepEqual(viewer.filters.map((topic) => topic.split("/").at(-1)).sort(), [
    "availability",
    "status",
    "telemetry",
  ]);
  assert.ok(viewer.filters.every((topic) => topic.includes("/UID_01/sensor_A/")));
  web.$("labCommand").value = "OFF";
  web.$("labCommand").dispatchEvent(new web.w.Event("change"));
  const controlsBefore = broker.messages.filter((message) =>
    message.topic.endsWith("/control"),
  ).length;
  web.$("labSend").click();
  web.$("labSend").click();
  web.$("devices").querySelector(".off-btn").click();
  await until(
    () =>
      sensor.$("sensorState").textContent === "OFF" &&
      web.$("onCount").textContent === "0" &&
      !web.$("devices").querySelector(".on-btn").disabled,
    "OFF correlated response",
  );
  const tx = broker.messages.findLast((message) => message.topic.endsWith("/control"));
  assert.equal(tx.opts.retain, false);
  const command = JSON.parse(tx.payload);
  const status = broker.messages.findLast(
    (message) =>
      message.topic.endsWith("/status") &&
      JSON.parse(message.payload).requestId === command.requestId,
  );
  assert.ok(status);
  assert.equal(JSON.parse(status.payload).state, "OFF");
  assert.match(web.$("devices").querySelector(".response").textContent, /Sensor đã tắt/);
  web.$("devices").querySelector(".off-btn").click();
  assert.equal(
    broker.messages.filter((message) => message.topic.endsWith("/control")).length,
    controlsBefore + 1,
    "rapid clicks and an already applied state must not resend a command",
  );
  assert.equal(web.$("labStep"), null);
  assert.equal(web.$("labControlPayload"), null);
  assert.equal(sensor.$("sensorLogs"), null);
  const samples = broker.messages.filter((message) => message.topic.endsWith("/telemetry")).length;
  await sleep(80);
  assert.equal(
    broker.messages.filter((message) => message.topic.endsWith("/telemetry")).length,
    samples,
  );
  web.$("labCommand").value = "ON";
  web.$("labCommand").dispatchEvent(new web.w.Event("change"));
  web.$("labSend").click();
  await until(
    () => sensor.$("sensorState").textContent === "ON" && web.$("onCount").textContent === "1",
    "ON",
  );
  const messagesBeforeIdle = broker.messages.length;
  await sleep(3200);
  assert.equal(
    broker.messages.length,
    messagesBeforeIdle,
    "connected sensor must not publish periodically",
  );
  sensor.$("temperature").value = "29";
  const samplesBeforeManual = broker.messages.filter((message) =>
    message.topic.endsWith("/telemetry"),
  ).length;
  sensor.$("sensorSend").click();
  sensor.$("sensorSend").click();
  await until(() => web.$("devices").textContent.includes("29 °C"), "manual sample");
  assert.equal(
    broker.messages.filter((message) => message.topic.endsWith("/telemetry")).length,
    samplesBeforeManual + 1,
    "double clicking sends only one sample",
  );
  web.$("devices").querySelector(".watch-btn").click();
  await until(() => viewer.filters.length === 0, "unsubscribe");
  assert.equal(web.$("labSend").disabled, true);
  web.$("devices").querySelector(".watch-btn").click();
  await until(() => viewer.filters.length === 3, "resubscribe");
  sensor.$("sensorDisconnect").click();
  await until(() => web.$("devices").textContent.includes("offline"), "offline");
  assert.equal(web.$("devices").querySelector(".on-btn").disabled, true);
  web.$("logout").click();
  await until(() => web.$("dashboard").hidden, "logout");
  assert.equal(viewer.connected, false);
  assert.equal(web.errors.length, 0, String(web.errors));
  assert.equal(sensor.errors.length, 0, String(sensor.errors));
  assert.equal(web.w.localStorage.length, 0);
});
