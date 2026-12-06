# SmartHome ETE9 — Nhóm 13

Cloudflare Workers + Static Assets + D1 quản lý tài khoản và quyền xem sensor.
Người dùng đăng nhập, chọn sensor, web tự SUBSCRIBE/PUBLISH tới Mosquitto bằng MQTT.js.
Không cần người dùng gõ lệnh terminal.

```text
Đăng nhập web → Worker API → D1 (users, sessions, sensors, user_sensors)
Chọn sensor → Web MQTT client ⇄ test.mosquitto.org ⇄ sensor / sensor.html
```

## Ba tài khoản ban đầu

| Tài khoản | Sensor được gán |
| --------- | --------------- |
| UID_01    | Sensor A        |
| UID_02    | Sensor B        |
| UID_03    | Sensor C        |

Mật khẩu ngẫu nhiên đã tạo nằm trong **`.local/accounts.txt`** trên máy này.
File này không được commit hoặc đưa vào bản deploy. Migration chỉ lưu salt/hash mật khẩu.
Ba tài khoản đã được khởi tạo trong D1 local; trên Cloudflare thật cần áp dụng migrations.

## Thêm tài khoản

Ví dụ tạo UID_04 và gán Sensor A có quyền điều khiển:

```powershell
node scripts/add-account.cjs UID_04 sensor_A
```

Script tạo mật khẩu ngẫu nhiên trong `.local/add-UID_04-*.txt` và file SQL
chỉ chứa hash mật khẩu. Chạy đúng lệnh `wrangler d1 execute DB --remote --file=...`
mà script in ra để thêm vào D1 online (dùng `--local` thay `--remote` nếu thử trên máy).
Không cần deploy lại website. Sensor phải tồn tại; tên tài khoản không được trùng.
Để chỉ cho xem, thêm `read`: `node scripts/add-account.cjs UID_05 sensor_B read`.
Không commit hoặc chia sẻ file mật khẩu trong `.local/`.

## Chạy local cho người phát triển

Cần Node.js 22.13 trở lên (máy hiện tại đang dùng Node 24).

```powershell
npm install
npm run db:local
npm run dev
```

Mở **http://localhost:8788**; mở **http://localhost:8788/sensor.html** trong tab khác.
Sau khi đăng nhập, tab sensor tự dùng phiên web và cho chọn sensor được gán để giả lập.
Số đo temperature/humidity là giả lập; trao đổi MQTT qua Mosquitto là thật.

Không dùng `python -m http.server` hoặc mở file trực tiếp cho bản này: cần API và D1.
Không phải nhập URL broker/topic trên form; topic sensor được lấy từ database.

## Triển khai Cloudflare Workers + D1

Đây là thao tác một lần của người quản lý web; người dùng cuối chỉ truy cập và bấm nút.

1. Đăng nhập Cloudflare: `npx wrangler login`.
2. Tạo D1: `npx wrangler d1 create ete9-smarthome-db`.
3. Điền `database_id` thực vào `wrangler.jsonc` (thay UUID toàn số 0).
4. Chạy `npm run db:remote` để tạo bảng và 3 tài khoản trên D1 thật.
5. Đặt `name` trong `wrangler.jsonc` trùng tên Worker đã tạo, rồi `npm run deploy`.
6. Mở domain Worker, đăng nhập từng tài khoản và thử tab sensor máy tính.

Nếu dùng Workers Builds kết nối Git, đặt deploy command là `npx wrangler deploy`.
Build command trên dashboard có thể để trống vì `build.command` trong `wrangler.jsonc`
tự chạy `npm run build`. Không dùng `--assets=.`: chỉ `dist/` chứa asset công khai.
Commit/push cấu hình mới trước khi Retry deployment; vẫn cần D1 đúng ID/binding `DB`
và áp dụng migrations trước khi đăng nhập. Không dùng ZIP tĩnh vì website cần API.
Các file `.bat` cũ trong `Huong_dan_update/` dành cho bản frontend cũ, không dùng cho kiến trúc hiện tại.

`npm run build` chỉ đưa các browser asset được cho phép vào `dist/`.
Wrangler bundle `server/worker.mjs` và API riêng. Không upload nguyên thư mục dự án làm assets.

## Cấu trúc

- `index.html`, `style.css`, `app.js`: giao diện người dùng và MQTT.
- `sensor.html`, `sensor.js`: client thiết bị máy tính với số đo giả lập.
- `client-api.js`: gọi API đăng nhập/session/sensor; tải MQTT.js khi cần.
- `mqtt-lab.js`: sơ đồ bản tin thật gửi/nhận, PUBACK và phản hồi thiết bị.
- `server/worker.mjs`, `server/api.mjs`: điểm vào Worker và backend API.
- `functions/api/[[route]].js`: adapter Pages cũ, không được dùng khi deploy Worker.
- `migrations/`: schema và 3 tài khoản đã hash cùng quyền sensor.
- `wrangler.jsonc`: binding database và cấu hình triển khai.
- `tests/`: kiểm thử API với SQLite và giao diện với hai MQTT client qua broker giả trong test.
- `server.c`, `user.c`: giữ tham khảo; không tham gia luồng mới.

`npm test` kiểm tra đăng nhập, quyền sensor, session, CSRF, giới hạn đăng nhập,
subscribe khi chọn sensor, ON/OFF/requestId và việc loại dữ liệu riêng khỏi bản deploy.

Xem [MQTT-THAT.md](MQTT-THAT.md) để hiểu topic, payload và giới hạn của broker công cộng.
