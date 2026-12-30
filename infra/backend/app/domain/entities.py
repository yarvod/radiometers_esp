from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime
from typing import Optional


@dataclass(frozen=True)
class GnssLocation:
    latitude: float
    longitude: float
    altitude_m: Optional[float]


@dataclass(frozen=True)
class DeviceLocation(GnssLocation):
    source: str


@dataclass
class Device:
    id: str
    display_name: Optional[str]
    created_at: datetime
    last_seen_at: Optional[datetime]
    temp_labels: list[str]
    temp_addresses: list[str]
    temp_label_map: dict[str, str]
    temp_bindings: dict[str, str]
    atmosphere_config: dict[str, object]
    adc_labels: dict[str, str]
    has_meteo: bool = False
    manual_latitude: Optional[float] = None
    manual_longitude: Optional[float] = None
    gnss_location: Optional[GnssLocation] = None

    @property
    def location(self) -> Optional[DeviceLocation]:
        if self.manual_latitude is not None and self.manual_longitude is not None:
            # Atmosphere settings store 0 when the altitude was never entered.
            altitude = self.atmosphere_config.get("altitude_m") or None
            return DeviceLocation(
                latitude=self.manual_latitude,
                longitude=self.manual_longitude,
                altitude_m=float(altitude) if isinstance(altitude, (int, float)) else None,
                source="manual",
            )
        if self.gnss_location is not None:
            return DeviceLocation(
                latitude=self.gnss_location.latitude,
                longitude=self.gnss_location.longitude,
                altitude_m=self.gnss_location.altitude_m,
                source="gnss",
            )
        return None


@dataclass
class DeviceGpsConfig:
    device_id: str
    has_gps: bool
    rtcm_types: list[int]
    mode: str
    actual_mode: Optional[str]
    updated_at: Optional[datetime]
    created_at: datetime


@dataclass
class DeviceS3SyncConfig:
    device_id: str
    enabled: bool
    bucket: str
    interval_minutes: int
    radiometer_prefix: str
    meteo_prefix: str
    max_files_per_prefix: int
    last_radiometer_key: Optional[str]
    last_meteo_key: Optional[str]
    next_run_at: datetime
    last_started_at: Optional[datetime]
    last_success_at: Optional[datetime]
    last_error: Optional[str]
    processed_files: int
    inserted_measurements: int
    inserted_meteo_readings: int
    lease_owner: Optional[str]
    lease_until: Optional[datetime]
    created_at: datetime
    updated_at: datetime


@dataclass(frozen=True)
class S3ObjectDescriptor:
    key: str
    etag: str
    last_modified: Optional[datetime]
    size: int


@dataclass
class S3SyncObjectState:
    key: str
    etag: str
    status: str
    next_retry_at: Optional[datetime]


@dataclass
class GnssData:
    id: str
    device_id: str
    name: str
    description: Optional[str]
    measurement_count: int
    start_at: Optional[datetime]
    end_at: Optional[datetime]
    last_import_at: Optional[datetime]
    created_at: datetime
    updated_at: datetime


@dataclass
class GnssDataMeasurementPoint:
    measured_at: datetime
    timestamp_ms: Optional[int]
    pw_mm: float
    spw_mm: Optional[float]
    temperature_c: Optional[float]


@dataclass
class Measurement:
    id: str
    device_id: str
    timestamp: datetime
    timestamp_ms: Optional[int]
    adc1: float
    adc2: float
    adc3: float
    temps: list[float]
    bus_v: float
    bus_i: float
    bus_p: float
    adc1_cal: Optional[float]
    adc2_cal: Optional[float]
    adc3_cal: Optional[float]
    gps_lat: Optional[float]
    gps_lon: Optional[float]
    gps_alt: Optional[float]
    gps_fix_quality: Optional[int]
    gps_satellites: Optional[int]
    gps_fix_age_ms: Optional[int]
    log_use_motor: bool
    log_duration: float
    log_filename: Optional[str]
    meteo_reading_id: Optional[str] = None


@dataclass
class MeteoReading:
    device_id: str
    timestamp: datetime
    timestamp_ms: Optional[int]
    temp_c: Optional[float] = None
    humidity_pct: Optional[float] = None
    wind_speed_ms: Optional[float] = None
    gust_speed_ms: Optional[float] = None
    wind_dir_deg: Optional[int] = None
    pressure_hpa: Optional[float] = None
    rainfall_mm: Optional[float] = None
    light_lux: Optional[float] = None
    uvi: Optional[float] = None


@dataclass
class MeasurementPoint:
    timestamp: datetime
    timestamp_ms: Optional[int]
    adc1: float
    adc2: float
    adc3: float
    temps: list[float]
    bus_v: float
    bus_i: float
    bus_p: float
    adc1_cal: Optional[float]
    adc2_cal: Optional[float]
    adc3_cal: Optional[float]
    gps_lat: Optional[float]
    gps_lon: Optional[float]
    gps_alt: Optional[float]
    gps_fix_quality: Optional[int]
    gps_satellites: Optional[int]
    gps_fix_age_ms: Optional[int]
    brightness_temp1: Optional[float] = None
    brightness_temp2: Optional[float] = None
    brightness_temp3: Optional[float] = None
    cal_brightness_temp1: Optional[float] = None
    cal_brightness_temp2: Optional[float] = None
    cal_brightness_temp3: Optional[float] = None
    corrected_brightness_temp2: Optional[float] = None
    corrected_brightness_temp3: Optional[float] = None
    correction_flags2: list[str] = field(default_factory=list)
    correction_flags3: list[str] = field(default_factory=list)


@dataclass
class RadiometerCalibration:
    id: str
    device_id: str
    created_at: datetime
    t_black_body_1: float
    t_black_body_2: float
    adc1_1: Optional[float]
    adc2_1: Optional[float]
    adc3_1: Optional[float]
    adc1_2: Optional[float]
    adc2_2: Optional[float]
    adc3_2: Optional[float]
    t_adc1: float
    t_adc2: float
    t_adc3: float
    adc1_slope: Optional[float]
    adc2_slope: Optional[float]
    adc3_slope: Optional[float]
    adc1_intercept: Optional[float]
    adc2_intercept: Optional[float]
    adc3_intercept: Optional[float]
    adc1_noise_temp: Optional[float]
    adc2_noise_temp: Optional[float]
    adc3_noise_temp: Optional[float]
    comment: Optional[str]


@dataclass
class User:
    id: str
    username: str
    password_hash: str
    created_at: datetime


@dataclass
class AccessToken:
    token: str
    user_id: str
    created_at: datetime
    expires_at: datetime


@dataclass
class ErrorEvent:
    id: str
    device_id: str
    timestamp: datetime
    timestamp_ms: Optional[int]
    code: str
    severity: str
    message: str
    active: bool
    created_at: datetime


@dataclass
class Station:
    id: str
    station_id: str
    name: Optional[str]
    lat: Optional[float]
    lon: Optional[float]
    src: Optional[str]
    updated_at: Optional[datetime]
    created_at: datetime


@dataclass
class Sounding:
    id: str
    station_id: str
    sounding_time: datetime
    station_name: Optional[str]
    columns: list[str]
    rows: list[list[object]]
    units: dict[str, str]
    raw_text: str
    row_count: int
    fetched_at: datetime


@dataclass
class SoundingJob:
    id: str
    station_id: str
    status: str
    start_at: datetime
    end_at: datetime
    step_hours: int
    total: int
    done: int
    error: Optional[str]
    created_at: datetime
    updated_at: datetime


@dataclass
class SoundingExportJob:
    id: str
    station_id: str
    status: str
    sounding_ids: list[str]
    total: int
    done: int
    error: Optional[str]
    file_path: Optional[str]
    file_name: Optional[str]
    created_at: datetime
    updated_at: datetime


@dataclass
class SoundingScheduleItem:
    id: str
    station_id: str
    station_code: str
    station_name: Optional[str]
    enabled: bool
    created_at: datetime


@dataclass
class SoundingScheduleConfig:
    id: int
    interval_hours: int
    offset_hours: int
    updated_at: datetime
