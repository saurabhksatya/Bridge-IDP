#include <WiFi.h>
#include <WebSocketsClient.h>
#include <HX711.h>
#include <Wire.h>
#include <arduinoFFT.h>

#define HX_DT 4
#define HX_SCK 18

// Active-high bench LEDs on spare ESP32 GPIOs.
const uint8_t RED_PIN = 25;
const uint8_t YELLOW_PIN = 26;
const uint8_t GREEN_PIN = 27;
const unsigned long OVERRIDE_MS = 5UL * 60 * 1000;
const unsigned long SENSOR_TIMEOUT_MS = 4000;
enum Light : uint8_t { GREEN, YELLOW, RED, AUTO };

#define MPU_ADDR 0x68

#define SMPLRT_DIV     0x19
#define CONFIG         0x1A
#define GYRO_CONFIG    0x1B
#define ACCEL_CONFIG   0x1C
#define ACCEL_XOUT_H   0x3B
#define PWR_MGMT_1     0x6B
#define WHO_AM_I       0x75

HX711 scale;
WebSocketsClient webSocket;

//================ WIFI =================

const char* WIFI_SSID = "Saura";
const char* WIFI_PASSWORD = "123456789";

//=============== SERVER ================

const char* WS_HOST = "192.168.137.1";
const uint16_t WS_PORT = 8080;

const char* BRIDGE_ID = "cmud0i3so0000kxtgbb6okkkw";
const char* SECRET = "fd0df5a3-2740-44cc-99ac-35cfad1b90ca";

//=======================================

float calibration_factor = 1000.0;
Light automaticLight = RED;
Light displayedLight = RED;
Light overrideLight = AUTO;
unsigned long overrideStartedAt = 0;
String lastCommandId;
bool socketConnected = false;
bool weightReady = false;
bool vibrationReady = false;
bool weightCalibrated = false;
unsigned long weightMeasuredAt = 0;
unsigned long vibrationMeasuredAt = 0;
unsigned long lastMpuAttempt = 0;
bool mpuConfigured = false;
float signalWeight = 0;

//================ FFT ==================

const uint16_t samples = 256;
const double samplingFrequency = 200.0;

double vReal[samples];
double vImag[samples];

ArduinoFFT<double> FFT(vReal, vImag, samples, samplingFrequency);

uint16_t sampleIndex = 0;

float peakAcceleration = 0.0;
float rmsAcceleration = 0.0;
float dominantFrequency = 0.0;
float currentPeakAcceleration = 0;
float currentRMSAcceleration = 0;
float currentDominantFrequency = 0;

unsigned long lastWeightRead = 0;
unsigned long lastWebsocketSend = 0;

float currentWeight = 0;

unsigned long previousSampleMicros = 0;
const unsigned long samplePeriod = 1000000 / samplingFrequency;

//=======================================

const char* lightName(Light light)
{
    switch (light)
    {
        case GREEN: return "green";
        case YELLOW: return "yellow";
        case RED: return "red";
        default: return "auto";
    }
}

void showLight(Light light)
{
    digitalWrite(GREEN_PIN, LOW);
    digitalWrite(YELLOW_PIN, LOW);
    digitalWrite(RED_PIN, LOW);
    digitalWrite(light == GREEN ? GREEN_PIN : light == YELLOW ? YELLOW_PIN : RED_PIN, HIGH);
    displayedLight = light;
}

bool updateTrafficLight(unsigned long now)
{
    const Light previousOverride = overrideLight;
    if (now - overrideStartedAt >= OVERRIDE_MS)
        overrideLight = AUTO;

    const bool healthy = socketConnected && weightReady && vibrationReady &&
        now - weightMeasuredAt <= SENSOR_TIMEOUT_MS &&
        now - vibrationMeasuredAt <= SENSOR_TIMEOUT_MS;
    const Light previousAutomatic = automaticLight;
    if (!healthy || signalWeight > 150.0f || currentRMSAcceleration > 0.15f)
        automaticLight = RED;
    else if (signalWeight > 130.0f || currentRMSAcceleration > 0.08f)
        automaticLight = YELLOW;
    else
        automaticLight = GREEN;

    // A manual request can only make the automatic indication more restrictive.
    const Light target = overrideLight != AUTO && overrideLight > automaticLight
        ? overrideLight : automaticLight;
    const bool changed = target != displayedLight ||
        previousAutomatic != automaticLight || previousOverride != overrideLight;
    if (target != displayedLight) showLight(target);
    return changed;
}

void sendSignalState()
{
    if (!socketConnected) return;
    String message = "{\"type\":\"signal_state\",\"color\":\"";
    message += lightName(displayedLight);
    message += "\",\"automatic\":\"";
    message += lightName(automaticLight);
    message += "\",\"mode\":\"";
    message += lightName(overrideLight);
    message += "\",\"commandId\":\"";
    message += lastCommandId;
    message += "\"}";
    webSocket.sendTXT(message);
}

void acceptSignalCommand(const uint8_t* payload, size_t length)
{
    if (length < 47 || length > 50 || memcmp(payload, "signal:", 7) != 0) return;
    const String command(reinterpret_cast<const char*>(payload), length);
    const int separator = command.indexOf(':', 7);
    if (separator < 0 || length - separator - 1 != 36) return;
    const String id = command.substring(separator + 1);
    for (unsigned int i = 0; i < id.length(); ++i)
        if (!isHexadecimalDigit(id[i]) && id[i] != '-') return;

    const String mode = command.substring(7, separator);
    if (mode == "red") overrideLight = RED;
    else if (mode == "yellow") overrideLight = YELLOW;
    else if (mode == "green") overrideLight = GREEN;
    else if (mode == "auto") overrideLight = AUTO;
    else return;

    lastCommandId = id;
    overrideStartedAt = millis();
    updateTrafficLight(overrideStartedAt);
    sendSignalState();
}

void writeRegister(uint8_t reg, uint8_t value)
{
    Wire.beginTransmission(MPU_ADDR);
    Wire.write(reg);
    Wire.write(value);
    Wire.endTransmission();
}

uint8_t readRegister(uint8_t reg)
{
    Wire.beginTransmission(MPU_ADDR);
    Wire.write(reg);
    Wire.endTransmission(false);

    Wire.requestFrom(MPU_ADDR, 1);

    if (Wire.available())
        return Wire.read();

    return 0;
}

bool initMPU6500()
{
    uint8_t who = readRegister(WHO_AM_I);

    Serial.print("WHO_AM_I = 0x");
    Serial.println(who, HEX);

    if(who != 0x70)
    {
        Serial.println("MPU6500 not detected");

        return false;
    }

    writeRegister(PWR_MGMT_1,0x00);

    delay(100);

    writeRegister(SMPLRT_DIV,4);

    writeRegister(CONFIG,3);

    writeRegister(GYRO_CONFIG,0x00);

    writeRegister(ACCEL_CONFIG,0x00);

    Serial.println("MPU6500 Ready");
    return true;
}

void webSocketEvent(WStype_t type, uint8_t * payload, size_t length)
{
    switch(type)
    {
        case WStype_CONNECTED:
            socketConnected = true;
            updateTrafficLight(millis());
            sendSignalState();
            Serial.println("Connected");
            break;

        case WStype_DISCONNECTED:
            socketConnected = false;
            lastCommandId = "";
            updateTrafficLight(millis());
            Serial.println("Disconnected");
            break;

        case WStype_TEXT:
            acceptSignalCommand(payload, length);
            break;

        case WStype_ERROR:
            Serial.println("WebSocket Error");
            break;

        default:
            break;
    }
}

void connectWiFi()
{
    WiFi.mode(WIFI_STA);
    WiFi.setAutoReconnect(true);
    WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
}

void setup()
{
    Serial.begin(115200);

    pinMode(RED_PIN, OUTPUT);
    pinMode(YELLOW_PIN, OUTPUT);
    pinMode(GREEN_PIN, OUTPUT);
    showLight(RED);

    scale.begin(HX_DT,HX_SCK);
    scale.set_scale(calibration_factor);

    Wire.begin(21,22);
    mpuConfigured = initMPU6500();

    connectWiFi();

    String path="/device/";
    path+=BRIDGE_ID;
    path+="/";
    path+=SECRET;

    webSocket.begin(WS_HOST,WS_PORT,path);

    webSocket.onEvent(webSocketEvent);

    webSocket.setReconnectInterval(750);
    webSocket.enableHeartbeat(5000, 2000, 2);
}

// ===================== MPU6500 DATA =====================

float accelX = 0;
float accelY = 0;
float accelZ = 0;

float vibrationMagnitude = 0;

float vibrationSample = 0;

float gravityX = 0;
float gravityY = 0;
float gravityZ = 1;

bool readAcceleration()
{
    Wire.beginTransmission(MPU_ADDR);
    Wire.write(ACCEL_XOUT_H);
    if (Wire.endTransmission(false) != 0 || Wire.requestFrom(uint8_t(MPU_ADDR), size_t(6)) != 6)
        return false;

    const auto readAxis = []() {
        const int high = Wire.read();
        return static_cast<int16_t>((high << 8) | Wire.read());
    };
    const int16_t rawX = readAxis();
    const int16_t rawY = readAxis();
    const int16_t rawZ = readAxis();

    accelX = rawX / 16384.0f;
    accelY = rawY / 16384.0f;
    accelZ = rawZ / 16384.0f;

    // Estimate gravity using low-pass filter
    gravityX = 0.995f * gravityX + 0.005f * accelX;
    gravityY = 0.995f * gravityY + 0.005f * accelY;
    gravityZ = 0.995f * gravityZ + 0.005f * accelZ;

    // Remove gravity
    float linearX = accelX - gravityX;
    float linearY = accelY - gravityY;
    float linearZ = accelZ - gravityZ;

    // Use horizontal vibration
    vibrationSample = sqrt(
        linearX * linearX +
        linearY * linearY
    );

    // Ignore sensor noise
    if (vibrationSample < 0.01f)
        vibrationSample = 0;
    return true;
}

// ===================== FFT =====================

void processFFT()
{
    FFT.dcRemoval();

    FFT.windowing(
        FFTWindow::Hamming,
        FFTDirection::Forward
    );

    FFT.compute(FFTDirection::Forward);

    FFT.complexToMagnitude();

    double peak = 0;
    int index = 0;

    for (int i = 2; i < samples / 2; i++)
    {
        if (vReal[i] > peak)
        {
            peak = vReal[i];
            index = i;
        }
    }

    if (peak < 0.03)
    {
        dominantFrequency = 0;
        return;
    }

    dominantFrequency =
        index * samplingFrequency / samples;
}

void updateVibration()
{
    if (!readAcceleration())
    {
        vibrationReady = false;
        sampleIndex = 0;
        peakAcceleration = 0;
        return;
    }

    if (vibrationSample > peakAcceleration)
        peakAcceleration = vibrationSample;

    vReal[sampleIndex] = vibrationSample;
    vImag[sampleIndex] = 0;

    sampleIndex++;

    if (sampleIndex < samples)
        return;

    double sum = 0;

    for (int i = 0; i < samples; i++)
        sum += vReal[i] * vReal[i];

    rmsAcceleration = sqrt(sum / samples);

    processFFT();

    if (rmsAcceleration < 0.015f)
        dominantFrequency = 0;

    currentPeakAcceleration = peakAcceleration;
    currentRMSAcceleration = rmsAcceleration;
    currentDominantFrequency = dominantFrequency;
    vibrationReady = isfinite(currentRMSAcceleration) && isfinite(currentDominantFrequency);
    vibrationMeasuredAt = millis();

    peakAcceleration = 0;
    sampleIndex = 0;
}

// ===================== JSON =====================

String createJSON(float weight)
{
    String json = "{";

    json += "\"weight\":";
    json += String(weight, 2);

    json += ",";          

    json += "\"peakAccel\":";
    json += String(currentPeakAcceleration, 3);

    json += ",";

    json += "\"rmsAccel\":";
    json += String(currentRMSAcceleration, 3);

    json += ",";

    json += "\"frequency\":";
    json += String(currentDominantFrequency, 2);

    json += "}";

    return json;
}

void loop()
{
    if (WiFi.status() == WL_CONNECTED)
        webSocket.loop();
    else if (socketConnected)
    {
        socketConnected = false;
        lastCommandId = "";
        updateTrafficLight(millis());
        webSocket.disconnect();
    }

    unsigned long nowMillis = millis();
    unsigned long nowMicros = micros();

    if (!mpuConfigured && nowMillis - lastMpuAttempt >= 1000)
    {
        lastMpuAttempt = nowMillis;
        mpuConfigured = initMPU6500();
    }

    // -----------------------------
    // MPU6500 @ 200 Hz (every 5 ms)
    // -----------------------------
    if (mpuConfigured && nowMicros - previousSampleMicros >= samplePeriod)
    {
        previousSampleMicros = nowMicros;
        updateVibration();
    }

    // -----------------------------
    // HX711 every 200 ms
    // -----------------------------
    if (nowMillis - lastWeightRead >= 200 && scale.is_ready())
    {
        lastWeightRead = nowMillis;
        if (!weightCalibrated)
        {
            scale.tare(1);
            weightCalibrated = true;
        }
        else
        {
            signalWeight = abs(scale.get_units(1));
            currentWeight = signalWeight;
            if (currentWeight > 300)
                currentWeight = abs(currentWeight - 370);
            weightReady = isfinite(signalWeight);
            weightMeasuredAt = nowMillis;
        }
    }

    if (updateTrafficLight(millis())) sendSignalState();

    // -----------------------------
    // Send every 1.5 seconds
    // -----------------------------
    if (socketConnected && weightReady && vibrationReady &&
        nowMillis - weightMeasuredAt <= SENSOR_TIMEOUT_MS &&
        millis() - vibrationMeasuredAt <= SENSOR_TIMEOUT_MS &&
        nowMillis - lastWebsocketSend >= 1500)
    {
        lastWebsocketSend = nowMillis;

        String json = createJSON(currentWeight);

        webSocket.sendTXT(json);
    }
}
