# Web và sensor thật qua Mosquitto

Web chính chỉ dùng MQTT thật; đã bỏ broker mô phỏng và hai tài khoản hardcode.
Có thêm `sensor.html`: một MQTT client độc lập chạy trên máy tính, gửi số đo giả lập qua broker thật.
`server.c` / `user.c` cũ được giữ làm tham khảo, không tham gia luồng mới.

## Kiến trúc

```text
Web (MQTT.js / WebSocket) ⇄ Mosquitto ⇄ Firmware sensor (MQTT TCP hoặc TLS)
```

Mosquitto phải đang chạy trên máy tính/server và có listener WebSocket cho web.
Có thể cài broker chạy dạng service để không phải mở terminal mỗi lần sử dụng.
Trang HTTPS cần endpoint WSS có chứng chỉ được trình duyệt tin cậy.
Không nhập URL `tcp://...:1883` vào web: đó là giao thức cho client TCP như firmware.

Web nhập URL broker, username/password MQTT và topic gốc. Mosquitto cần bật xác thực
và ACL; trình duyệt không tự tạo user. Không có tài khoản mặc định `UID_01/123456`.
Username theo quy ước của web chỉ dùng chữ, số, `_`, `-`.
Không lưu mật khẩu vào localStorage hay đưa vào payload MQTT; MQTT.js vẫn giữ
credentials trong bộ nhớ trong thời gian kết nối. Dùng TLS cho kết nối mang tài khoản.

Địa chỉ broker và firmware thực tế chưa được cung cấp. Quy ước bên dưới là **đề xuất
để hai phía cùng triển khai**, chưa khẳng định khớp firmware sẵn có.

## Dùng máy tính làm sensor trước khi có phần cứng

1. Mở `index.html` trong tab người dùng, đăng nhập bằng tài khoản MQTT của user.
2. Mở `sensor.html` trong tab khác hoặc máy tính khác. Có thể bấm liên kết ngay dưới form đăng nhập web chính.
3. Nhập cùng broker và topic gốc. Nhập tài khoản MQTT **của thiết bị** cùng mật khẩu.
   Ô “User sở hữu” phải trùng user ở tab chính. Chọn ID thiết bị khớp ACL; chẳng hạn
   `pc_sensor_01`. Không cần chạy server C hoặc chương trình sensor trong terminal.
4. Sensor gửi temperature/humidity giả lập mỗi 3 giây và heartbeat status/availability.
   Thay đổi hai ô số đo để thử. Broker Mosquitto vẫn phải chạy thật.
5. Bấm OFF trên web chính: sensor nhận lệnh qua Mosquitto, dừng gửi số đo, trả status
   cùng requestId. Bấm ON để tiếp tục. Kết nối MQTT vẫn giữ khi OFF để nhận lệnh mới.
6. Ngắt bằng nút: sensor gửi offline chờ PUBACK rồi DISCONNECT. Mất mạng/đóng tab đột ngột
   sẽ đóng kết nối mà không gửi MQTT DISCONNECT, để Mosquitto xử lý Last Will offline.

Số đo và hành động trong tab sensor là **giả lập**; hai client thực sự trao đổi MQTT
qua broker. Giữ tab mở; bộ đếm của trình duyệt có thể chậm khi tab chạy nền.
Mỗi ID thiết bị chỉ nên có một tab sensor hoạt động để tránh hai client cùng phản hồi.
Sensor nhớ 100 requestId gần nhất trong phiên để không thực hiện lặp. Khi đã có sensor
thật, thay tab này bằng firmware giữ nguyên giao thức; không cần đổi web chính.

ACL bên dưới dùng ID `esp32_01` làm ví dụ. Để chạy với `pc_sensor_01`, thay cả bốn
topic trong nhóm quyền của `sensor01` bằng đúng ID `pc_sensor_01` (hoặc nhập ID
`esp32_01` vào tab sensor để dùng nguyên ví dụ).

## Quy ước topic và dữ liệu

Ví dụ topic gốc `Ete9-Nhom13/smarthome`, user `UID_01`, thiết bị `esp32_01`.
User trong đường dẫn là chủ thiết bị, không nhất thiết trùng username MQTT của sensor.
Sensor nên có credentials riêng, với ACL cho đúng các topic của thiết bị đó.

| Topic                                                | Bên gửi → bên nhận         | Payload                                                       |
| ---------------------------------------------------- | -------------------------- | ------------------------------------------------------------- |
| `Ete9-Nhom13/smarthome/UID_01/esp32_01/telemetry`    | Sensor → Web               | `{"temperature":27.5,"humidity":65}`                          |
| `Ete9-Nhom13/smarthome/UID_01/esp32_01/control`      | Web → firmware điều khiển  | `{"command":"ON","requestId":"UUID-cua-lenh"}`                |
| `Ete9-Nhom13/smarthome/UID_01/esp32_01/status`       | Firmware → Web             | `{"state":"ON","requestId":"UUID-cua-lenh"}`                  |
| `Ete9-Nhom13/smarthome/UID_01/esp32_01/availability` | Firmware / Last Will → Web | `online` hoặc `offline` (cũng nhận JSON `{"state":"online"}`) |

Web subscribe `+/status`, `+/telemetry`, `+/availability` trong namespace của user,
QoS 1, clean session. Thiết bị chỉ xuất hiện sau bản tin hợp lệ hoặc khi người dùng
thêm ID để theo dõi. Không có số liệu hoặc trạng thái ON/OFF tự sinh.

Sensor chỉ đo nhiệt độ/độ ẩm không bắt buộc phải nhận ON/OFF. Chỉ gửi lệnh này khi
firmware có triển khai chức năng điều khiển hoặc bật/tắt việc đo.

### Quy trình một lệnh

1. Web publish control bằng QoS 1, **retain false**, requestId mới.
2. PUBACK xác nhận broker nhận bản tin, không xác nhận thiết bị đã thực hiện.
3. Firmware nhận và kiểm tra command/requestId, thực thi rồi publish status cùng
   requestId. Phản hồi dùng **retain false** để web phân biệt với giá trị lưu cũ.
4. Web chỉ hoàn tất lệnh đang chờ khi status không retained có cả requestId và state khớp.
5. Sau 10 giây chưa khớp, web báo chưa xác nhận. Lệnh vẫn có thể đã thực hiện;
   không tự động gửi lại. Firmware cần chống xử lý lặp requestId vì QoS 1 có thể lặp bản tin.

Telemetry có thể retained để người mở web thấy giá trị gần nhất. Web đánh dấu retained
và thời gian **web nhận**, không coi đó là thời gian sensor đo. Có dữ liệu cũ không
chứng minh thiết bị đang online. Sensor có thể publish online khi kết nối và cấu hình
Last Will retained offline trên availability. Firmware nên gửi heartbeat định kỳ;
web hiện chỉ hiển thị availability cuối nhận, không tự suy luận online từ thời gian.

## Ví dụ ACL giới hạn quyền

Đây là ví dụ cho `acl_file` trên Mosquitto riêng, không tự cấp quyền trên broker.
Cần tạo hai tài khoản riêng trong password_file: `UID_01` cho web và `sensor01` cho firmware.
Broker phải tắt anonymous và cấu hình listener TLS/WSS phù hợp; đường dẫn file và
chứng chỉ phụ thuộc nơi bạn cài Mosquitto.

```conf
user UID_01
topic read Ete9-Nhom13/smarthome/UID_01/+/telemetry
topic read Ete9-Nhom13/smarthome/UID_01/+/status
topic read Ete9-Nhom13/smarthome/UID_01/+/availability
topic write Ete9-Nhom13/smarthome/UID_01/+/control

user sensor01
topic read Ete9-Nhom13/smarthome/UID_01/esp32_01/control
topic write Ete9-Nhom13/smarthome/UID_01/esp32_01/telemetry
topic write Ete9-Nhom13/smarthome/UID_01/esp32_01/status
topic write Ete9-Nhom13/smarthome/UID_01/esp32_01/availability
```

`test.mosquitto.org:8081` là listener WSS không xác thực: không dùng nó để chứng minh
user thật được xác thực. Broker công cộng không phải nơi tạo tài khoản riêng cho nhóm.

## Kiểm tra với phần cứng

- Mở web bằng localhost/hosting hoặc mở trực tiếp index.html; cần Internet tải MQTT.js.
- Nhập endpoint WebSocket và tài khoản của broker thật. Dashboard chỉ mở khi kết nối
  và subscribe thành công; không cần chạy server C.
- Cho firmware gửi telemetry vào đúng topic, kiểm tra số đo và nhật ký RX trên web.
- Nếu có actuator, gửi ON/OFF, đối chiếu log firmware, requestId, status và phần cứng.
- Tắt nguồn thiết bị để kiểm tra Last Will; ngắt broker để kiểm tra mất kết nối.
- Kiểm tra user khác không có quyền đọc/ghi namespace này bằng ACL trên broker.

## Tài liệu chính thức

- [Mosquitto: listeners, WebSocket, password_file và ACL](https://mosquitto.org/man/mosquitto-conf-5.html)
- [Các listener và giới hạn của test.mosquitto.org](https://test.mosquitto.org/)
- [MQTT.js: MQTT client cho trình duyệt](https://github.com/mqttjs/MQTT.js)
