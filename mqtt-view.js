"use strict";

window.MqttView = class MqttView {
  constructor() {
    this.$ = (id) => document.getElementById(id);
    this.reset();
  }
  reset() {
    this.$("labWebState").textContent = "Chưa kết nối";
    this.$("labBrokerState").textContent = "Chưa kết nối";
    this.$("labSensorState").textContent = "Chưa có dữ liệu";
    this.highlight();
  }
  configure(broker) {
    this.reset();
    this.$("labWebState").textContent = "Đang theo dõi";
    this.$("labBrokerState").textContent = new URL(broker).host;
  }
  highlight(node, link, direction) {
    clearTimeout(this.animationTimer);
    for (const id of ["labWeb", "labBroker", "labSensor"])
      this.$(id).classList.toggle("active", id === node);
    for (const id of ["labLinkA", "labLinkB"]) {
      this.$(id).classList.toggle("sending", id === link && direction === "forward");
      this.$(id).classList.toggle("returning", id === link && direction === "backward");
    }
    if (node) this.animationTimer = setTimeout(() => this.highlight(), 900);
  }
  sent() {
    this.$("labWebState").textContent = "Đã gửi lệnh";
    this.highlight("labWeb", "labLinkA", "forward");
  }
  ack() {
    this.$("labBrokerState").textContent = "Đã nhận lệnh";
  }
  received(retained, confirmed) {
    this.$("labWebState").textContent = confirmed ? "Đã xác nhận lệnh" : "Đã nhận dữ liệu";
    this.$("labSensorState").textContent = retained ? "Dữ liệu đã lưu" : "Đã gửi dữ liệu";
    this.highlight("labWeb", "labLinkA", "backward");
  }
  failure() {
    this.$("labWebState").textContent = "Chưa xác nhận lệnh";
    this.highlight("labWeb");
  }
};
