from __future__ import annotations

from datetime import datetime
from typing import Literal, Optional

from pydantic import BaseModel, ConfigDict, Field, model_validator


class UserOut(BaseModel):
    id: str
    username: str
    created_at: datetime


class AuthStatusResponse(BaseModel):
    has_users: bool
    user: Optional[UserOut] = None


class LoginRequest(BaseModel):
    username: str
    password: str


class SignupRequest(BaseModel):
    username: str
    password: str


class AuthResponse(BaseModel):
    access_token: str


class UserCreateRequest(BaseModel):
    username: str
    password: str


class UserUpdateRequest(BaseModel):
    username: Optional[str] = None
    password: Optional[str] = None


class DeviceCreateRequest(BaseModel):
    id: str = Field(..., min_length=1)
    display_name: Optional[str] = None


class DeviceUpdateRequest(BaseModel):
    display_name: Optional[str] = None
    temp_labels: Optional[list[str]] = None
    temp_addresses: Optional[list[str]] = None
    temp_label_map: Optional[dict[str, str]] = None
    temp_bindings: Optional[dict[str, str]] = None
    atmosphere_config: Optional[dict[str, object]] = None
    adc_labels: Optional[dict[str, str]] = None


class GnssLocationOut(BaseModel):
    latitude: float
    longitude: float
    altitude_m: Optional[float] = None


class DeviceLocationOut(GnssLocationOut):
    source: Literal["manual", "gnss"]


class DeviceLocationUpdateRequest(BaseModel):
    latitude: Optional[float] = Field(..., ge=-90, le=90, allow_inf_nan=False)
    longitude: Optional[float] = Field(..., ge=-180, le=180, allow_inf_nan=False)

    @model_validator(mode="after")
    def require_both_or_none(self) -> DeviceLocationUpdateRequest:
        if (self.latitude is None) != (self.longitude is None):
            raise ValueError("latitude and longitude must be set or cleared together")
        return self


class DeviceOut(BaseModel):
    id: str
    display_name: Optional[str] = None
    created_at: datetime
    last_seen_at: Optional[datetime] = None
    has_meteo: bool = False
    location: Optional[DeviceLocationOut] = None


class DeviceConfigOut(BaseModel):
    id: str
    display_name: Optional[str] = None
    created_at: datetime
    last_seen_at: Optional[datetime] = None
    temp_labels: list[str] = Field(default_factory=list)
    temp_addresses: list[str] = Field(default_factory=list)
    temp_label_map: dict[str, str] = Field(default_factory=dict)
    temp_bindings: dict[str, str] = Field(default_factory=dict)
    atmosphere_config: dict[str, object] = Field(default_factory=dict)
    adc_labels: dict[str, str] = Field(default_factory=dict)
    has_meteo: bool = False
    location: Optional[DeviceLocationOut] = None
    gnss_location: Optional[GnssLocationOut] = None


class MqttCredentialsOut(BaseModel):
    username: Optional[str] = None
    password: Optional[str] = None


class DeviceS3SyncConfigUpdateRequest(BaseModel):
    enabled: Optional[bool] = None
    bucket: Optional[str] = Field(default=None, min_length=1, max_length=255)
    interval_minutes: Optional[int] = Field(default=None, ge=1, le=10080)
    radiometer_prefix: Optional[str] = Field(default=None, max_length=512)
    meteo_prefix: Optional[str] = Field(default=None, max_length=512)
    max_files_per_prefix: Optional[int] = Field(default=None, ge=1, le=100)


class DeviceS3SyncConfigOut(BaseModel):
    device_id: str
    enabled: bool
    bucket: str
    interval_minutes: int
    radiometer_prefix: str
    meteo_prefix: str
    max_files_per_prefix: int
    last_radiometer_key: Optional[str] = None
    last_meteo_key: Optional[str] = None
    next_run_at: datetime
    last_started_at: Optional[datetime] = None
    last_success_at: Optional[datetime] = None
    last_error: Optional[str] = None
    processed_files: int
    inserted_measurements: int
    inserted_meteo_readings: int
    running: bool = False


class DeviceS3SyncRunResponse(BaseModel):
    queued: bool


class GnssDataOut(BaseModel):
    id: str
    device_id: str
    name: str
    description: Optional[str] = None
    measurement_count: int = 0
    start_at: Optional[datetime] = None
    end_at: Optional[datetime] = None
    last_import_at: Optional[datetime] = None
    created_at: datetime
    updated_at: datetime


class GnssDataCreateRequest(BaseModel):
    name: str = Field(..., min_length=1, max_length=128)
    description: Optional[str] = None


class GnssDataUpdateRequest(BaseModel):
    name: Optional[str] = Field(None, min_length=1, max_length=128)
    description: Optional[str] = None


class GnssDataMeasurementPointOut(BaseModel):
    measured_at: datetime
    timestamp_ms: Optional[int] = None
    pw_mm: float
    spw_mm: Optional[float] = None
    temperature_c: Optional[float] = None


class GnssDataSeriesOut(BaseModel):
    dataset: GnssDataOut
    points: list[GnssDataMeasurementPointOut] = Field(default_factory=list)
    capped: bool = False


class GnssDataSeriesResponse(BaseModel):
    items: list[GnssDataSeriesOut] = Field(default_factory=list)
    limit_per_dataset: int


class GnssDataImportResponse(BaseModel):
    dataset: GnssDataOut
    parsed_rows: int
    upserted_rows: int
    duplicate_rows: int
    skipped_rows: int
    first_timestamp: Optional[datetime] = None
    last_timestamp: Optional[datetime] = None
    errors: list[str] = Field(default_factory=list)


class AtmosphereEffectiveTemperaturePointOut(BaseModel):
    station_id: str
    station_name: Optional[str] = None
    sounding_time: datetime
    t_eff: Optional[float] = None
    pwv_profile: Optional[float] = None
    row_count: int


class AtmosphereMeasurementPointOut(BaseModel):
    timestamp: datetime
    timestamp_ms: Optional[int] = None
    t_eff: Optional[float] = None
    t_eff_station_id: Optional[str] = None
    t_eff_age_hours: Optional[float] = None
    brightness_temp1: Optional[float] = None
    brightness_temp2: Optional[float] = None
    brightness_temp3: Optional[float] = None
    tau1: Optional[float] = None
    tau2: Optional[float] = None
    tau3: Optional[float] = None
    alpha1: Optional[float] = None
    alpha2: Optional[float] = None
    alpha3: Optional[float] = None
    beta1: Optional[float] = None
    beta2: Optional[float] = None
    beta3: Optional[float] = None
    pwv1: Optional[float] = None
    pwv2: Optional[float] = None
    pwv3: Optional[float] = None
    corrected_tau2: Optional[float] = None
    corrected_tau3: Optional[float] = None
    corrected_pwv2: Optional[float] = None
    corrected_pwv3: Optional[float] = None


class AtmosphereSeriesResponse(BaseModel):
    config: dict[str, object] = Field(default_factory=dict)
    station_labels: dict[str, str] = Field(default_factory=dict)
    adc_labels: dict[str, str] = Field(default_factory=dict)
    t_eff_points: list[AtmosphereEffectiveTemperaturePointOut] = Field(default_factory=list)
    measurement_points: list[AtmosphereMeasurementPointOut] = Field(default_factory=list)
    raw_count: int
    bucket_seconds: int
    bucket_label: str
    aggregated: bool
    temp_outlier_filter: dict[str, object] = Field(default_factory=dict)
    correction: dict[str, object] = Field(default_factory=dict)


class DeviceGpsConfigOut(BaseModel):
    device_id: str
    has_gps: bool = False
    rtcm_types: list[int] = Field(default_factory=lambda: [1004, 1006, 1033])
    mode: str = "base_time_60"
    actual_mode: Optional[str] = None
    updated_at: Optional[datetime] = None
    created_at: Optional[datetime] = None


class DeviceGpsConfigUpdateRequest(BaseModel):
    has_gps: Optional[bool] = None
    rtcm_types: Optional[list[int]] = None
    mode: Optional[str] = None
    actual_mode: Optional[str] = None


class RadiometerCalibrationOut(BaseModel):
    id: str
    device_id: str
    created_at: datetime
    t_black_body_1: float
    t_black_body_2: float
    adc1_1: Optional[float] = None
    adc2_1: Optional[float] = None
    adc3_1: Optional[float] = None
    adc1_2: Optional[float] = None
    adc2_2: Optional[float] = None
    adc3_2: Optional[float] = None
    t_adc1: float
    t_adc2: float
    t_adc3: float
    adc1_slope: Optional[float] = None
    adc2_slope: Optional[float] = None
    adc3_slope: Optional[float] = None
    adc1_intercept: Optional[float] = None
    adc2_intercept: Optional[float] = None
    adc3_intercept: Optional[float] = None
    adc1_noise_temp: Optional[float] = None
    adc2_noise_temp: Optional[float] = None
    adc3_noise_temp: Optional[float] = None
    comment: Optional[str] = None


class RadiometerCalibrationCreateRequest(BaseModel):
    t_black_body_1: float
    t_black_body_2: float
    adc1_1: Optional[float] = None
    adc2_1: Optional[float] = None
    adc3_1: Optional[float] = None
    adc1_2: Optional[float] = None
    adc2_2: Optional[float] = None
    adc3_2: Optional[float] = None
    t_adc1: float
    t_adc2: float
    t_adc3: float
    comment: Optional[str] = None


class RadiometerCalibrationUpdateRequest(RadiometerCalibrationCreateRequest):
    pass


class RadiometerCalibrationsResponse(BaseModel):
    items: list[RadiometerCalibrationOut]
    total: int
    limit: int
    offset: int


class StationOut(BaseModel):
    id: str
    station_id: str
    name: Optional[str] = None
    lat: Optional[float] = None
    lon: Optional[float] = None
    src: Optional[str] = None
    updated_at: Optional[datetime] = None
    created_at: datetime


class StationUpdateRequest(BaseModel):
    name: Optional[str] = None
    lat: Optional[float] = None
    lon: Optional[float] = None
    src: Optional[str] = None


class StationRefreshRequest(BaseModel):
    model_config = ConfigDict(populate_by_name=True)
    requested_at: Optional[datetime] = Field(default=None, alias="datetime")


class StationsResponse(BaseModel):
    items: list[StationOut]
    total: int
    limit: int
    offset: int


class StationsRefreshResponse(BaseModel):
    model_config = ConfigDict(populate_by_name=True)
    requested_at: datetime = Field(alias="datetime")
    fetched: int
    updated: int


class SoundingOut(BaseModel):
    id: str
    station_id: str
    sounding_time: datetime
    station_name: Optional[str] = None
    row_count: int
    fetched_at: datetime


class SoundingDetailOut(BaseModel):
    id: str
    station_id: str
    sounding_time: datetime
    station_name: Optional[str] = None
    columns: list[str]
    rows: list[list[object]]
    units: dict[str, str]
    raw_text: str
    row_count: int
    fetched_at: datetime


class SoundingsResponse(BaseModel):
    items: list[SoundingOut]
    total: int
    limit: int
    offset: int


class SoundingJobCreateRequest(BaseModel):
    start_at: datetime
    end_at: datetime
    step_hours: int = Field(default=3, ge=1, le=24)


class SoundingExportRequest(BaseModel):
    ids: list[str] = Field(..., min_length=1)


class SoundingPwvRequest(BaseModel):
    ids: list[str] = Field(..., min_length=1)
    min_height: float = Field(default=0.0, ge=0.0)


class SoundingJobOut(BaseModel):
    id: str
    station_id: str
    status: str
    start_at: datetime
    end_at: datetime
    step_hours: int
    total: int
    done: int
    error: Optional[str] = None
    created_at: datetime
    updated_at: datetime


class SoundingExportJobOut(BaseModel):
    id: str
    station_id: str
    status: str
    sounding_ids: list[str]
    total: int
    done: int
    error: Optional[str] = None
    file_name: Optional[str] = None
    created_at: datetime
    updated_at: datetime


class SoundingPwvItemOut(BaseModel):
    id: str
    sounding_time: datetime
    pwv: Optional[float] = None


class SoundingPwvResponse(BaseModel):
    items: list[SoundingPwvItemOut]


class SoundingScheduleItemOut(BaseModel):
    id: str
    station_id: str
    station_code: str
    station_name: Optional[str] = None
    enabled: bool
    created_at: datetime


class SoundingScheduleResponse(BaseModel):
    items: list[SoundingScheduleItemOut]


class SoundingScheduleCreateRequest(BaseModel):
    station_id: str = Field(..., min_length=1)


class SoundingScheduleUpdateRequest(BaseModel):
    enabled: bool


class SoundingScheduleConfigOut(BaseModel):
    id: int
    interval_hours: int
    offset_hours: int
    updated_at: datetime


class SoundingScheduleConfigUpdateRequest(BaseModel):
    interval_hours: Optional[int] = Field(default=None, ge=1, le=24)
    offset_hours: Optional[int] = Field(default=None, ge=0, le=23)


class MeasurementOut(BaseModel):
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
    gps_lat: Optional[float] = None
    gps_lon: Optional[float] = None
    gps_alt: Optional[float] = None
    gps_fix_quality: Optional[int] = None
    gps_satellites: Optional[int] = None
    gps_fix_age_ms: Optional[int] = None
    log_use_motor: bool
    log_duration: float
    log_filename: Optional[str]


class MeasurementPointOut(BaseModel):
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
    gps_lat: Optional[float] = None
    gps_lon: Optional[float] = None
    gps_alt: Optional[float] = None
    gps_fix_quality: Optional[int] = None
    gps_satellites: Optional[int] = None
    gps_fix_age_ms: Optional[int] = None
    brightness_temp1: Optional[float] = None
    brightness_temp2: Optional[float] = None
    brightness_temp3: Optional[float] = None
    cal_brightness_temp1: Optional[float] = None
    cal_brightness_temp2: Optional[float] = None
    cal_brightness_temp3: Optional[float] = None
    corrected_brightness_temp2: Optional[float] = None
    corrected_brightness_temp3: Optional[float] = None
    correction_flags2: list[str] = Field(default_factory=list)
    correction_flags3: list[str] = Field(default_factory=list)


class MeasurementsResponse(BaseModel):
    points: list[MeasurementPointOut]
    raw_count: int
    limit: int
    bucket_seconds: int
    bucket_label: str
    aggregated: bool
    temp_labels: list[str] = Field(default_factory=list)
    adc_labels: dict[str, str] = Field(default_factory=dict)
    temp_addresses: list[str] = Field(default_factory=list)
    temp_label_map: dict[str, str] = Field(default_factory=dict)
    temp_bindings: dict[str, str] = Field(default_factory=dict)
    brightness_temp_labels: dict[str, str] = Field(default_factory=dict)
    temp_outlier_filter: dict[str, object] = Field(default_factory=dict)


class DeviceHistoryResponse(MeasurementsResponse):
    atmosphere: AtmosphereSeriesResponse


class MeteoReadingPointOut(BaseModel):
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


class MeteoReadingsResponse(BaseModel):
    points: list[MeteoReadingPointOut]
    raw_count: int
    limit: int
    bucket_seconds: int
    bucket_label: str
    aggregated: bool


class MeasurementLatestResponse(BaseModel):
    timestamp: Optional[datetime]
    timestamp_ms: Optional[int]


class ErrorEventOut(BaseModel):
    id: str
    device_id: str
    timestamp: datetime
    timestamp_ms: Optional[int]
    code: str
    severity: str
    message: str
    active: bool
    created_at: datetime


class ErrorEventsResponse(BaseModel):
    items: list[ErrorEventOut]
    total: int
    limit: int
    offset: int
