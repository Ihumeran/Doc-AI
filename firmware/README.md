# Doc AI band firmware

1. Arduino IDE → install "esp32" board package, pick your ESP32-Mini board.
2. Install libraries: WebSockets (Markus Sattler), ArduinoJson 7, SparkFun MAX3010x, Adafruit MPU6050, OneWire, DallasTemperature.
3. Wiring: MAX30102 + MPU6050 on I2C (SDA 21, SCL 22), DS18B20 on GPIO 4, piezo buzzer on GPIO 25.
4. Edit Wi-Fi, `WS_HOST`, `WS_PATH`, `WS_SECRET` at the top of `doc_ai_band.ino`, then upload.

Packet sent every 1.5 s:
```json
{"heart_rate":78,"bp":[120,80],"spo2":97,"temperature":36.8,"fall_detected":false,"sleep_state":"awake","anomaly":false}
```
The buzzer fires locally on falls, SpO₂ < 90, HR > 140 or temp ≥ 39.5 °C.
The dashboard currently uses simulated data; pass a WebSocket URL to `useTelemetry(url)` once a relay is running.
Blood pressure from PPG is only an estimate — calibrate against a cuff.
