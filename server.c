#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "MQTTClient.h"

#define ADDRESS       "tcp://test.mosquitto.org:1883"
#define CLIENTID      "Ete9_Nhom13_SmartHome_Server_v2"
#define LOGIN_TOPIC   "Ete9-Nhom13/smarthome/login"
#define CONTROL_TOPIC "Ete9-Nhom13/smarthome/+/+/control"
#define QOS           1

typedef struct {
    char uid[50];
    char password[50];
    char devices[150];
} UserAccount;

UserAccount database[] = {
    {"UID_01", "123456", "Den_Khach,Dieu_Hoa,Quat_Tran"},
    {"UID_02", "654321", "Den_Ngu,May_Loc_Khong_Khi"}
};
int userCount = sizeof(database) / sizeof(database[0]);

int hasDevice(const char* deviceList, const char* target) {
    char temp[150];
    strncpy(temp, deviceList, sizeof(temp) - 1);
    temp[sizeof(temp) - 1] = '\0';

    char* item = strtok(temp, ",");
    while (item != NULL) {
        if (strcmp(item, target) == 0) return 1;
        item = strtok(NULL, ",");
    }
    return 0;
}

void sendMessage(MQTTClient client, const char* topic, const char* text) {
    MQTTClient_message pubmsg = MQTTClient_message_initializer;
    MQTTClient_deliveryToken token;

    pubmsg.payload = (void*)text;
    pubmsg.payloadlen = (int)strlen(text);
    pubmsg.qos = QOS;
    pubmsg.retained = 0;

    MQTTClient_publishMessage(client, topic, &pubmsg, &token);
    MQTTClient_waitForCompletion(client, token, 5000);
}

int main() {
    MQTTClient client;
    MQTTClient_connectOptions conn_opts = MQTTClient_connectOptions_initializer;
    conn_opts.keepAliveInterval = 20;
    conn_opts.cleansession = 1;

    MQTTClient_create(&client, ADDRESS, CLIENTID, MQTTCLIENT_PERSISTENCE_NONE, NULL);

    if (MQTTClient_connect(client, &conn_opts) != MQTTCLIENT_SUCCESS) {
        printf("[SERVER v2] Ket noi Broker that bai!\n");
        return -1;
    }
    printf("[SERVER v2 - DA BAT CHECK PASS] Ket noi thanh cong!\n");

    MQTTClient_subscribe(client, LOGIN_TOPIC, QOS);
    MQTTClient_subscribe(client, CONTROL_TOPIC, QOS);

    while (1) {
        char* topicName = NULL;
        int topicLen = 0;
        MQTTClient_message* message = NULL;

        MQTTClient_receive(client, &topicName, &topicLen, &message, 1000);

        if (message != NULL) {
            char payload[256];
            int len = message->payloadlen < 255 ? message->payloadlen : 255;
            memcpy(payload, message->payload, len);
            payload[len] = '\0';

            printf("[NHAN] Topic: %s | Noi dung: %s\n", topicName, payload);

            if (strcmp(topicName, LOGIN_TOPIC) == 0) {
                char uid[50], pass[50];
                if (sscanf(payload, "%49[^:]:%49s", uid, pass) == 2) {
                    char respTopic[128];
                    snprintf(respTopic, sizeof(respTopic), "Ete9-Nhom13/smarthome/%s/devices", uid);

                    int found = 0;
                    for (int i = 0; i < userCount; i++) {
                        if (strcmp(database[i].uid, uid) == 0 && strcmp(database[i].password, pass) == 0) {
                            sendMessage(client, respTopic, database[i].devices);
                            printf("[LOGIN OK] %s -> %s\n\n", uid, database[i].devices);
                            found = 1;
                            break;
                        }
                    }
                    if (!found) {
                        sendMessage(client, respTopic, "ERROR: Sai UID hoac mat khau");
                        printf("[LOGIN FAIL] %s\n\n", uid);
                    }
                }
            } else {
                char uid[50], device[50], pass[50], cmd[50];
                if (sscanf(topicName, "Ete9-Nhom13/smarthome/%49[^/]/%49[^/]/control", uid, device) == 2) {
                    char statusTopic[150];
                    snprintf(statusTopic, sizeof(statusTopic), "Ete9-Nhom13/smarthome/%s/%s/status", uid, device);

                    if (sscanf(payload, "%49[^:]:%49s", pass, cmd) != 2) {
                        sendMessage(client, statusTopic, "ERROR: Thieu xac thuc (can dang MAT_KHAU:LENH)");
                        printf("[CHAN] Sai dinh dang lenh tu %s\n\n", uid);
                    } else {
                        int authorized = 0;
                        for (int i = 0; i < userCount; i++) {
                            if (strcmp(database[i].uid, uid) == 0 &&
                                strcmp(database[i].password, pass) == 0 &&
                                hasDevice(database[i].devices, device)) {
                                authorized = 1;
                                break;
                            }
                        }

                        if (authorized) {
                            char statusMsg[150];
                            snprintf(statusMsg, sizeof(statusMsg), "Thiet bi %s da chuyen sang: %s", device, cmd);
                            sendMessage(client, statusTopic, statusMsg);
                            printf("[DIEU KHIEN OK] %s -> %s = %s\n\n", uid, device, cmd);
                        } else {
                            sendMessage(client, statusTopic, "ERROR: Sai mat khau hoac thiet bi khong thuoc UID nay");
                            printf("[CHAN] Tu choi lenh %s cho %s/%s\n\n", cmd, uid, device);
                        }
                    }
                }
            }

            MQTTClient_freeMessage(&message);
            MQTTClient_free(topicName);
        }
    }

    MQTTClient_disconnect(client, 10000);
    MQTTClient_destroy(&client);
    return 0;
}

/*
gcc server.c -o server.exe -lpaho-mqtt3c
.\server.exe
*/