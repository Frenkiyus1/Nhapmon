"use strict";

// An independent MQTT device client: only measurements/actuation are simulated.
(() => {
  const $ = (id) => document.getElementById(id);
  const api = window.SmartHomeAPI;
  let webUser = null;
  let client = null,
    session = null,
    generation = 0,
    connectionTimer,
    state = "ON",
    closing = false,
    lastManualSend = 0;
  const processed = new Map();
  const fields = ["sensorChoice", "sensorConnect"];
  const makeId = () =>
    Array.from(crypto.getRandomValues(new Uint8Array(12)), (n) =>
      n.toString(16).padStart(2, "0"),
    ).join("");
  function message(text, error = false) {
    $("sensorMessage").textContent = text;
    $("sensorMessage").className = "message " + (error ? "error" : "");
  }

  function ui(phase) {
    const ready = phase === "ready";
    for (const id of fields) $(id).disabled = phase !== "idle";
    $("sensorDisconnect").disabled = phase === "idle" || closing;
    $("sensorSend").disabled = !ready || state !== "ON" || closing;
    $("sensorConnect").textContent = phase === "connecting" ? "Đang kết nối…" : "Kết nối sensor";
    $("sensorConnection").textContent = ready
      ? "Đã kết nối"
      : phase === "connecting"
        ? "Đang kết nối…"
        : "Chưa kết nối";
    $("sensorDot").className = "dot " + (ready ? "online" : "offline");
    $("sensorState").textContent = ready ? state : "Chưa kết nối";
    $("sensorState").className = "tag " + (ready && state === "ON" ? "on" : "off");
  }

  function stop(text, error = false) {
    generation++;
    clearTimeout(connectionTimer);
    const old = client;
    client = null;
    session = null;
    closing = false;
    processed.clear();
    lastManualSend = 0;
    old?.end(true);
    $("sensorPassword").value = "";
    ui("idle");
    message(text, error);
  }

  async function configuration() {
    if (!webUser) throw new Error("Bạn cần đăng nhập web trước.");
    const selected = await api.sensor($("sensorChoice").value);
    if (!selected.canControl)
      throw new Error("Tài khoản này chỉ có quyền xem sensor, không được chạy thiết bị giả lập.");
    return {
      url: selected.brokerUrl,
      root: selected.topicBase,
      id: selected.deviceId,
    };
  }

  function publish(kind, data, retain = false) {
    const c = client,
      s = session;
    if (!s || !c?.connected || closing) return;
    const payload = typeof data === "string" ? data : JSON.stringify(data),
      topic = `${s.root}/${kind}`;
    c.publish(topic, payload, { qos: 1, retain }, (error) => {
      if (s !== session || c !== client) return;
      if (error) {
        message(`Không gửi được ${kind}: ${error.message}`, true);
      }
    });
  }

  function telemetry() {
    if (!session || state !== "ON" || closing) return;
    const temperature = Number($("temperature").value),
      humidity = Number($("humidity").value);
    if (
      !$("temperature").value ||
      !$("humidity").value ||
      !Number.isFinite(temperature) ||
      !Number.isFinite(humidity) ||
      temperature < -40 ||
      temperature > 100 ||
      humidity < 0 ||
      humidity > 100
    ) {
      message("Nhập nhiệt độ từ -40 đến 100 °C và độ ẩm từ 0 đến 100 %.", true);
      return;
    }
    publish(
      "telemetry",
      {
        temperature,
        humidity,
        source: "pc-simulator",
        sampledAt: new Date().toISOString(),
      },
      true,
    );
    $("sensorLastSent").textContent = `Đã gửi lúc ${new Date().toLocaleTimeString("vi-VN")}`;
  }

  function receive(topic, bytes, packet = {}) {
    if (!session || topic !== `${session.root}/control` || closing) return;
    if (packet.retain) {
      return;
    }
    if (bytes.length > 2048) {
      return;
    }
    let command;
    try {
      command = JSON.parse(bytes.toString());
    } catch {
      return;
    }
    if (
      !command ||
      typeof command !== "object" ||
      !["ON", "OFF"].includes(command.command) ||
      typeof command.requestId !== "string" ||
      !/^[A-Za-z0-9_-]{1,128}$/.test(command.requestId)
    ) {
      return;
    }
    const previous = processed.get(command.requestId);
    if (previous) {
      if (previous.command !== command.command) {
        return;
      }
      publish("status", previous.response, true);
      return;
    }
    state = command.command;
    const response = {
      state,
      requestId: command.requestId,
      source: "pc-simulator",
    };
    processed.set(command.requestId, { command: command.command, response });
    while (processed.size > 100) processed.delete(processed.keys().next().value);
    ui("ready");
    publish("status", response, true);
    message(state === "ON" ? "Sensor đã bật" : "Sensor đã tắt");
    if (state === "ON") telemetry();
  }
  $("sensorForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    if (client || fields.some((id) => $(id).disabled)) return;
    const attempt = ++generation;
    closing = false;
    state = "ON";
    ui("connecting");
    message("Đang kết nối…");
    try {
      const config = await configuration();
      if (attempt !== generation) return;
      await api.loadMqtt();
      if (attempt !== generation) return;
      const c = window.mqtt.connect(config.url, {
        clientId: `ete9_sensor_${makeId()}`,
        protocolVersion: 4,
        clean: true,
        keepalive: 20,
        reconnectPeriod: 0,
        connectTimeout: 12000,
        queueQoSZero: false,
        resubscribe: false,
        will: {
          topic: `${config.root}/availability`,
          payload: "offline",
          qos: 1,
          retain: true,
        },
      });
      client = c;
      $("sensorPassword").value = "";
      connectionTimer = setTimeout(() => {
        if (attempt === generation)
          stop("Quá thời gian kết nối/subscribe. Kiểm tra broker, tài khoản và ACL.", true);
      }, 15000);
      const buffered = [];
      c.on("message", (topic, bytes, packet) => {
        if (attempt !== generation) return;
        if (!session) {
          if (buffered.length < 20) buffered.push([topic, bytes, packet]);
        } else receive(topic, bytes, packet);
      });
      c.on("connect", () => {
        c.subscribe(`${config.root}/control`, { qos: 1 }, (error, granted) => {
          if (attempt !== generation) return;
          if (error || !granted?.length || granted.some((item) => item.qos >= 128)) {
            stop("Broker từ chối subscribe control. Kiểm tra ACL của sensor.", true);
            return;
          }
          clearTimeout(connectionTimer);
          session = config;
          ui("ready");
          publish("availability", "online", true);
          publish("status", { state, source: "pc-simulator" }, true);
          telemetry();
          message("Đã kết nối");
          for (const args of buffered) receive(...args);
        });
      });
      c.on("error", (error) => {
        if (attempt === generation) stop(`Lỗi MQTT: ${error.message}`, true);
      });
      c.on("close", () => {
        if (attempt === generation)
          stop("Mất kết nối broker. Sensor đã dừng gửi; kết nối lại để tiếp tục.", true);
      });
    } catch (error) {
      if (attempt === generation) {
        stop(error.message, true);
        if (error.status === 401) clearAccount();
      }
    }
  });
  $("sensorSend").addEventListener("click", () => {
    if (!session || state !== "ON" || closing) return;
    const now = Date.now();
    if (now - lastManualSend < 1000) return;
    lastManualSend = now;
    telemetry();
  });
  $("sensorDisconnect").addEventListener("click", () => {
    if (!session || !client?.connected) {
      stop("Đã hủy kết nối.");
      return;
    }
    if (closing) return;
    closing = true;
    ui("ready");
    const attempt = generation,
      c = client;
    // Wait for PUBACK for offline before a graceful MQTT DISCONNECT suppresses the Will.
    const timer = setTimeout(() => {
      if (attempt === generation)
        stop("Đã ngắt kết nối; chưa xác nhận gửi offline. Broker sẽ xử lý Last Will.");
    }, 3000);
    c.publish(`${session.root}/availability`, "offline", { qos: 1, retain: true }, (error) => {
      clearTimeout(timer);
      if (attempt !== generation) return;
      if (error) {
        stop("Đã ngắt kết nối; chưa gửi được offline. Broker sẽ xử lý Last Will.");
        return;
      }
      generation++;
      const finish = generation;
      clearTimeout(connectionTimer);
      client = null;
      c.end(false, {}, () => {
        if (finish === generation) stop("Đã gửi offline và ngắt kết nối MQTT.");
      });
      connectionTimer = setTimeout(() => {
        if (finish === generation) stop("Đã ngắt kết nối sensor.");
      }, 3000);
    });
  });
  window.addEventListener("pagehide", () => {
    generation++;
    clearTimeout(connectionTimer);
    client?.end(true);
  });
  async function setAccount(user) {
    const result = await api.sensors();
    webUser = user;
    $("sensorAccountName").textContent = user.username;
    $("sensorChoice").replaceChildren();
    for (const sensor of result.sensors.filter((sensor) => sensor.canControl)) {
      const option = document.createElement("option");
      option.value = sensor.id;
      option.textContent = sensor.name;
      $("sensorChoice").append(option);
    }
    $("sensorPassword").value = "";
    $("sensorLoginForm").hidden = true;
    $("sensorAccount").hidden = false;
    $("sensorForm").hidden = false;
    $("sensorConnect").disabled = !$("sensorChoice").options.length;
    message($("sensorChoice").options.length ? "" : "Tài khoản chưa có sensor được điều khiển.");
  }

  function clearAccount() {
    webUser = null;
    $("sensorLoginForm").hidden = false;
    $("sensorAccount").hidden = true;
    $("sensorForm").hidden = true;
    $("sensorPassword").value = "";
  }
  $("sensorLoginForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    $("sensorLogin").disabled = true;
    try {
      const result = await api.login($("sensorUsername").value.trim(), $("sensorPassword").value);
      await setAccount(result.user);
    } catch (error) {
      clearAccount();
      message(error.message, true);
    } finally {
      $("sensorLogin").disabled = false;
    }
  });
  $("sensorLogout").addEventListener("click", async () => {
    try {
      await api.logout();
      stop("Đã đăng xuất và ngắt sensor.");
      clearAccount();
    } catch (error) {
      message("Chưa đăng xuất được: " + error.message, true);
    }
  });
  let checkingAccount = false;
  async function checkAccount() {
    if (!webUser || checkingAccount) return;
    checkingAccount = true;
    try {
      const result = await api.session();
      if (result.user.username !== webUser?.username) {
        stop("Tài khoản đã đổi ở tab khác.");
        clearAccount();
      }
    } catch (error) {
      if (error.status === 401) {
        stop("Phiên web đã hết hạn. Sensor đã ngắt kết nối.", true);
        clearAccount();
      }
    } finally {
      checkingAccount = false;
    }
  }
  setInterval(checkAccount, 60000);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) void checkAccount();
  });
  ui("idle");
  $("sensorLogin").disabled = true;
  api
    .session()
    .then((result) => setAccount(result.user))
    .catch((error) => {
      if (error.status !== 401) message(error.message, true);
    })
    .finally(() => {
      $("sensorLogin").disabled = false;
    });
})();
