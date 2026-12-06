# Tài khoản web trong D1, bản tin MQTT qua Mosquitto

## Luồng sử dụng

1. Người dùng nhập username/password **của web**.
2. Pages Function kiểm tra mật khẩu với hash trong D1. Thành công thì tạo phiên cookie HttpOnly.
3. Web lấy danh sách sensor được gán trong `user_sensors`, chưa kết nối MQTT lúc đăng nhập.
4. Bấm **Theo dõi sensor** hoặc chọn sensor ở danh sách: API kiểm tra quyền, trả topic đúng sensor.
5. MQTT.js kết nối `wss://test.mosquitto.org:8081/mqtt` không mang username/password web,
   rồi SUBSCRIBE ba topic `telemetry`, `status`, `availability` của sensor đã chọn.
6. Người dùng bấm ON/OFF: web tự PUBLISH lệnh. Sensor nhận qua broker, trả status để web cập nhật.
7. Bấm ngừng theo dõi: web gửi UNSUBSCRIBE. Đăng xuất sẽ hủy phiên trong D1 và đóng client MQTT.

SUBSCRIBE là một loại gói tin của giao thức MQTT, không phải payload publish lên một topic tên `sub`.
Trải nghiệm giống `mosquitto_sub` / `mosquitto_pub` nhưng thao tác bằng nút và form.

## Tài khoản và phân quyền

Migration có ba user UID_01, UID_02, UID_03, mỗi người lần lượt được gán Sensor A/B/C.
Mật khẩu ngẫu nhiên chỉ bàn giao trong `outside_web/.local/accounts.txt` và không đưa vào browser assets.
D1 lưu PBKDF2-SHA256 với salt riêng và 100.000 vòng; phiên 8 giờ dùng token ngẫu nhiên,
database chỉ giữ hash token. Cookie HttpOnly, SameSite=Strict và Secure trên HTTPS.
API dùng prepared statements, kiểm tra Origin cho POST và giới hạn 30 lượt login/IP/15 phút.
Các tab cùng domain dùng chung phiên đăng nhập. Kiểm tra phiên định kỳ/đổi tab sẽ dừng
client nếu đăng xuất/hết hạn/đổi tài khoản; đây không phải cơ chế chặn MQTT phía broker.

Database gồm `users`, `sessions`, `sensors`, `user_sensors`, `login_windows`.
Có thể gán thêm một sensor cho user bằng hàng trong `user_sensors`. `can_control=0` là chỉ xem.
Endpoint lấy topic luôn kiểm tra user được gán sensor; web không cho nhập tùy ý topic khác.

## Topic và giao thức thiết bị

Topic gốc từng sensor nằm trong `sensors.topic_base`, được tạo với namespace ngẫu nhiên
của dự án để tránh trùng nhóm khác. Lấy giá trị thật từ D1 hoặc nhật ký sau khi bấm theo dõi.
Không coi namespace đó là bí mật. Ví dụ `ROOT` là topic_base của Sensor A:

| Topic               | Bên gửi → bên nhận              | Payload ví dụ                                |
| ------------------- | ------------------------------- | -------------------------------------------- |
| `ROOT/telemetry`    | Sensor → web                    | `{"temperature":27.5,"humidity":65}`         |
| `ROOT/control`      | Web → sensor                    | `{"command":"ON","requestId":"ID-cua-lenh"}` |
| `ROOT/status`       | Sensor → web                    | `{"state":"ON","requestId":"ID-cua-lenh"}`   |
| `ROOT/availability` | Sensor / broker Last Will → web | `online` hoặc `offline`                      |

Web hiển thị nhiệt độ và độ ẩm được gửi tới telemetry, không tự tạo số đo.
Nhật ký chỉ ghi các thao tác điều khiển và lỗi; không hiển thị topic/payload.
Sơ đồ chỉ xác nhận những gì web đã gửi/nhận; không giả vờ quan sát chặng bên trong broker.

QoS 1 có thể giao bản tin lặp. PUBACK chỉ xác nhận chặng MQTT từ web tới broker.
Firmware phải thực thi lệnh rồi gửi status với cả requestId và state khớp.
Web chỉ xác nhận phản hồi được nhận trực tiếp với cờ retain false, không dùng
bản tin cũ nhận khi subscribe. Sensor máy tính lưu status bằng retain true để
người theo dõi sau vẫn thấy trạng thái cuối; broker giao bản tin mới cho subscriber
đang theo dõi với cờ retain false.
Chỉ khi đó web kết thúc trạng thái chờ xác nhận. Sau 10 giây chưa khớp, web báo chưa xác nhận;
lệnh vẫn có thể đã thực hiện nên không tự gửi lại. Control luôn dùng retain false.

Sensor chỉ đo nhiệt độ/độ ẩm không bắt buộc hỗ trợ ON/OFF; khi dùng phần cứng thật,
hãy giữ giao thức trên hoặc sửa adapter cho khớp firmware.

## Dùng máy tính làm sensor

Mở `/sensor.html` cùng domain. Nếu đã đăng nhập ở tab web chính, trang dùng lại phiên.
Chọn sensor trong danh sách của tài khoản rồi bấm kết nối. Trang là MQTT client riêng:

- Gửi temperature/humidity một lần khi kết nối, khi bật lại hoặc bấm Gửi số đo.
- Không có vòng gửi định kỳ. Bấm Gửi số đo liên tiếp được giới hạn một lần mỗi giây.
- Subscribe control; ON cho phép gửi số đo, OFF dừng số đo nhưng MQTT vẫn nhận lệnh.
- Trả status với requestId; nhớ 100 requestId gần nhất trong phiên để không thực thi lặp.
- Lưu số đo và trạng thái cuối bằng retained; availability chỉ gửi khi kết nối/ngắt.
- Last Will retained offline giúp broker báo khi mất kết nối.
- Ngắt bằng nút sẽ gửi offline chờ PUBACK trước khi MQTT DISCONNECT.

Mỗi sensor chỉ nên có một tab thiết bị hoạt động. Giữ tab mở để nhận lệnh.
Đổi sang ESP32 chỉ cần thiết bị dùng cùng topic và payload lấy từ database;
không cần thay giao diện người dùng.

Retained là dữ liệu lưu trên broker, có thể cũ. Web đánh dấu retained và thời điểm **web nhận**;
không xem đó là thời điểm sensor đo, cũng không tự suy luận online chỉ vì có dữ liệu cũ.

## Giới hạn cần hiểu đúng

D1 kiểm soát đăng nhập, danh sách sensor và API của web. Listener công cộng 8081 của
`test.mosquitto.org` không xác thực và không dùng quyền D1. Người biết topic vẫn có thể
subscribe/publish từ client khác; trạng thái có thể bị giả mạo ngoài web.
Không gửi mật khẩu, thông tin riêng hoặc lệnh cho thiết bị quan trọng qua broker này.
Nếu cần bảo vệ MQTT thực sự, chuyển sang Mosquitto riêng có xác thực và ACL, hoặc broker
hỗ trợ quyền truy cập theo token. Việc đó độc lập với thiết kế giao diện/D1 hiện tại.

Mosquitto công cộng có thể khởi động lại hoặc gián đoạn; web báo lỗi và cho bấm theo dõi lại.
Chưa tự reconnect hoặc lưu bản tin offline. D1 không phải broker MQTT và không lưu số đo lịch sử ở bản hiện tại.

## Tài liệu chính thức

- [Cloudflare Pages Functions và D1 binding](https://developers.cloudflare.com/pages/functions/bindings/)
- [D1 prepared statements](https://developers.cloudflare.com/d1/worker-api/prepared-statements/)
- [D1 migrations](https://developers.cloudflare.com/d1/reference/migrations/)
- [Mosquitto public listeners và giới hạn](https://test.mosquitto.org/)
- [MQTT.js](https://github.com/mqttjs/MQTT.js)
