-- Initial website accounts. Only salted password hashes are stored here.
INSERT INTO users (id, username, display_name, password_hash, password_salt) VALUES (1, 'UID_01', 'User 1', 'f1684b5bf723900a9c0724d82d36c79acdda25156905a16ad1e6da538a4ff1ac', '17de4d02f6393d46177149938ec07dd1');
INSERT INTO sensors (id, name, device_id, topic_base) VALUES ('sensor_A', 'Sensor A', 'sensor_A', 'Ete9-Nhom13/smarthome/p-2e90cfb29297/UID_01/sensor_A');
INSERT INTO user_sensors (user_id, sensor_id, can_control) VALUES (1, 'sensor_A', 1);
INSERT INTO users (id, username, display_name, password_hash, password_salt) VALUES (2, 'UID_02', 'User 2', '5ae0c805a44cd4117d4f02628f4f09e672ac04a935461118d58488b42fb43855', 'f7fbecde93b4e4e9a8aae91b6045bc82');
INSERT INTO sensors (id, name, device_id, topic_base) VALUES ('sensor_B', 'Sensor B', 'sensor_B', 'Ete9-Nhom13/smarthome/p-2e90cfb29297/UID_02/sensor_B');
INSERT INTO user_sensors (user_id, sensor_id, can_control) VALUES (2, 'sensor_B', 1);
INSERT INTO users (id, username, display_name, password_hash, password_salt) VALUES (3, 'UID_03', 'User 3', '02352477f5771f70820c7b47db010d957b120560c615d4b12066f163c7c5b804', '300b31edf0070a315363c1951c904860');
INSERT INTO sensors (id, name, device_id, topic_base) VALUES ('sensor_C', 'Sensor C', 'sensor_C', 'Ete9-Nhom13/smarthome/p-2e90cfb29297/UID_03/sensor_C');
INSERT INTO user_sensors (user_id, sensor_id, can_control) VALUES (3, 'sensor_C', 1);
