"use strict";

// Public display defaults only. Authorized sensor topics come from Cloudflare D1 API.
window.MQTT_CONFIG = Object.freeze({
  brokerUrl: "wss://test.mosquitto.org:8081/mqtt",
});
