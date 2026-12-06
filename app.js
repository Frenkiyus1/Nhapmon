"use strict";

// D1 authenticates web users; the browser subscribes to selected sensors on public Mosquitto.
(() => {
  const $ = (id) => document.getElementById(id),
    api = window.SmartHomeAPI;
  const lab = new MqttLearningLab(),
    devices = new Map();
  let user = null,
    client = null,
    generation = 0,
    connectPromise = null,
    connectReject,
    connectTimer,
    checking = false;
  const makeId = () =>
    Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) =>
      n.toString(16).padStart(2, "0"),
    ).join("");
  function message(text, error = false) {
    $("loginMessage").textContent = text;
    $("loginMessage").className = "message " + (error ? "error" : "");
  }
  function connection(text, online = false) {
    $("connection").textContent = text;
    $("dot").className = "dot " + (online ? "online" : "offline");
  }
  function log(text, error = false) {
    const li = document.createElement("li"),
      time = document.createElement("time"),
      span = document.createElement("span");
    time.textContent = new Date().toLocaleTimeString("vi-VN");
    span.textContent = text;
    if (error) span.className = "err";
    li.append(time, span);
    $("logs").prepend(li);
    while ($("logs").children.length > 60) $("logs").lastChild.remove();
  }
  function loginBusy(value) {
    for (const id of ["uid", "password", "loginButton"]) $(id).disabled = value;
    $("loginButton").textContent = value ? "Đang đăng nhập…" : "Đăng nhập";
  }
  function refresh() {
    const all = [...devices.values()],
      selected = devices.get($("labDevice").value);
    $("total").textContent = all.length;
    $("onCount").textContent = all.filter((d) => d.state === "ON").length;
    $("unknownCount").textContent = all.filter((d) => d.state === null).length;
    $("labSend").disabled =
      !selected?.watching ||
      !selected.canControl ||
      !!selected.pending ||
      selected.availability === "offline";
    for (const d of all) {
      d.tag.textContent = d.pending
        ? "Chờ status"
        : d.state || "Chưa có trạng thái";
      d.tag.className =
        "tag " +
        (d.pending
          ? "pending"
          : d.state === "ON"
            ? "on"
            : d.state === "OFF"
              ? "off"
              : "");
      d.on.disabled = d.off.disabled =
        !client?.connected ||
        !d.watching ||
        !d.canControl ||
        d.loading ||
        !!d.pending ||
        d.availability === "offline";
      d.watch.disabled = d.loading || !!d.pending;
      d.watch.textContent = d.loading
        ? "Đang subscribe…"
        : d.watching
          ? "Ngừng theo dõi"
          : "Theo dõi sensor";
    }
  }
  function closeMqtt() {
    clearTimeout(connectTimer);
    const old = client;
    client = null;
    const reject = connectReject;
    connectReject = null;
    connectPromise = null;
    reject?.(new Error("Kết nối MQTT đã đóng."));
    old?.end(true);
    for (const d of devices.values()) {
      clearTimeout(d.pending?.timer);
      d.pending = null;
      d.watching = false;
      d.loading = false;
    }
    refresh();
  }
  function reset(reason, error = false) {
    generation++;
    user = null;
    closeMqtt();
    devices.clear();
    $("devices").replaceChildren();
    $("labDevice").replaceChildren();
    $("logs").replaceChildren();
    $("password").value = "";
    $("dashboard").hidden = true;
    $("loginView").hidden = false;
    lab.reset();
    loginBusy(false);
    refresh();
    connection("Chưa đăng nhập");
    message(reason, error);
  }
  function apiError(error) {
    if (error.status === 401)
      reset("Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.", true);
    else $("deviceMessage").textContent = error.message;
  }
  async function ensureClient(url) {
    if (client?.connected) return client;
    if (connectPromise) return connectPromise;
    const epoch = generation;
    connectPromise = (async () => {
      await api.loadMqtt();
      if (epoch !== generation || !user) throw new Error("Phiên đã đóng.");
      return new Promise((resolve, reject) => {
        connectReject = reject;
        const c = window.mqtt.connect(url, {
          clientId: "ete9_web_" + makeId().slice(0, 16),
          protocolVersion: 4,
          clean: true,
          keepalive: 20,
          reconnectPeriod: 0,
          connectTimeout: 12000,
          resubscribe: false,
          queueQoSZero: false,
        });
        client = c;
        connection("Đang kết nối Mosquitto…");
        const failed = (text) => {
          if (epoch !== generation || client !== c) return;
          clearTimeout(connectTimer);
          client = null;
          connectPromise = null;
          connectReject = null;
          reject(new Error(text));
          c.end(true);
          for (const d of devices.values()) {
            clearTimeout(d.pending?.timer);
            d.pending = null;
            d.watching = false;
            d.loading = false;
          }
          connection("Mất kết nối Mosquitto");
          $("deviceMessage").textContent = text;
          log(text, true);
          refresh();
        };
        connectTimer = setTimeout(
          () =>
            failed(
              "Không kết nối được Mosquitto sau 15 giây. Bấm theo dõi để thử lại.",
            ),
          15000,
        );
        c.on("connect", () => {
          if (epoch !== generation || client !== c) return;
          clearTimeout(connectTimer);
          connectReject = null;
          connection("Đã kết nối Mosquitto", true);
          resolve(c);
        });
        c.on("message", (topic, bytes, packet) => {
          if (epoch === generation && client === c)
            receive(topic, bytes, packet);
        });
        c.on("error", (error) => failed("Lỗi Mosquitto: " + error.message));
        c.on("close", () =>
          failed("Kết nối Mosquitto đã đóng. Bấm theo dõi để kết nối lại."),
        );
      });
    })();
    try {
      return await connectPromise;
    } catch (error) {
      connectPromise = null;
      throw error;
    }
  }
  function addDevice(sensor) {
    const article = document.createElement("article");
    article.className = "device";
    article.innerHTML =
      '<div class="device-head"><div class="device-icon" aria-hidden="true">◉</div><span class="tag"></span></div><h3></h3><div class="device-id"></div><button class="outline watch-btn" type="button">Theo dõi sensor</button><p class="muted availability">Chưa biết trạng thái kết nối thiết bị</p><dl class="sensor-values"></dl><p class="muted received-at">Chưa subscribe sensor này</p><div class="actions"><button class="on-btn" type="button">Bật / ON</button><button class="off-btn" type="button">Tắt / OFF</button></div><p class="response" role="status">Chọn theo dõi để nhận dữ liệu sensor qua Mosquitto.</p>';
    const find = (selector) => article.querySelector(selector);
    find("h3").textContent = sensor.name;
    find(".device-id").textContent = sensor.deviceId;
    const d = {
      ...sensor,
      state: null,
      pending: null,
      availability: null,
      watching: false,
      loading: false,
      config: null,
      tag: find(".tag"),
      watch: find(".watch-btn"),
      on: find(".on-btn"),
      off: find(".off-btn"),
      response: find(".response"),
      values: find(".sensor-values"),
      received: find(".received-at"),
      availabilityNode: find(".availability"),
    };
    d.watch.addEventListener("click", () => toggleWatch(d));
    d.on.addEventListener("click", () => control(d, "ON"));
    d.off.addEventListener("click", () => control(d, "OFF"));
    devices.set(d.id, d);
    $("devices").append(article);
    const option = document.createElement("option");
    option.value = d.id;
    option.textContent = d.name;
    $("labDevice").append(option);
  }
  async function dashboard(profile) {
    const epoch = ++generation;
    user = profile;
    const result = await api.sensors();
    if (epoch !== generation) return;
    devices.clear();
    $("devices").replaceChildren();
    $("labDevice").replaceChildren();
    const placeholder = document.createElement("option");
    placeholder.value = "";
    placeholder.textContent = "Chọn sensor để theo dõi";
    $("labDevice").append(placeholder);
    result.sensors.forEach(addDevice);
    $("currentUid").textContent = profile.username;
    $("password").value = "";
    $("password").type = "password";
    $("reveal").textContent = "Hiện";
    $("reveal").setAttribute("aria-pressed", "false");
    $("loginView").hidden = true;
    $("dashboard").hidden = false;
    connection("Đã đăng nhập · Chưa theo dõi sensor");
    $("deviceMessage").textContent = result.sensors.length
      ? "Chọn “Theo dõi sensor” để web tự subscribe topic. Chưa có dữ liệu nào được tạo giả trên trang người dùng."
      : "Tài khoản chưa được gán sensor trong D1.";
    log(
      "Đã đăng nhập web qua Cloudflare D1. Chưa kết nối broker cho tới khi chọn sensor.",
    );
    refresh();
  }
  async function toggleWatch(d, forceOn = false) {
    if (!user || d.loading || d.pending) return;
    const epoch = generation;
    if (d.watching) {
      if (forceOn) return;
      d.loading = true;
      refresh();
      client.unsubscribe(
        Object.values(d.config.topics).filter(
          (topic) => topic !== d.config.topics.control,
        ),
        (error) => {
          if (epoch !== generation) return;
          d.loading = false;
          if (error) {
            d.response.textContent =
              "Chưa hủy được subscription: " + error.message;
            refresh();
            return;
          }
          d.watching = false;
          d.received.textContent =
            "Đã ngừng theo dõi · số liệu đang hiển thị có thể cũ";
          log("UNSUBSCRIBE " + d.name);
          refresh();
        },
      );
      return;
    }
    d.loading = true;
    refresh();
    try {
      const config = await api.sensor(d.id);
      if (epoch !== generation) return;
      const c = await ensureClient(config.brokerUrl);
      if (epoch !== generation) return;
      d.config = config;
      d.availability = null;
      const filters = ["status", "telemetry", "availability"].map(
        (kind) => config.topics[kind],
      );
      lab.configure(config.topicBase, config.brokerUrl, filters);
      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          c.unsubscribe(filters, () => {});
          reject(
            new Error(
              "Broker chưa trả SUBACK sau 15 giây. Bấm theo dõi để thử lại.",
            ),
          );
        }, 15000);
        c.subscribe(filters, { qos: 1 }, (error, granted) => {
          clearTimeout(timer);
          if (
            error ||
            granted?.length !== filters.length ||
            granted.some((g) => g.qos >= 128)
          )
            reject(error || new Error("Broker từ chối subscribe sensor."));
          else resolve();
        });
      });
      if (epoch !== generation || c !== client) return;
      d.watching = true;
      $("labDevice").value = d.id;
      d.received.textContent = "Đã subscribe · chờ dữ liệu mới từ sensor";
      log("SUBSCRIBE " + filters.join(", "));
      $("deviceMessage").textContent =
        "Đang nhận dữ liệu " + d.name + " qua Mosquitto.";
    } catch (error) {
      if (epoch === generation) {
        d.watching = false;
        d.response.textContent = error.message;
        apiError(error);
      }
    } finally {
      if (epoch === generation) {
        d.loading = false;
        refresh();
      }
    }
  }
  function receive(topic, bytes, packet = {}) {
    if (!user || bytes.length > 16384) return;
    const d = [...devices.values()].find(
      (device) =>
        device.config &&
        (device.watching || device.loading) &&
        Object.values(device.config.topics).includes(topic),
    );
    if (!d) return;
    const kind = Object.keys(d.config.topics).find(
      (key) => d.config.topics[key] === topic,
    );
    if (kind === "control") return;
    const raw = bytes.toString();
    let data;
    if (kind === "availability" && ["online", "offline"].includes(raw.trim()))
      data = raw.trim();
    else {
      try {
        data = JSON.parse(raw);
      } catch {
        log("JSON không hợp lệ trên " + topic, true);
        return;
      }
      if (!data || typeof data !== "object" || Array.isArray(data)) return;
    }
    let confirmed = false;
    if (kind === "status") {
      if (!["ON", "OFF"].includes(data.state)) return;
      if (!(packet.retain && d.pending)) d.state = data.state;
      if (
        d.pending &&
        !packet.retain &&
        data.requestId === d.pending.requestId &&
        data.state === d.pending.cmd
      ) {
        clearTimeout(d.pending.timer);
        d.pending = null;
        confirmed = true;
        d.response.textContent =
          "Sensor xác nhận " + data.state + ", requestId khớp.";
      }
    } else if (kind === "telemetry") {
      d.values.replaceChildren();
      for (const [key, value] of Object.entries(data).slice(0, 20)) {
        const dt = document.createElement("dt"),
          dd = document.createElement("dd");
        dt.textContent = key;
        dd.textContent = (
          typeof value === "object" ? JSON.stringify(value) : String(value)
        ).slice(0, 300);
        d.values.append(dt, dd);
      }
    } else {
      const state = typeof data === "string" ? data : data.state;
      if (!["online", "offline"].includes(state)) return;
      d.availability = state;
      d.availabilityNode.textContent =
        "Availability cuối nhận: " +
        state +
        (packet.retain ? " (retained; có thể cũ)" : "");
    }
    d.received.textContent =
      "Web nhận lúc " +
      new Date().toLocaleTimeString("vi-VN") +
      (packet.retain ? " · Retained: có thể là dữ liệu cũ" : "");
    lab.received(topic, raw, kind, !!packet.retain, confirmed);
    log("RX " + topic + " · " + raw.slice(0, 600));
    refresh();
  }
  async function control(d, cmd) {
    if (
      !d?.watching ||
      !d.canControl ||
      !client?.connected ||
      d.loading ||
      d.pending ||
      d.availability === "offline" ||
      !["ON", "OFF"].includes(cmd)
    )
      return;
    const epoch = generation;
    d.loading = true;
    refresh();
    try {
      const allowed = await api.sensor(d.id);
      if (epoch !== generation || !d.watching) return;
      if (!allowed.canControl)
        throw new Error("Tài khoản không có quyền điều khiển sensor.");
      const c = client;
      if (!c?.connected) throw new Error("Mosquitto đã mất kết nối.");
      const requestId = makeId(),
        payload = JSON.stringify({ command: cmd, requestId });
      const pending = { cmd, requestId, timer: null };
      d.pending = pending;
      const fail = (text) => {
        if (epoch !== generation || d.pending !== pending) return;
        clearTimeout(pending.timer);
        d.pending = null;
        d.response.textContent = text;
        lab.failure(text);
        log(text, true);
        refresh();
      };
      pending.timer = setTimeout(
        () =>
          fail(
            "Chưa có status khớp sau 10 giây. Chưa xác định kết quả; kiểm tra sensor trước khi gửi lại.",
          ),
        10000,
      );
      d.response.textContent = "Đang chờ status cùng requestId…";
      lab.sent(allowed.topics.control, payload);
      log("TX " + allowed.topics.control + " · " + payload);
      c.publish(
        allowed.topics.control,
        payload,
        { qos: 1, retain: false },
        (error) => {
          if (epoch !== generation || d.pending !== pending) return;
          if (error) fail("Không gửi được lệnh: " + error.message);
          else {
            lab.ack();
            log("PUBACK · requestId " + requestId);
          }
        },
      );
    } catch (error) {
      if (epoch === generation) {
        d.response.textContent = error.message;
        apiError(error);
      }
    } finally {
      if (epoch === generation) {
        d.loading = false;
        refresh();
      }
    }
  }
  $("loginForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    loginBusy(true);
    message("Đang kiểm tra tài khoản…");
    try {
      const result = await api.login(
        $("uid").value.trim(),
        $("password").value,
      );
      await dashboard(result.user);
    } catch (error) {
      reset(error.message, true);
    } finally {
      loginBusy(false);
    }
  });
  $("labDevice").addEventListener("change", () => {
    const d = devices.get($("labDevice").value);
    if (d) void toggleWatch(d, true);
    refresh();
  });
  $("labSend").addEventListener(
    "click",
    () =>
      void control(devices.get($("labDevice").value), $("labCommand").value),
  );
  $("logout").addEventListener("click", async () => {
    $("logout").disabled = true;
    try {
      await api.logout();
      reset("Đã đăng xuất.");
    } catch (error) {
      $("deviceMessage").textContent = "Chưa đăng xuất được: " + error.message;
    } finally {
      $("logout").disabled = false;
    }
  });
  $("clearLog").addEventListener("click", () => $("logs").replaceChildren());
  $("reveal").addEventListener("click", () => {
    const show = $("password").type === "password";
    $("password").type = show ? "text" : "password";
    $("reveal").textContent = show ? "Ẩn" : "Hiện";
    $("reveal").setAttribute("aria-pressed", String(show));
  });
  async function checkSession() {
    if (!user || checking) return;
    checking = true;
    try {
      const result = await api.session();
      if (result.user.username !== user?.username)
        reset("Tài khoản đã thay đổi ở tab khác. Vui lòng đăng nhập lại.");
    } catch (error) {
      if (error.status === 401)
        reset("Phiên đã hết hạn. Vui lòng đăng nhập lại.", true);
    } finally {
      checking = false;
    }
  }
  setInterval(checkSession, 60000);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) void checkSession();
  });
  window.addEventListener("pagehide", () => {
    generation++;
    closeMqtt();
  });
  refresh();
  connection("Chưa đăng nhập");
  loginBusy(true);
  api
    .session()
    .then((result) => dashboard(result.user))
    .catch((error) => {
      if (error.status !== 401) message(error.message, true);
    })
    .finally(() => loginBusy(false));
})();
