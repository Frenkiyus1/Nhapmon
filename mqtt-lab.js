"use strict";

// Observations from the real MQTT connection. No local broker/device simulation.
window.MqttLearningLab = class MqttLearningLab {
  constructor() {
    this.$ = (id) => document.getElementById(id);
    this.reset();
  }
  reset() {
    this.$("labTrace").replaceChildren();
    for (const id of [
      "labControlTopic",
      "labStatusTopic",
      "labControlPayload",
      "labStatusPayload",
    ])
      this.$(id).textContent = "—";
    this.$("labStep").textContent = "Chưa có bản tin";
    this.$("labExplanation").textContent =
      "Kết nối Mosquitto và chờ sensor gửi dữ liệu hoặc gửi lệnh tới thiết bị.";
    this.$("labWebState").textContent = "Chưa kết nối";
    this.$("labBrokerState").textContent = "Chưa kết nối";
    this.$("labSensorState").textContent = "Chưa có dữ liệu";
    this.highlight();
  }
  configure(root, broker, filters) {
    this.reset();
    this.$("labMode").textContent = "MQTT thật · Mosquitto";
    this.$("labWebState").textContent = "Đã subscribe";
    this.$("labBrokerState").textContent = new URL(broker).host;
    this.$("labSubscriptions").replaceChildren();
    for (const filter of filters) {
      const li = document.createElement("li");
      li.textContent = `Web subscribe: ${filter}`;
      this.$("labSubscriptions").append(li);
    }
    const li = document.createElement("li");
    li.textContent = `Firmware thiết bị điều khiển cần subscribe: ${root}/<deviceId>/control (web không kiểm tra trực tiếp subscription phía thiết bị).`;
    this.$("labSubscriptions").append(li);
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
  event(title, text, node, link, direction) {
    this.$("labStep").textContent = title;
    this.$("labExplanation").textContent = text;
    this.highlight(node, link, direction);
    const li = document.createElement("li"),
      strong = document.createElement("strong"),
      span = document.createElement("span");
    strong.textContent = `${new Date().toLocaleTimeString("vi-VN")} · ${title}`;
    span.textContent = text;
    li.append(strong, span);
    this.$("labTrace").append(li);
    while (this.$("labTrace").children.length > 30)
      this.$("labTrace").firstChild.remove();
  }
  sent(topic, payload) {
    this.$("labControlTopic").textContent = topic;
    this.$("labControlPayload").textContent = payload;
    this.$("labWebState").textContent = "Đã gọi PUBLISH";
    this.event(
      "Web → Mosquitto · PUBLISH lệnh",
      "Đã gửi yêu cầu qua kết nối MQTT. Chờ PUBACK từ broker và status có requestId khớp từ firmware.",
      "labWeb",
      "labLinkA",
      "forward",
    );
  }
  ack() {
    this.$("labBrokerState").textContent = "Đã nhận PUBACK";
    this.event(
      "Mosquitto → Web · PUBACK",
      "Broker đã nhận lệnh ở QoS 1. Chưa có bằng chứng thiết bị đã nhận hoặc thực hiện lệnh; các chặng bên trong broker không được web quan sát trực tiếp.",
      "labBroker",
    );
  }
  received(topic, payload, kind, retained, confirmed) {
    this.$("labStatusTopic").textContent = topic;
    this.$("labStatusPayload").textContent = payload;
    this.$("labWebState").textContent = "Đã nhận bản tin";
    this.$("labSensorState").textContent = retained
      ? "Dữ liệu lưu trên broker"
      : "Đã nhận dữ liệu qua broker";
    const meaning = retained
      ? "Bản tin retained: đây là giá trị đã được broker lưu, không chứng minh sensor đang online."
      : "Web thực sự nhận bản tin qua Mosquitto. Topic/payload phải khớp quy ước firmware.";
    this.event(
      confirmed
        ? "Thiết bị → Mosquitto → Web · Xác nhận lệnh"
        : `Mosquitto → Web · ${kind}${retained ? " (retained)" : ""}`,
      confirmed
        ? "Status không retained có requestId và state khớp lệnh đang chờ. Firmware báo đã thực hiện; web cập nhật theo phản hồi này."
        : meaning,
      "labWeb",
      "labLinkA",
      "backward",
    );
  }
  failure(text) {
    this.event("Chưa xác nhận được lệnh", text, "labWeb");
  }
};
