#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include <windows.h>
#include "MQTTClient.h"

#define ADDRESS     "tcp://test.mosquitto.org:1883"
#define LOGIN_TOPIC "Ete9-Nhom13/smarthome/login"
#define QOS         1

int main() {
    // Tạo Client ID ngẫu nhiên để 2 máy User không bị trùng ID
    srand((unsigned int)(time(NULL) ^ GetCurrentProcessId()));
    char clientId[64];
    snprintf(clientId, sizeof(clientId), "Ete9_Nhom13_User_%d", rand() % 100000);

    MQTTClient client;
    MQTTClient_connectOptions conn_opts = MQTTClient_connectOptions_initializer;
    conn_opts.keepAliveInterval = 60;
    conn_opts.cleansession = 1;

    MQTTClient_create(&client, ADDRESS, clientId, MQTTCLIENT_PERSISTENCE_NONE, NULL);
    if (MQTTClient_connect(client, &conn_opts) != MQTTCLIENT_SUCCESS) {
        printf("Ket noi Broker that bai!\n");
        return -1;
    }

    // 1. Nhập UID và mật khẩu
    char uid[50], password[50];
    printf("Nhap UID (vd: UID_01 hoac UID_02): ");
    scanf("%49s", uid);
    printf("Nhap mat khau: ");
    scanf("%49s", password);

    // 2. Đăng ký nhận kết quả trên kênh riêng của UID này TRƯỚC khi gửi login
    char devicesTopic[128];
    snprintf(devicesTopic, sizeof(devicesTopic), "Ete9-Nhom13/smarthome/%s/devices", uid);
    MQTTClient_subscribe(client, devicesTopic, QOS);

    // 3. Gửi "UID:PASS" lên Server
    char loginPayload[120];
    snprintf(loginPayload, sizeof(loginPayload), "%s:%s", uid, password);

    MQTTClient_message pubmsg = MQTTClient_message_initializer;
    MQTTClient_deliveryToken token;
    pubmsg.payload = loginPayload;
    pubmsg.payloadlen = (int)strlen(loginPayload);
    pubmsg.qos = QOS;
    pubmsg.retained = 0;

    MQTTClient_publishMessage(client, LOGIN_TOPIC, &pubmsg, &token);
    MQTTClient_waitForCompletion(client, token, 5000);

    // 4. Chờ Server trả danh sách thiết bị (tối đa 5 giây)
    printf("Dang cho Server xac thuc...\n");
    int received = 0;

    for (int i = 0; i < 5; i++) {
        char* topicName = NULL;
        int topicLen = 0;
        MQTTClient_message* message = NULL;

        MQTTClient_receive(client, &topicName, &topicLen, &message, 1000);
        if (message != NULL) {
            if (strcmp(topicName, devicesTopic) == 0) {
                char response[256];
                int len = message->payloadlen < 255 ? message->payloadlen : 255;
                memcpy(response, message->payload, len);
                response[len] = '\0';

                if (strncmp(response, "ERROR", 5) == 0) {
                    printf("\n[THAT BAI] %s\n", response);
                } else {
                    printf("\n=== DANH SACH THIET BI CUA %s ===\n", uid);
                    char* device = strtok(response, ",");
                    int idx = 1;
                    while (device != NULL) {
                        printf("  %d. %s\n", idx++, device);
                        device = strtok(NULL, ",");
                    }
                }
                received = 1;
            }
            MQTTClient_freeMessage(&message);
            MQTTClient_free(topicName);
            if (received) break;
        }
    }

    if (!received) {
        printf("\n[LOI] Khong thay Server phan hoi (kiem tra lai server_v2.exe).\n");
    }

    MQTTClient_disconnect(client, 10000);
    MQTTClient_destroy(&client);
    return 0;
}
