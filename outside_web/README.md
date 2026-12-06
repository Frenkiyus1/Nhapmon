# SmartHome ETE9 — Nhóm 13

Các lệnh dưới đây chạy từ thư mục gốc dự án, bên ngoài `outside_web/`.

Website theo dõi và điều khiển sensor qua MQTT. Cloudflare Worker xử lý đăng nhập,
D1 lưu tài khoản và quyền truy cập, Mosquitto chuyển bản tin giữa web và thiết bị.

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

Mật khẩu ngẫu nhiên đã tạo nằm trong **`outside_web/.local/accounts.txt`** trên máy này.
File này không được commit hoặc đưa vào bản deploy. Migration chỉ lưu salt/hash mật khẩu.
Các tài khoản được tạo khi áp dụng migrations vào D1.

## Thêm tài khoản

Ví dụ tạo UID_04 và gán Sensor A có quyền điều khiển:

```powershell
node outside_web/scripts/add-account.cjs UID_04 sensor_A
```

Script tạo mật khẩu ngẫu nhiên trong `outside_web/.local/add-UID_04-*.txt` và file SQL
chỉ chứa hash mật khẩu. Chạy đúng lệnh `wrangler d1 execute DB --remote --file=...`
mà script in ra để thêm vào D1 online (dùng `--local` thay `--remote` nếu thử trên máy).
Không cần deploy lại website. Sensor phải tồn tại; tên tài khoản không được trùng.
Để chỉ cho xem, thêm `read`: `node outside_web/scripts/add-account.cjs UID_05 sensor_B read`.
Không commit hoặc chia sẻ file mật khẩu trong `outside_web/.local/`.

## Chạy local cho người phát triển

Cần Node.js 22.13 trở lên.

```powershell
npm ci
npm run db:local
npm run dev
```

Mở **http://localhost:8788**; mở **http://localhost:8788/sensor.html** trong tab khác.
Sau khi đăng nhập, tab sensor tự dùng phiên web và cho chọn sensor được gán để giả lập.
Số đo temperature/humidity là giả lập; trao đổi MQTT qua Mosquitto là thật.

Không dùng `python -m http.server` hoặc mở file trực tiếp cho bản này: cần API và D1.
Không phải nhập URL broker/topic trên form; topic sensor được lấy từ database.

## Triển khai Cloudflare Workers + D1

1. Đăng nhập Cloudflare: `npx wrangler login`.
2. Chọn database D1 hiện có, hoặc tạo bằng `npx wrangler d1 create <tên-database>`.
3. Điền đúng `database_name`, `database_id` trong `wrangler.jsonc`; giữ binding `DB`.
4. Chạy `npm run db:remote` để tạo bảng và 3 tài khoản trên D1 thật.
5. Đặt `name` trong `wrangler.jsonc` trùng tên Worker đã tạo, rồi `npm run deploy`.
6. Mở domain Worker, đăng nhập từng tài khoản và thử tab sensor máy tính.

Nếu dùng Workers Builds kết nối Git, đặt deploy command là `npx wrangler deploy`.
Build command trên dashboard có thể để trống vì `build.command` trong `wrangler.jsonc`
tự chạy `npm run build`. Không dùng `--assets=.`: chỉ `dist/` chứa asset công khai.
Commit/push cấu hình mới trước khi Retry deployment; vẫn cần D1 đúng ID/binding `DB`
và áp dụng migrations trước khi đăng nhập. Không dùng ZIP tĩnh vì website cần API.

`npm run build` chỉ đưa các browser asset được cho phép vào `dist/`.
Wrangler bundle `server/worker.mjs` và API riêng. Không upload nguyên thư mục dự án làm assets.

## Cấu trúc

- `index.html`, `style.css`, `app.js`: giao diện người dùng và MQTT.
- `sensor.html`, `sensor.js`: client thiết bị máy tính với số đo giả lập.
- `client-api.js`: gọi API đăng nhập/session/sensor; tải MQTT.js khi cần.
- `mqtt-view.js`: cập nhật sơ đồ truyền bản tin.
- `server/worker.mjs`, `server/api.mjs`: điểm vào Worker và backend API.
- `outside_web/migrations/`: schema và 3 tài khoản đã hash cùng quyền sensor.
- `wrangler.jsonc`: binding database và cấu hình triển khai.
- `outside_web/tests/`: kiểm thử API với SQLite và giao diện với hai MQTT client qua broker giả trong test.
- `outside_web/scripts/build.cjs`: tạo thư mục `dist` từ danh sách asset được phép.
- `outside_web/scripts/add-account.cjs`: tạo tài khoản và file SQL để gán sensor.

`npm test` kiểm tra đăng nhập, quyền sensor, session, CSRF, giới hạn đăng nhập,
subscribe khi chọn sensor, ON/OFF/requestId và việc loại dữ liệu riêng khỏi bản deploy.

`npm run format` định dạng code; `npm run format:check` kiểm tra định dạng.
Trên PowerShell bị chặn chạy script, dùng `npm.cmd` và `npx.cmd` thay cho `npm` và `npx`.

Xem [MQTT-THAT.md](MQTT-THAT.md) để hiểu topic, payload và giới hạn của broker công cộng.
