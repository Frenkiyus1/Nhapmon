"use strict";

// In-memory pub/sub for the learning mode only. Live mode uses MQTT.js in index.html.
class LearningBroker {
  constructor() {
    this.subscriptions = new Map();
  }
  subscribe(client, topic) {
    this.subscriptions.set(client, topic);
  }
  unsubscribe(client) {
    this.subscriptions.delete(client);
  }
  static matches(filter, topic) {
    const parts = filter.split("/"),
      levels = topic.split("/");
    if (levels[0].startsWith("$") && ["+", "#"].includes(parts[0]))
      return false;
    for (let i = 0; i < parts.length; i++) {
      if (parts[i] === "#") return i === parts.length - 1;
      if (i >= levels.length || (parts[i] !== "+" && parts[i] !== levels[i]))
        return false;
    }
    return parts.length === levels.length;
  }
  publish(topic, payload) {
    return [...this.subscriptions]
      .filter(([, filter]) => LearningBroker.matches(filter, topic))
      .map(([client]) => ({ client, topic, payload }));
  }
}

window.MqttLearningLab = class MqttLearningLab {
  constructor(options) {
    this.options = options;
    this.$ = (id) => document.getElementById(id);
    this.busy = false;
    this.epoch = 0;
    this.states = new Map();
    this.broker = new LearningBroker();
    this.$("labSend").addEventListener("click", () =>
      options.onCommand(this.$("labDevice").value, this.$("labCommand").value),
    );
    for (const id of ["labDevice", "labOffline", "labUnsubscribe"]) {
      this.$(id).addEventListener("change", () => {
        if (!this.busy) {
          this.updateSubscriptions();
          this.clearTrace();
        }
      });
    }
  }
  configure(ids, mode) {
    this.reset();
    this.mode = mode;
    this.ids = ids;
    this.$("labDevice").replaceChildren();
    for (const id of ids) {
      const option = document.createElement("option");
      option.value = id;
      option.textContent = this.options.names[id]?.[0] || id;
      this.$("labDevice").append(option);
      this.states.set(id, "OFF");
    }
    const demo = mode === "demo";
    this.$("labMode").textContent = demo
      ? "Mô phỏng trong trình duyệt"
      : "MQTT thật · Quan sát từ web";
    this.$("labExperiments").hidden = !demo;
    this.$("labSensorTitle").textContent = demo
      ? "Thiết bị / actuator"
      : "Server C (thay thiết bị)";
    this.$("labDescription").textContent = demo
      ? "Mọi chặng dưới đây được mô phỏng bằng mô hình publish/subscribe trong trình duyệt. Chọn thiết bị và gửi lệnh để quan sát."
      : "Dữ liệu web gửi/nhận qua broker thật. Web không quan sát trực tiếp việc broker chuyển tiếp hoặc server C xử lý; chỉ phản hồi nhận được mới xác nhận kết quả.";
    this.updateSubscriptions();
    this.clearTrace();
  }
  reset() {
    this.epoch++;
    this.busy = false;
    this.active = null;
    this.states.clear();
    this.broker.subscriptions.clear();
    this.$("labOffline").checked = false;
    this.$("labUnsubscribe").checked = false;
    this.setBusy(false);
    this.clearTrace();
  }
  setBusy(value) {
    this.busy = value;
    for (const id of [
      "labSend",
      "labDevice",
      "labCommand",
      "labOffline",
      "labUnsubscribe",
      "labSpeed",
    ])
      this.$(id).disabled = value;
    this.options.onBusy();
  }
  updateSubscriptions() {
    const session = this.options.getSession();
    if (!session) return;
    const root = `${this.options.base}/${session.uid}`;
    this.broker.subscriptions.clear();
    if (!this.$("labUnsubscribe").checked)
      this.broker.subscribe("web", `${root}/+/status`);
    for (const id of this.ids || []) {
      if (!(id === this.$("labDevice").value && this.$("labOffline").checked))
        this.broker.subscribe(`device/${id}`, `${root}/${id}/control`);
    }
    const list = this.$("labSubscriptions");
    list.replaceChildren();
    const lines =
      this.mode === "live"
        ? [
            `Web subscribe: ${root}/+/status`,
            `Server C subscribe (theo server.c): ${this.options.base}/+/+/control`,
          ]
        : [...this.broker.subscriptions].map(
            ([client, filter]) =>
              `${client === "web" ? "Web" : client.replace("device/", "Thiết bị ")} subscribe: ${filter}`,
          );
    for (const text of lines) {
      const li = document.createElement("li");
      li.textContent = text;
      list.append(li);
    }
    if (this.mode === "demo" && this.$("labOffline").checked) {
      const li = document.createElement("li");
      li.textContent =
        "Thiết bị đang chọn đã ngắt kết nối; không có subscription hoạt động cho lệnh của nó.";
      list.append(li);
    }
    if (this.mode === "demo" && this.$("labUnsubscribe").checked) {
      const li = document.createElement("li");
      li.textContent =
        "Web chưa subscribe trạng thái: broker sẽ không chuyển trạng thái về web.";
      list.append(li);
    }
  }
  clearTrace() {
    this.$("labTrace").replaceChildren();
    this.$("labControlTopic").textContent = "Chưa gửi lệnh";
    this.$("labStatusTopic").textContent = "Chưa có phản hồi";
    this.$("labControlPayload").textContent = "—";
    this.$("labStatusPayload").textContent = "—";
    this.$("labStep").textContent = "Sẵn sàng";
    this.$("labExplanation").textContent =
      "Bấm “Gửi lệnh” hoặc Bật / Tắt trên thẻ thiết bị bên dưới.";
    this.$("labWebState").textContent = "Chờ trạng thái mới";
    this.$("labBrokerState").textContent = "Chờ bản tin";
    const id = this.$("labDevice").value;
    this.$("labSensorState").textContent =
      this.mode === "live"
        ? "Không quan sát trực tiếp"
        : this.$("labOffline").checked
          ? "Offline"
          : `Thực tế mô phỏng: ${this.states.get(id) || "OFF"}`;
    this.highlight();
  }
  highlight(node, link, direction) {
    for (const id of ["labWeb", "labBroker", "labSensor"])
      this.$(id).classList.toggle("active", id === node);
    for (const id of ["labLinkA", "labLinkB"]) {
      this.$(id).classList.toggle(
        "sending",
        id === link && direction === "forward",
      );
      this.$(id).classList.toggle(
        "returning",
        id === link && direction === "backward",
      );
    }
  }
  step(title, explanation, node, link, direction) {
    this.$("labStep").textContent = title;
    this.$("labExplanation").textContent = explanation;
    this.highlight(node, link, direction);
    const li = document.createElement("li"),
      strong = document.createElement("strong"),
      span = document.createElement("span");
    strong.textContent = title;
    span.textContent = explanation;
    li.append(strong, span);
    this.$("labTrace").append(li);
  }
  prepare(id, cmd) {
    this.$("labDevice").value = id;
    this.$("labCommand").value = cmd;
    this.updateSubscriptions();
    this.clearTrace();
    const session = this.options.getSession();
    const topic = `${this.options.base}/${session.uid}/${id}`;
    this.active = {
      id,
      cmd,
      controlTopic: `${topic}/control`,
      statusTopic: `${topic}/status`,
    };
    this.$("labControlTopic").textContent = this.active.controlTopic;
    this.$("labControlPayload").textContent =
      this.mode === "demo" ? cmd : `••••••:${cmd} (ẩn mật khẩu)`;
    this.setBusy(true);
    return this.active;
  }
  async send(id, cmd) {
    if (
      this.busy ||
      this.mode !== "demo" ||
      !this.ids.includes(id) ||
      !["ON", "OFF"].includes(cmd)
    )
      return;
    const packet = this.prepare(id, cmd),
      epoch = ++this.epoch;
    const delay = Number(this.$("labSpeed").value);
    const wait = () =>
      new Promise((resolve) =>
        setTimeout(() => resolve(epoch === this.epoch), delay),
      );
    this.step(
      "1 / 6 · Web publish lệnh",
      `Gửi ${cmd} vào topic control. Web không gửi trực tiếp tới thiết bị.`,
      "labWeb",
      "labLinkA",
      "forward",
    );
    this.options.onLog(
      `[Mô phỏng] Web PUBLISH ${packet.controlTopic} → ${cmd}`,
    );
    if (!(await wait())) return;
    const deliveries = this.broker.publish(packet.controlTopic, cmd);
    this.$("labBrokerState").textContent = "Đã nhận lệnh · PUBACK";
    this.step(
      "2 / 6 · Broker định tuyến",
      "Broker mô phỏng nhận PUBLISH (QoS 1) và xác nhận PUBACK cho web. Sau đó đối chiếu subscription để chuyển tiếp.",
      "labBroker",
      "labLinkB",
      "forward",
    );
    if (!(await wait())) return;
    if (!deliveries.some((item) => item.client === `device/${id}`)) {
      this.step(
        "Dừng · Thiết bị offline",
        "Broker đã nhận lệnh nhưng không có subscription thiết bị đang hoạt động. PUBACK không đồng nghĩa thiết bị đã bật. Với cấu hình mô hình này, lệnh không được lưu để gửi lại.",
        "labBroker",
      );
      this.options.onLog(
        "[Mô phỏng] Thiết bị offline; không thực thi lệnh.",
        true,
      );
      this.setBusy(false);
      return;
    }
    this.states.set(id, cmd);
    this.$("labSensorState").textContent = `Thực tế mô phỏng: ${cmd}`;
    this.step(
      "3 / 6 · Thiết bị nhận và thực hiện",
      `Subscription khớp topic control. ${this.options.names[id]?.[0] || id} chuyển sang ${cmd} trong mô hình.`,
      "labSensor",
    );
    if (!(await wait())) return;
    this.$("labStatusTopic").textContent = packet.statusTopic;
    this.$("labStatusPayload").textContent = cmd;
    this.step(
      "4 / 6 · Thiết bị publish trạng thái",
      `Thiết bị gửi bản tin mới trên topic status với payload ${cmd}. Đây là phản hồi ứng dụng, tách biệt với PUBACK.`,
      "labSensor",
      "labLinkB",
      "backward",
    );
    if (!(await wait())) return;
    const responses = this.broker.publish(packet.statusTopic, cmd);
    this.$("labBrokerState").textContent = "Đã nhận trạng thái";
    this.step(
      "5 / 6 · Broker định tuyến trạng thái",
      "Broker tìm các client có subscription khớp topic status. Một topic có thể có nhiều subscriber.",
      "labBroker",
      "labLinkA",
      "backward",
    );
    if (!(await wait())) return;
    if (!responses.some((item) => item.client === "web")) {
      this.step(
        "Dừng · Web chưa subscribe",
        `Thiết bị đã chuyển sang ${cmd}, nhưng web không nhận bản tin trạng thái. Thẻ thiết bị giữ trạng thái cũ; đây là lý do cần SUBSCRIBE trước khi gửi lệnh.`,
        "labBroker",
      );
      this.$("labWebState").textContent = "Không nhận được trạng thái mới";
      this.options.onLog(
        "[Mô phỏng] Không có subscription web; thẻ thiết bị chưa cập nhật.",
        true,
      );
      this.setBusy(false);
      return;
    }
    this.$("labWebState").textContent = `Đã nhận ${cmd}`;
    this.step(
      "6 / 6 · Web nhận và cập nhật",
      `Topic status khớp bộ lọc của web. Giao diện cập nhật ${cmd} sau khi nhận phản hồi từ thiết bị mô phỏng.`,
      "labWeb",
    );
    this.options.onStatus(
      id,
      cmd,
      `Đã nhận trạng thái ${cmd} từ thiết bị mô phỏng.`,
    );
    this.setBusy(false);
  }
  beginLive(id, cmd) {
    this.prepare(id, cmd);
    this.step(
      "Web gửi PUBLISH",
      "Lệnh đang được gửi tới broker thật. Các chặng bên trong broker và server C không quan sát trực tiếp được từ web.",
      "labWeb",
      "labLinkA",
      "forward",
    );
  }
  liveAck() {
    if (!this.busy || this.mode !== "live") return;
    this.$("labBrokerState").textContent = "Broker đã PUBACK";
    this.step(
      "Web nhận PUBACK",
      "Broker đã xác nhận chặng QoS 1 từ web. Vẫn đang chờ bản tin status từ server C; chưa kết luận thiết bị đã thực hiện.",
      "labBroker",
    );
  }
  finishLive(success, text) {
    if (!this.busy || this.mode !== "live") return;
    if (success) {
      this.$("labStatusTopic").textContent = this.active.statusTopic;
      this.$("labStatusPayload").textContent = text;
      this.$("labWebState").textContent = `Server xác nhận ${this.active.cmd}`;
      this.step(
        "Web nhận bản tin status",
        "Đã nhận phản hồi ứng dụng từ server C qua broker. Server C hiện mô phỏng thiết bị, chưa xác nhận phần cứng thật.",
        "labWeb",
        "labLinkA",
        "backward",
      );
    } else this.step("Không có xác nhận thành công", text, "labWeb");
    this.setBusy(false);
  }
};
