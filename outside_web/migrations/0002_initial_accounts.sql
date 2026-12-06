-- Initial website accounts. Only salted password hashes are stored here.
INSERT INTO users (id, username, display_name, password_hash, password_salt) VALUES (1, 'UID_01', 'User 1', '5b7041ee5a4f6902e12369d9efa9c4f3926da9cc0f73cbf5d63bdb1532022ecc', '0fd20237a0c73f0f94e798a3e3de8ad9');
INSERT INTO sensors (id, name, device_id, topic_base) VALUES ('sensor_A', 'Sensor A', 'sensor_A', 'Ete9-Nhom13/smarthome/p-2e90cfb29297/UID_01/sensor_A');
INSERT INTO user_sensors (user_id, sensor_id, can_control) VALUES (1, 'sensor_A', 1);
INSERT INTO users (id, username, display_name, password_hash, password_salt) VALUES (2, 'UID_02', 'User 2', '04b9c0e053e7988462e2e79498c256bb2500a9ba3892f5e47fa8928a355f979a', '0a3b0010fb2f69d28ca1994501d1030e');
INSERT INTO sensors (id, name, device_id, topic_base) VALUES ('sensor_B', 'Sensor B', 'sensor_B', 'Ete9-Nhom13/smarthome/p-2e90cfb29297/UID_02/sensor_B');
INSERT INTO user_sensors (user_id, sensor_id, can_control) VALUES (2, 'sensor_B', 1);
INSERT INTO users (id, username, display_name, password_hash, password_salt) VALUES (3, 'UID_03', 'User 3', 'b9a9dcf7011e14bb122a1fc010e105fd9dd633be658afdb9578799439cceae37', '0f5fb8a0a047a9dee560029503e15647');
INSERT INTO sensors (id, name, device_id, topic_base) VALUES ('sensor_C', 'Sensor C', 'sensor_C', 'Ete9-Nhom13/smarthome/p-2e90cfb29297/UID_03/sensor_C');
INSERT INTO user_sensors (user_id, sensor_id, can_control) VALUES (3, 'sensor_C', 1);
