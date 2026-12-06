# SmartHome ETE9

Code chạy web nằm ở thư mục gốc và `server/`.

Các phần hỗ trợ được gom trong [`outside_web/`](outside_web/):

- `tests/`: kiểm thử tự động.
- `scripts/`: build web và tạo tài khoản.
- `migrations/`: khởi tạo database D1.
- `.local/`: file tài khoản riêng và dữ liệu hỗ trợ local, không đưa lên Git hoặc website.
- `README.md`, `MQTT-THAT.md`: hướng dẫn chạy, deploy và giao thức MQTT.

Chạy các lệnh từ thư mục gốc dự án:

```powershell
npm run dev
npm test
npm run build
npm run deploy
```

Xem [hướng dẫn đầy đủ](outside_web/README.md).
