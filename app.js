"use strict";

// Real MQTT only. Mosquitto authenticates users and enforces topic ACLs.
(() => {
  const $ = (id) => document.getElementById(id);
  const lab = new MqttLearningLab();
  const devices = new Map();
  let client = null,
    session = null,
    connecting = false,
    generation = 0,
    connectionTimer;
  let mqttLoading = null;
  const validId = (value) => /^[A-Za-z0-9_-]{1,64}$/.test(value);
  const makeId = () =>
    typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) =>
          n.toString(16).padStart(2, "0"),
        ).join("");
  const names = {
    Den_Khach: "Đèn phòng khách",
    Dieu_Hoa: "Điều hòa",
    Quat_Tran: "Quạt trần",
    Den_Ngu: "Đèn phòng ngủ",
    May_Loc_Khong_Khi: "Máy lọc không khí",
  };
  function message(text, error = false) {
    $("loginMessage").textContent = text;
    $("loginMessage").className = "message " + (error ? "error" : "");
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
  function connection(text, online = false) {
    $("connection").textContent = text;
    $("dot").className = "dot " + (online ? "online" : "offline");
  }
  function setConnecting(value) {
    connecting = value;
    for (const id of [
      "brokerUrl",
      "uid",
      "password",
      "topicPrefix",
      "loginButton",
    ])
      $(id).disabled = value;
    $("loginButton").textContent = value
      ? "Đang kết nối…"
      : "Kết nối Mosquitto";
  }
  function refresh() {
    const all = [...devices.values()];
    $("total").textContent = all.length;
    $("onCount").textContent = all.filter((d) => d.state === "ON").length;
    $("unknownCount").textContent = all.filter((d) => d.state === null).length;
    $("labSend").disabled = !client?.connected || !session || !all.length;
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
        !session ||
        !client?.connected ||
        !!d.pending ||
        d.availability === "offline";
    }
  }
  function disconnect(reason, error = false) {
    generation++;
    clearTimeout(connectionTimer);
    const old = client;
    client = null;
    session = null;
    for (const d of devices.values()) clearTimeout(d.pending?.timer);
    devices.clear();
    $("devices").replaceChildren();
    $("labDevice").replaceChildren();
    $("logs").replaceChildren();
    $("deviceMessage").textContent =
      "Chưa có dữ liệu sensor. Thiết bị sẽ tự xuất hiện khi có bản tin hợp lệ trên topic của tài khoản.";
    $("password").value = "";
    old?.end(true);
    setConnecting(false);
    lab.reset();
    refresh();
    $("dashboard").hidden = true;
    $("loginView").hidden = false;
    connection("Chưa kết nối Mosquitto");
    message(reason, error);
  }
  async function loadMqtt() {
    if (window.mqtt) return;
    if (!mqttLoading)
      mqttLoading = new Promise((resolve, reject) => {
        const script = document.createElement("script");
        const timer = setTimeout(() => fail(), 15000);
        const fail = () => {
          clearTimeout(timer);
          script.remove();
          mqttLoading = null;
          reject(
            new Error("Không tải được MQTT.js. Kiểm tra Internet rồi thử lại."),
          );
        };
        script.src =
          "https://cdn.jsdelivr.net/npm/mqtt@5.10.3/dist/mqtt.min.js";
        script.onload = () => {
          clearTimeout(timer);
          if (window.mqtt) resolve();
          else fail();
        };
        script.onerror = fail;
        document.head.append(script);
      });
    return mqttLoading;
  }
  function configuration() {
    const url = new URL($("brokerUrl").value.trim());
    if (
      !["ws:", "wss:"].includes(url.protocol) ||
      url.username ||
      url.password ||
      url.hash
    )
      throw new Error(
        "Nhập URL ws:// hoặc wss://, không đặt tài khoản trong URL.",
      );
    if (location.protocol === "https:" && url.protocol !== "wss:")
      throw new Error("Trang HTTPS cần broker wss://.");
    if (
      url.hostname === "test.mosquitto.org" &&
      ["8080", "8081"].includes(url.port)
    )
      throw new Error(
        "Cổng này của test.mosquitto.org không xác thực user. Hãy nhập Mosquitto riêng có tài khoản và ACL cho hệ thống thật.",
      );
    const uid = $("uid").value.trim(),
      prefix = $("topicPrefix")
        .value.trim()
        .replace(/^\/+|\/+$/g, "");
    if (!validId(uid))
      throw new Error(
        "Tên MQTT dùng chữ, số, dấu _ hoặc - để khớp topic và ACL.",
      );
    if (!$("password").value)
      throw new Error("Nhập mật khẩu MQTT trên Mosquitto.");
    if (
      !prefix ||
      prefix.length > 200 ||
      /[+#\u0000]/.test(prefix) ||
      prefix.split("/").some((level) => !level.trim())
    )
      throw new Error(
        "Topic gốc không được trống hoặc chứa wildcard +/# hay cấp trống.",
      );
    return { url: url.href, uid, prefix, root: `${prefix}/${uid}` };
  }
  function subscribe(target, filters) {
    return new Promise((resolve, reject) =>
      target.subscribe(filters, { qos: 1 }, (error, granted) => {
        if (
          error ||
          granted?.length !== filters.length ||
          granted.some((item) => item.qos >= 128)
        )
          reject(
            error ||
              new Error(
                "Broker từ chối quyền subscribe. Kiểm tra ACL của user.",
              ),
          );
        else resolve();
      }),
    );
  }
  $("loginForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    if (connecting || session) return;
    let config;
    try {
      config = configuration();
    } catch (error) {
      message(error.message, true);
      return;
    }
    const attempt = ++generation;
    setConnecting(true);
    connection("Đang kết nối Mosquitto…");
    message("Đang tải thư viện và kết nối broker…");
    try {
      await loadMqtt();
      if (attempt !== generation) return;
      const filters = ["status", "telemetry", "availability"].map(
        (kind) => `${config.root}/+/${kind}`,
      );
      const mqttClient = window.mqtt.connect(config.url, {
        clientId: `ete9_web_${makeId().replaceAll("-", "").slice(0, 16)}`,
        username: config.uid,
        password: $("password").value,
        protocolVersion: 4,
        clean: true,
        keepalive: 20,
        connectTimeout: 12000,
        reconnectPeriod: 0,
        resubscribe: false,
        queueQoSZero: false,
      });
      client = mqttClient;
      $("password").value = "";
      connectionTimer = setTimeout(() => {
        if (attempt === generation)
          disconnect(
            "Quá thời gian kết nối. Kiểm tra địa chỉ WebSocket, Mosquitto và tài khoản/ACL.",
            true,
          );
      }, 15000);
      // Retained messages may arrive immediately after SUBACK, before the await resumes.
      const buffered = [];
      mqttClient.on("message", (topic, bytes, packet) => {
        if (attempt !== generation) return;
        if (!session) {
          if (buffered.length < 100) buffered.push([topic, bytes, packet]);
          return;
        }
        receive(topic, bytes, packet);
      });
      mqttClient.on("connect", async () => {
        try {
          await subscribe(mqttClient, filters);
          if (attempt !== generation) return;
          clearTimeout(connectionTimer);
          session = config;
          setConnecting(false);
          $("currentUid").textContent = config.uid;
          $("loginView").hidden = true;
          $("dashboard").hidden = false;
          connection("Đã kết nối Mosquitto", true);
          lab.configure(config.root, config.url, filters);
          $("onLabel").textContent = "Trạng thái ON đã nhận";
          $("deviceSource").textContent = "Dữ liệu cuối nhận qua Mosquitto";
          log(
            "Đã nhận SUBACK cho status, telemetry, availability. Đang chờ dữ liệu thiết bị thật.",
          );
          for (const args of buffered) receive(...args);
          buffered.length = 0;
          refresh();
        } catch (error) {
          if (attempt === generation) disconnect(error.message, true);
        }
      });
      mqttClient.on("error", (error) => {
        if (attempt === generation)
          disconnect(
            `Kết nối MQTT thất bại: ${error.message}. Kiểm tra broker, tài khoản và quyền truy cập.`,
            true,
          );
      });
      mqttClient.on("close", () => {
        if (attempt === generation)
          disconnect(
            "Mất kết nối Mosquitto. Kết nối lại để subscribe và nhận dữ liệu mới.",
            true,
          );
      });
    } catch (error) {
      if (attempt === generation) disconnect(error.message, true);
    }
  });
  function addDevice(id) {
    if (devices.has(id)) return devices.get(id);
    if (!validId(id) || devices.size >= 50) return null;
    const article = document.createElement("article");
    article.className = "device";
    article.innerHTML =
      '<div class="device-head"><div class="device-icon" aria-hidden="true">◉</div><span class="tag"></span></div><h3></h3><div class="device-id"></div><p class="muted availability"></p><dl class="sensor-values"></dl><p class="muted received-at">Chưa có bản tin</p><div class="actions"><button class="on-btn" type="button">Bật / ON</button><button class="off-btn" type="button">Tắt / OFF</button></div><p class="response" role="status">Chưa có trạng thái phần cứng. Chỉ gửi ON/OFF nếu firmware hỗ trợ.</p>';
    const find = (selector) => article.querySelector(selector);
    find("h3").textContent = names[id] || id;
    find(".device-id").textContent = id;
    const d = {
      id,
      state: null,
      pending: null,
      availability: null,
      tag: find(".tag"),
      on: find(".on-btn"),
      off: find(".off-btn"),
      response: find(".response"),
      values: find(".sensor-values"),
      received: find(".received-at"),
      availabilityNode: find(".availability"),
    };
    d.availabilityNode.textContent = "Chưa biết trạng thái kết nối thiết bị";
    d.on.addEventListener("click", () => control(id, "ON"));
    d.off.addEventListener("click", () => control(id, "OFF"));
    devices.set(id, d);
    $("devices").append(article);
    const option = document.createElement("option");
    option.value = id;
    option.textContent = names[id] || id;
    $("labDevice").append(option);
    $("deviceMessage").textContent =
      "Thiết bị được nhận diện theo topic; giá trị và thời điểm dưới đây là bản tin cuối web đã nhận.";
    refresh();
    return d;
  }
  function receive(topic, bytes, packet = {}) {
    if (!session || bytes.length > 16384) return;
    const prefix = `${session.root}/`;
    if (!topic.startsWith(prefix)) return;
    const levels = topic.slice(prefix.length).split("/");
    if (
      levels.length !== 2 ||
      !validId(levels[0]) ||
      !["status", "telemetry", "availability"].includes(levels[1])
    )
      return;
    const [id, kind] = levels,
      raw = bytes.toString();
    let data;
    if (kind === "availability" && ["online", "offline"].includes(raw.trim()))
      data = raw.trim();
    else {
      try {
        data = JSON.parse(raw);
      } catch {
        log(`${topic}: JSON không hợp lệ; chưa cập nhật thiết bị.`, true);
        return;
      }
      if (!data || typeof data !== "object" || Array.isArray(data)) {
        log(`${topic}: payload cần là JSON object.`, true);
        return;
      }
    }
    if (kind === "status" && !["ON", "OFF"].includes(data.state)) {
      log(`${topic}: status thiếu state ON/OFF.`, true);
      return;
    }
    if (
      kind === "availability" &&
      !["online", "offline"].includes(
        typeof data === "string" ? data : data.state,
      )
    ) {
      log(`${topic}: availability cần online/offline.`, true);
      return;
    }
    const d = addDevice(id);
    if (!d) return;
    let confirmed = false;
    if (kind === "status") {
      if (packet.retain && d.pending)
        log(
          `${topic}: retained status không được dùng để xác nhận lệnh đang chờ.`,
        );
      else {
        d.state = data.state;
        if (
          d.pending &&
          !packet.retain &&
          data.requestId === d.pending.requestId &&
          data.state === d.pending.cmd
        ) {
          clearTimeout(d.pending.timer);
          d.pending = null;
          confirmed = true;
          d.response.textContent = `Firmware xác nhận ${data.state}, requestId khớp.`;
        } else
          d.response.textContent = `Đã nhận state ${data.state}${packet.retain ? " (retained)" : ""}${d.pending ? "; chưa xác nhận requestId của lệnh đang chờ" : ""}.`;
      }
    } else if (kind === "telemetry") {
      d.values.replaceChildren();
      for (const [key, value] of Object.entries(data).slice(0, 20)) {
        const dt = document.createElement("dt"),
          dd = document.createElement("dd");
        dt.textContent = key;
        dd.textContent =
          typeof value === "object"
            ? JSON.stringify(value).slice(0, 300)
            : String(value).slice(0, 300);
        d.values.append(dt, dd);
      }
    } else {
      d.availability = typeof data === "string" ? data : data.state;
      d.availabilityNode.textContent = `Availability cuối nhận: ${d.availability}${packet.retain ? " (retained; có thể cũ)" : ""}`;
    }
    d.received.textContent = `Web nhận lúc ${new Date().toLocaleTimeString("vi-VN")}${packet.retain ? " · Retained: dữ liệu đã lưu, có thể cũ" : ""}`;
    lab.received(topic, raw, kind, !!packet.retain, confirmed);
    log(
      `RX ${topic} · ${raw.slice(0, 600)}${packet.retain ? " [retained]" : ""}`,
    );
    refresh();
  }
  function control(id, cmd) {
    const d = devices.get(id);
    if (
      !d ||
      !client?.connected ||
      !session ||
      d.pending ||
      d.availability === "offline" ||
      !["ON", "OFF"].includes(cmd)
    )
      return;
    const requestId = makeId(),
      s = session,
      c = client;
    const topic = `${s.root}/${id}/control`,
      payload = JSON.stringify({ command: cmd, requestId });
    const pending = { cmd, requestId, timer: null };
    d.pending = pending;
    d.response.textContent = "Đang chờ firmware trả status cùng requestId…";
    lab.sent(topic, payload);
    log(`TX ${topic} · ${payload}`);
    refresh();
    const fail = (text) => {
      if (session !== s || d.pending !== pending) return;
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
          "Chưa nhận status khớp sau 10 giây. Chưa xác định kết quả lệnh; kiểm tra thiết bị trước khi gửi lại.",
        ),
      10000,
    );
    c.publish(topic, payload, { qos: 1, retain: false }, (error) => {
      if (session !== s || d.pending !== pending) return;
      if (error) fail("Không gửi được lệnh MQTT: " + error.message);
      else {
        lab.ack();
        log(`PUBACK từ Mosquitto · requestId ${requestId}`);
      }
    });
  }
  $("addDeviceForm").addEventListener("submit", (event) => {
    event.preventDefault();
    const id = $("deviceId").value.trim();
    if (!session || !validId(id)) {
      $("deviceMessage").textContent =
        "ID chỉ gồm chữ, số, _ và -; cần kết nối broker trước.";
      return;
    }
    const d = addDevice(id);
    $("deviceMessage").textContent = d
      ? `Đang theo dõi ${id}. Thêm ID không có nghĩa thiết bị đã kết nối.`
      : "Tối đa 50 thiết bị trong một phiên.";
    if (d) $("labDevice").value = id;
  });
  $("labSend").addEventListener("click", () =>
    control($("labDevice").value, $("labCommand").value),
  );
  $("logout").addEventListener("click", () =>
    disconnect("Đã ngắt kết nối Mosquitto."),
  );
  $("clearLog").addEventListener("click", () => $("logs").replaceChildren());
  $("reveal").addEventListener("click", () => {
    const show = $("password").type === "password";
    $("password").type = show ? "text" : "password";
    $("reveal").textContent = show ? "Ẩn" : "Hiện";
    $("reveal").setAttribute("aria-pressed", String(show));
  });
  window.addEventListener("pagehide", () => {
    generation++;
    client?.end(true);
  });
  refresh();
  connection("Chưa kết nối Mosquitto");
})();
