from __future__ import annotations

import asyncio
import json
import logging
import math
import signal
import uuid
from datetime import datetime, timezone
from urllib.parse import urlparse

from aiomqtt import Client, MqttError
from dishka import make_async_container

from app.container import AppProvider
from app.core.config import Settings
from app.domain.entities import ErrorEvent, GnssLocation, Measurement, MeteoReading
from app.services.devices import DeviceService
from app.services.errors import ErrorService
from app.services.measurements import MeasurementService


logger = logging.getLogger(__name__)


def parse_iso(value: str | None) -> datetime:
    if not value:
        return datetime.now(timezone.utc)
    raw = value.strip()
    if raw.endswith("Z"):
        raw = raw[:-1] + "+00:00"
    try:
        return datetime.fromisoformat(raw)
    except ValueError:
        return datetime.now(timezone.utc)


def parse_mqtt(settings: Settings):
    parsed = urlparse(settings.mqtt_url)
    host = parsed.hostname or "localhost"
    port = parsed.port or 1883
    return host, port


def device_from_topic(topic: str) -> str | None:
    if not topic:
        return None
    parts = topic.split("/", 1)
    if not parts or not parts[0]:
        return None
    return parts[0]


def parse_temp_sensors(data: dict) -> tuple[list[float], list[str]]:
    temps: list[float] = []
    temp_addresses: list[str] = []
    temp_sensors = data.get("tempSensors")
    if isinstance(temp_sensors, dict):
        parsed: list[tuple[int, float, str]] = []
        for key, entry in temp_sensors.items():
            if not isinstance(key, str) or not key.startswith("t"):
                continue
            idx_raw = key[1:]
            if not idx_raw.isdigit():
                continue
            idx = int(idx_raw) - 1
            if idx < 0:
                continue
            value = None
            address = ""
            if isinstance(entry, dict):
                value = entry.get("value")
                address = entry.get("address") or ""
            elif isinstance(entry, (int, float)):
                value = entry
            if isinstance(value, (int, float)):
                parsed.append((idx, float(value), str(address)))
        parsed.sort(key=lambda item: item[0])
        for _, value, address in parsed:
            temps.append(value)
            temp_addresses.append(address)
    return temps, temp_addresses


def parse_rtcm_types(value) -> list[int] | None:
    if value is None:
        return None
    raw_values = value if isinstance(value, list) else str(value).replace(";", ",").split(",")
    out: list[int] = []
    for raw in raw_values:
        try:
            type_id = int(raw)
        except (TypeError, ValueError):
            continue
        if 0 < type_id <= 4095 and type_id not in out:
            out.append(type_id)
    return out or None


def extract_gps_config(data: dict) -> tuple[bool, list[int] | None, str | None, str | None]:
    has_keys = any(key in data for key in ("gpsRtcmTypes", "gpsMode", "gpsActualMode"))
    rtcm_types = parse_rtcm_types(data.get("gpsRtcmTypes"))
    mode = data.get("gpsMode") if isinstance(data.get("gpsMode"), str) else None
    actual_mode = data.get("gpsActualMode") if isinstance(data.get("gpsActualMode"), str) else None
    return has_keys, rtcm_types, mode, actual_mode


def optional_float(value) -> float | None:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    parsed = float(value)
    return parsed if math.isfinite(parsed) else None


def optional_int(value) -> int | None:
    parsed = optional_float(value)
    return int(parsed) if parsed is not None else None


def parse_gnss_location(data: dict) -> GnssLocation | None:
    if data.get("gpsPositionValid") is False:
        return None
    latitude = optional_float(data.get("gpsLat"))
    longitude = optional_float(data.get("gpsLon"))
    if latitude is None or longitude is None or (latitude == 0 and longitude == 0):
        return None
    if abs(latitude) > 90 or abs(longitude) > 180:
        return None
    return GnssLocation(latitude, longitude, altitude_m=optional_float(data.get("gpsAlt")))


def parse_meteo(device_id: str, data: dict) -> MeteoReading | None:
    """Build a MeteoReading from the nested `meteo` object of a /measure payload.

    Returns None if the station wasn't online (or no meteo block / no timestamp),
    so the measurement is stored without a meteo FK. NaN/missing fields → None.
    """
    meteo = data.get("meteo")
    if not isinstance(meteo, dict) or meteo.get("online") is not True:
        return None
    ts_ms = optional_int(meteo.get("timestampMs"))
    if ts_ms is None or ts_ms <= 0:
        return None
    try:
        timestamp = datetime.fromtimestamp(ts_ms / 1000.0, tz=timezone.utc).replace(microsecond=0)
    except (OverflowError, OSError, ValueError):
        return None
    return MeteoReading(
        device_id=device_id,
        timestamp=timestamp,
        timestamp_ms=ts_ms,
        temp_c=optional_float(meteo.get("tempC")),
        humidity_pct=optional_float(meteo.get("humidityPct")),
        wind_speed_ms=optional_float(meteo.get("windSpeedMs")),
        gust_speed_ms=optional_float(meteo.get("gustSpeedMs")),
        wind_dir_deg=optional_int(meteo.get("windDirDeg")),
        pressure_hpa=optional_float(meteo.get("pressureHpa")),
        rainfall_mm=optional_float(meteo.get("rainfallMm")),
        light_lux=optional_float(meteo.get("lightLux")),
        uvi=optional_float(meteo.get("uvi")),
    )


async def handle_measurement(topic: str, payload: bytes, container) -> None:
    device_id = device_from_topic(topic)
    if not device_id:
        return
    try:
        data = json.loads(payload.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError):
        return
    if not isinstance(data, dict):
        return

    timestamp = parse_iso(data.get("timestampIso"))
    timestamp_ms = data.get("timestampMs")
    temps, temp_addresses = parse_temp_sensors(data)
    if not temps:
        raw_temps = data.get("temps") or []
        if isinstance(raw_temps, list):
            temps = [float(v) for v in raw_temps if isinstance(v, (int, float))]
    gps_valid = bool(data.get("gpsPositionValid")) or (
        isinstance(data.get("gpsLat"), (int, float)) and isinstance(data.get("gpsLon"), (int, float))
    )

    measurement = Measurement(
        id=str(uuid.uuid4()),
        device_id=device_id,
        timestamp=timestamp,
        timestamp_ms=optional_int(timestamp_ms),
        adc1=float(data.get("adc1", 0.0)),
        adc2=float(data.get("adc2", 0.0)),
        adc3=float(data.get("adc3", 0.0)),
        temps=temps,
        bus_v=float(data.get("busV", 0.0)),
        bus_i=float(data.get("busI", 0.0)),
        bus_p=float(data.get("busP", 0.0)),
        adc1_cal=float(data["adc1Cal"]) if isinstance(data.get("adc1Cal"), (int, float)) else None,
        adc2_cal=float(data["adc2Cal"]) if isinstance(data.get("adc2Cal"), (int, float)) else None,
        adc3_cal=float(data["adc3Cal"]) if isinstance(data.get("adc3Cal"), (int, float)) else None,
        gps_lat=optional_float(data.get("gpsLat")) if gps_valid else None,
        gps_lon=optional_float(data.get("gpsLon")) if gps_valid else None,
        gps_alt=optional_float(data.get("gpsAlt")) if gps_valid else None,
        gps_fix_quality=optional_int(data.get("gpsFixQuality")) if gps_valid else None,
        gps_satellites=optional_int(data.get("gpsSatellites")) if gps_valid else None,
        gps_fix_age_ms=optional_int(data.get("gpsFixAgeMs")) if gps_valid else None,
        log_use_motor=bool(data.get("logUseMotor", False)),
        log_duration=float(data.get("logDuration", 1.0)),
        log_filename=data.get("logFilename"),
    )

    async with container() as request_container:
        devices = await request_container.get(DeviceService)
        measurements = await request_container.get(MeasurementService)
        if any(temp_addresses):
            await devices.update_device(
                device_id=device_id,
                display_name=None,
                temp_labels=None,
                temp_addresses=temp_addresses,
                adc_labels=None,
            )
        has_gps, rtcm_types, gps_mode, gps_actual_mode = extract_gps_config(data)
        if has_gps:
            await devices.upsert_gps_config(
                device_id=device_id,
                has_gps=True,
                rtcm_types=rtcm_types,
                mode=gps_mode,
                actual_mode=gps_actual_mode,
            )
        await devices.touch_device(device_id, timestamp, parse_gnss_location(data))
        await measurements.add(measurement, meteo=parse_meteo(device_id, data))


async def handle_state(topic: str, payload: bytes | object, container=None) -> None:
    if container is None:
        container = payload
        payload = b"{}"
    device_id = device_from_topic(topic)
    if not device_id:
        return
    temp_addresses: list[str] = []
    try:
        data = json.loads(payload.decode("utf-8"))
        if not isinstance(data, dict):
            data = {}
        _, temp_addresses = parse_temp_sensors(data)
    except (UnicodeDecodeError, json.JSONDecodeError):
        data = {}
        temp_addresses = []
    async with container() as request_container:
        devices = await request_container.get(DeviceService)
        if any(temp_addresses):
            await devices.update_device(
                device_id=device_id,
                display_name=None,
                temp_labels=None,
                temp_addresses=temp_addresses,
                adc_labels=None,
            )
        has_gps, rtcm_types, gps_mode, gps_actual_mode = extract_gps_config(data)
        if has_gps:
            await devices.upsert_gps_config(
                device_id=device_id,
                has_gps=True,
                rtcm_types=rtcm_types,
                mode=gps_mode,
                actual_mode=gps_actual_mode,
            )
        await devices.touch_device(device_id, datetime.now(timezone.utc), parse_gnss_location(data))
        if data.get("meteoOnline") is True:
            await devices.set_has_meteo(device_id=device_id, value=True)


async def handle_error(topic: str, payload: bytes, container) -> None:
    device_id = device_from_topic(topic)
    if not device_id:
        return
    try:
        data = json.loads(payload.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError):
        return
    if not isinstance(data, dict):
        return

    timestamp = parse_iso(data.get("timestampIso"))
    timestamp_ms = data.get("timestampMs")
    code = str(data.get("code") or "unknown")
    severity = str(data.get("severity") or "error")
    message = str(data.get("message") or "")
    active = bool(data.get("active", True))

    event = ErrorEvent(
        id=str(uuid.uuid4()),
        device_id=device_id,
        timestamp=timestamp,
        timestamp_ms=optional_int(timestamp_ms),
        code=code,
        severity=severity,
        message=message,
        active=active,
        created_at=datetime.now(timezone.utc),
    )

    async with container() as request_container:
        devices = await request_container.get(DeviceService)
        errors = await request_container.get(ErrorService)
        await devices.touch_device(device_id, timestamp)
        await errors.add(event)


async def run_worker() -> None:
    settings = Settings()
    host, port = parse_mqtt(settings)
    container = make_async_container(AppProvider())
    stop = asyncio.Event()
    asyncio.get_running_loop().add_signal_handler(signal.SIGTERM, stop.set)

    try:
        while not stop.is_set():
            try:
                async with Client(hostname=host, port=port, username=settings.mqtt_user, password=settings.mqtt_password) as client:
                    await client.subscribe(settings.mqtt_measure_topic)
                    await client.subscribe(settings.mqtt_state_topic)
                    await client.subscribe(settings.mqtt_error_topic)
                    messages = client.messages
                    while not stop.is_set():
                        incoming = asyncio.create_task(anext(messages))
                        stopping = asyncio.create_task(stop.wait())
                        try:
                            done, _ = await asyncio.wait({incoming, stopping}, return_when=asyncio.FIRST_COMPLETED)
                            if incoming not in done:
                                break
                            message = incoming.result()
                        except StopAsyncIteration:
                            break
                        finally:
                            for task in (incoming, stopping):
                                if not task.done():
                                    task.cancel()
                            await asyncio.gather(incoming, stopping, return_exceptions=True)
                        topic = str(message.topic)
                        try:
                            if topic.endswith("/measure"):
                                await handle_measurement(topic, message.payload, container)
                            elif topic.endswith("/state"):
                                await handle_state(topic, message.payload, container)
                            elif topic.endswith("/error"):
                                await handle_error(topic, message.payload, container)
                        except asyncio.CancelledError:
                            raise
                        except Exception:
                            # A malformed or poisoned retained message must not terminate the
                            # worker and turn container restart policy into a crash loop.
                            logger.exception("Failed to process MQTT message on topic %s", topic)
            except MqttError:
                try:
                    await asyncio.wait_for(stop.wait(), timeout=2)
                except TimeoutError:
                    pass
    finally:
        await container.close()


if __name__ == "__main__":
    asyncio.run(run_worker())
