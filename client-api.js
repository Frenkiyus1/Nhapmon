"use strict";
(() => {
  let mqttLoading = null;
  window.SmartHomeAPI = Object.freeze({
    async request(path, options = {}) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 15000);
      let response;
      try {
        response = await fetch("/api/" + path, {
          credentials: "same-origin",
          cache: "no-store",
          ...options,
          signal: options.signal || controller.signal,
          headers: {
            "Content-Type": "application/json",
            ...(options.headers || {}),
          },
        });
      } catch (error) {
        throw new Error(
          error.name === "AbortError"
            ? "Website phản hồi quá lâu. Vui lòng thử lại."
            : "Không kết nối được API website. Kiểm tra mạng rồi thử lại.",
        );
      } finally {
        clearTimeout(timer);
      }
      let data;
      try {
        data = await response.json();
      } catch {
        throw new Error("API trả về dữ liệu không hợp lệ. Kiểm tra cấu hình Worker và D1.");
      }
      if (!response.ok) {
        const error = new Error(data.error || "Không truy cập được API.");
        error.status = response.status;
        throw error;
      }
      return data;
    },
    login(username, password) {
      return this.request("login", {
        method: "POST",
        body: JSON.stringify({ username, password }),
      });
    },
    logout() {
      return this.request("logout", { method: "POST", body: "{}" });
    },
    session() {
      return this.request("session");
    },
    sensors() {
      return this.request("sensors");
    },
    sensor(id) {
      return this.request("sensors/" + encodeURIComponent(id));
    },
    loadMqtt() {
      if (window.mqtt) return Promise.resolve();
      if (mqttLoading) return mqttLoading;
      return (mqttLoading = new Promise((resolve, reject) => {
        const script = document.createElement("script");
        const fail = () => {
          clearTimeout(timer);
          script.remove();
          mqttLoading = null;
          reject(new Error("Không tải được MQTT.js. Kiểm tra Internet rồi thử lại."));
        };
        const timer = setTimeout(fail, 15000);
        script.src = "https://cdn.jsdelivr.net/npm/mqtt@5.10.3/dist/mqtt.min.js";
        script.onload = () => {
          clearTimeout(timer);
          window.mqtt ? resolve() : fail();
        };
        script.onerror = fail;
        document.head.append(script);
      }));
    },
  });
})();
