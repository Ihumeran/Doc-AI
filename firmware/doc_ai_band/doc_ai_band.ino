// Doc AI wearable band — ESP32-Mini firmware (Arduino IDE)
// Libraries: WebSockets (Markus Sattler), ArduinoJson, SparkFun MAX3010x, Adafruit MPU6050, OneWire, DallasTemperature
#include <WiFi.h>
#include <WebSocketsClient.h>
#include <ArduinoJson.h>
#include <Wire.h>
#include "MAX30105.h"
#include "heartRate.h"
#include <Adafruit_MPU6050.h>
#include <OneWire.h>
#include <DallasTemperature.h>

#define WIFI_SSID   "YOUR_WIFI"
#define WIFI_PASS   "YOUR_PASSWORD"
#define WS_HOST     "your-relay-host.example.com"
#define WS_PORT     443
#define WS_PATH     "/ws/device"
#define WS_SECRET   "WEBSOCKET_SECRET"
#define BUZZER_PIN  25
#define TEMP_PIN    4

MAX30105 ppg;
Adafruit_MPU6050 imu;
OneWire oneWire(TEMP_PIN);
DallasTemperature tempSensor(&oneWire);
WebSocketsClient ws;

float bpm = 0, spo2 = 98, tempC = 36.8;
int sysBP = 120, diaBP = 80;
bool fallDetected = false;
String sleepState = "awake";
unsigned long lastBeat = 0, lastSend = 0, stillSince = 0;

void alarm(int ms) {
  unsigned long end = millis() + ms;
  while (millis() < end) { tone(BUZZER_PIN, 3000); delay(150); noTone(BUZZER_PIN); delay(100); }
}

void readPPG() {
  long ir = ppg.getIR(), red = ppg.getRed();
  if (checkForBeat(ir)) {
    unsigned long d = millis() - lastBeat; lastBeat = millis();
    float b = 60000.0 / d;
    if (b > 30 && b < 220) bpm = bpm * 0.7 + b * 0.3;
    // Rough PTT-style BP estimate — calibrate per user against a cuff.
    sysBP = 120 + (int)((bpm - 75) * 0.5);
    diaBP = 80 + (int)((bpm - 75) * 0.3);
  }
  if (ir > 50000) {
    float ratio = (float)red / ir;
    spo2 = constrain(110.0 - 25.0 * ratio, 70, 100);
  }
}

void readIMU() {
  sensors_event_t a, g, t;
  imu.getEvent(&a, &g, &t);
  float mag = sqrt(a.acceleration.x * a.acceleration.x + a.acceleration.y * a.acceleration.y + a.acceleration.z * a.acceleration.z) / 9.81;
  static bool freeFall = false; static unsigned long ffAt = 0;
  if (mag < 0.4) { freeFall = true; ffAt = millis(); }
  if (freeFall && mag > 2.8 && millis() - ffAt < 800) { fallDetected = true; freeFall = false; }
  if (millis() - ffAt > 1000) freeFall = false;
  float motion = fabs(g.gyro.x) + fabs(g.gyro.y) + fabs(g.gyro.z);
  if (motion < 0.08) { if (!stillSince) stillSince = millis(); } else stillSince = 0;
  sleepState = (stillSince && millis() - stillSince > 10UL * 60 * 1000) ? "asleep" : (stillSince ? "resting" : "awake");
}

void setup() {
  Serial.begin(115200);
  pinMode(BUZZER_PIN, OUTPUT);
  Wire.begin();
  ppg.begin(Wire, I2C_SPEED_FAST); ppg.setup();
  imu.begin();
  tempSensor.begin();
  WiFi.begin(WIFI_SSID, WIFI_PASS);
  while (WiFi.status() != WL_CONNECTED) delay(300);
  ws.beginSSL(WS_HOST, WS_PORT, WS_PATH);
  ws.setExtraHeaders("Authorization: Bearer " WS_SECRET);
  ws.setReconnectInterval(3000);
}

void loop() {
  ws.loop();
  readPPG();
  readIMU();
  if (millis() - lastSend >= 1500) {
    lastSend = millis();
    tempSensor.requestTemperatures();
    tempC = tempSensor.getTempCByIndex(0);
    bool anomaly = fallDetected || spo2 < 90 || bpm > 140 || tempC >= 39.5;
    JsonDocument doc;
    doc["heart_rate"] = (int)bpm;
    JsonArray bp = doc["bp"].to<JsonArray>(); bp.add(sysBP); bp.add(diaBP);
    doc["spo2"] = (int)spo2;
    doc["temperature"] = tempC;
    doc["fall_detected"] = fallDetected;
    doc["sleep_state"] = sleepState;
    doc["anomaly"] = anomaly;
    String out; serializeJson(doc, out);
    ws.sendTXT(out);
    if (anomaly) alarm(1500);
    fallDetected = false;
  }
}
