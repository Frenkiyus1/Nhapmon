const SESSION_AGE = 8 * 60 * 60;
const COOKIE = "smarthome_session";
const encoder = new TextEncoder();
const hex = (value) =>
  Array.from(new Uint8Array(value), (n) =>
    n.toString(16).padStart(2, "0"),
  ).join("");
const fromHex = (value) =>
  Uint8Array.from(value.match(/../g) || [], (n) => parseInt(n, 16));
class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
const json = (data, status = 200, extra = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      ...extra,
    },
  });
const now = () => Math.floor(Date.now() / 1000);
const digest = async (value) =>
  hex(await crypto.subtle.digest("SHA-256", encoder.encode(value)));
const tokenFrom = (request) =>
  (request.headers.get("cookie") || "")
    .split(";")
    .map((s) => s.trim())
    .find((s) => s.startsWith(COOKIE + "="))
    ?.slice(COOKIE.length + 1) || "";
const cookie = (request, token, age) =>
  `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${age}${new URL(request.url).protocol === "https:" ? "; Secure" : ""}`;
function sameOrigin(request) {
  if (request.headers.get("origin") !== new URL(request.url).origin)
    throw new HttpError(403, "Yêu cầu phải xuất phát từ chính website.");
}
async function body(request) {
  if (
    !request.headers
      .get("content-type")
      ?.toLowerCase()
      .startsWith("application/json")
  )
    throw new HttpError(415, "Yêu cầu cần JSON.");
  const reader = request.body?.getReader();
  if (!reader) throw new HttpError(400, "Thiếu nội dung đăng nhập.");
  let size = 0;
  const chunks = [];
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > 4096) {
      await reader.cancel();
      throw new HttpError(413, "Nội dung quá dài.");
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  try {
    const data = JSON.parse(new TextDecoder().decode(bytes));
    if (!data || typeof data !== "object" || Array.isArray(data)) throw Error();
    return data;
  } catch {
    throw new HttpError(400, "JSON không hợp lệ.");
  }
}
export async function passwordHash(password, salt, iterations = 100000) {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(password),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  return hex(
    await crypto.subtle.deriveBits(
      { name: "PBKDF2", hash: "SHA-256", salt: fromHex(salt), iterations },
      key,
      256,
    ),
  );
}
function equalHash(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
async function userFor(request, db) {
  const token = tokenFrom(request);
  if (!/^[a-f0-9]{64}$/.test(token))
    throw new HttpError(401, "Bạn cần đăng nhập.");
  const user = await db
    .prepare(
      "SELECT u.id, u.username, u.display_name FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ? AND u.enabled = 1",
    )
    .bind(await digest(token), now())
    .first();
  if (!user) throw new HttpError(401, "Phiên đăng nhập đã hết hạn.");
  return user;
}
const publicUser = (user) => ({
  username: user.username,
  displayName: user.display_name,
});
export async function onRequest(context) {
  const { request, env } = context;
  try {
    if (!env.DB)
      throw new HttpError(503, "Chưa cấu hình Cloudflare D1 cho website.");
    const path = new URL(request.url).pathname.replace(/\/+$/, "");
    if (request.method === "POST") sameOrigin(request);
    if (path === "/api/login" && request.method === "POST") {
      const input = await body(request);
      if (
        typeof input.username !== "string" ||
        !/^[A-Za-z0-9_-]{1,49}$/.test(input.username.trim()) ||
        typeof input.password !== "string" ||
        !input.password ||
        input.password.length > 256
      )
        throw new HttpError(400, "Tên đăng nhập hoặc mật khẩu không hợp lệ.");
      const timestamp = now(),
        ipKey = await digest(
          request.headers.get("cf-connecting-ip") || "local-dev",
        );
      const window = await env.DB.prepare(
        "INSERT INTO login_windows (key, started_at, attempts) VALUES (?, ?, 1) ON CONFLICT(key) DO UPDATE SET attempts = CASE WHEN started_at <= ? THEN 1 ELSE attempts + 1 END, started_at = CASE WHEN started_at <= ? THEN excluded.started_at ELSE started_at END RETURNING attempts",
      )
        .bind(ipKey, timestamp, timestamp - 900, timestamp - 900)
        .first();
      if (window.attempts > 30)
        return json(
          { error: "Quá nhiều lần đăng nhập. Thử lại sau 15 phút." },
          429,
          { "Retry-After": "900" },
        );
      const user = await env.DB.prepare(
        "SELECT * FROM users WHERE username = ? AND enabled = 1",
      )
        .bind(input.username.trim())
        .first();
      const hash = await passwordHash(
        input.password,
        user?.password_salt || "00000000000000000000000000000000",
        user?.password_iterations || 100000,
      );
      if (!user || !equalHash(hash, user.password_hash))
        throw new HttpError(401, "Sai tài khoản hoặc mật khẩu.");
      const token = hex(crypto.getRandomValues(new Uint8Array(32)));
      const statements = [
        env.DB.prepare("DELETE FROM sessions WHERE expires_at <= ?").bind(
          timestamp,
        ),
      ];
      const old = tokenFrom(request);
      if (/^[a-f0-9]{64}$/.test(old))
        statements.push(
          env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(
            await digest(old),
          ),
        );
      statements.push(
        env.DB.prepare(
          "INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)",
        ).bind(await digest(token), user.id, timestamp + SESSION_AGE),
      );
      statements.push(
        env.DB.prepare("DELETE FROM login_windows WHERE started_at < ?").bind(
          timestamp - 900,
        ),
      );
      await env.DB.batch(statements);
      return json({ user: publicUser(user) }, 200, {
        "Set-Cookie": cookie(request, token, SESSION_AGE),
      });
    }
    if (path === "/api/logout" && request.method === "POST") {
      const token = tokenFrom(request);
      if (/^[a-f0-9]{64}$/.test(token))
        await env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?")
          .bind(await digest(token))
          .run();
      return json({ ok: true }, 200, { "Set-Cookie": cookie(request, "", 0) });
    }
    if (request.method !== "GET")
      throw new HttpError(405, "Phương thức không được hỗ trợ.");
    if (path === "/api/session")
      return json({ user: publicUser(await userFor(request, env.DB)) });
    if (path === "/api/sensors") {
      const user = await userFor(request, env.DB);
      const result = await env.DB.prepare(
        "SELECT s.id, s.name, s.device_id AS deviceId, us.can_control AS canControl FROM sensors s JOIN user_sensors us ON us.sensor_id = s.id WHERE us.user_id = ? ORDER BY s.name",
      )
        .bind(user.id)
        .all();
      return json({
        sensors: result.results.map((s) => ({
          ...s,
          canControl: !!s.canControl,
        })),
      });
    }
    const match = path.match(/^\/api\/sensors\/([A-Za-z0-9_-]{1,64})$/);
    if (match) {
      const user = await userFor(request, env.DB);
      const sensor = await env.DB.prepare(
        "SELECT s.*, us.can_control FROM sensors s JOIN user_sensors us ON us.sensor_id = s.id WHERE us.user_id = ? AND s.id = ?",
      )
        .bind(user.id, match[1])
        .first();
      if (!sensor)
        throw new HttpError(404, "Không tìm thấy sensor trong tài khoản này.");
      const topic = sensor.topic_base;
      return json({
        id: sensor.id,
        name: sensor.name,
        deviceId: sensor.device_id,
        canControl: !!sensor.can_control,
        brokerUrl: "wss://test.mosquitto.org:8081/mqtt",
        topicBase: topic,
        topics: {
          control: topic + "/control",
          status: topic + "/status",
          telemetry: topic + "/telemetry",
          availability: topic + "/availability",
        },
        publicBroker: true,
      });
    }
    throw new HttpError(404, "Không tìm thấy API.");
  } catch (error) {
    if (error instanceof HttpError)
      return json({ error: error.message }, error.status);
    console.error("D1 API failed:", error?.message);
    return json(
      {
        error:
          "Không truy cập được dữ liệu website. Kiểm tra binding D1 và migrations.",
      },
      503,
    );
  }
}
