import json
from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException, Query, status
from dishka.integrations.fastapi import FromDishka, inject

from app.api.deps import get_current_user
from app.api.schemas import (
    AtmosphereEffectiveTemperaturePointOut,
    AtmosphereMeasurementPointOut,
    AtmosphereSeriesResponse,
    DeviceConfigOut,
    DeviceCreateRequest,
    DeviceGpsConfigOut,
    DeviceGpsConfigUpdateRequest,
    DeviceHistoryResponse,
    DeviceLocationUpdateRequest,
    DeviceOut,
    DeviceS3SyncConfigOut,
    DeviceS3SyncConfigUpdateRequest,
    DeviceS3SyncRunResponse,
    DeviceUpdateRequest,
    ErrorEventOut,
    ErrorEventsResponse,
    MeasurementPointOut,
    RadiometerCalibrationCreateRequest,
    RadiometerCalibrationOut,
    RadiometerCalibrationUpdateRequest,
    RadiometerCalibrationsResponse,
)
from app.domain.entities import User
from app.services.atmosphere import AtmosphereSeries, AtmosphereService
from app.services.calibrations import CalibrationError, RadiometerCalibrationService
from app.services.devices import DeviceService
from app.services.errors import ErrorService
from app.services.s3_sync import S3SyncService
from app.services.temp_outliers import TemperatureOutlierFilterConfig

router = APIRouter(prefix="/devices", tags=["devices"])


def s3_sync_response(config) -> DeviceS3SyncConfigOut:
    now = datetime.now(config.next_run_at.tzinfo) if config.next_run_at.tzinfo else datetime.now()
    return DeviceS3SyncConfigOut(
        **{
            field: getattr(config, field)
            for field in DeviceS3SyncConfigOut.model_fields
            if field != "running"
        },
        running=bool(config.lease_until and config.lease_until > now),
    )


def parse_datetime(value: str | None) -> datetime | None:
    if not value:
        return None
    raw = value.strip()
    if raw.endswith("Z"):
        raw = raw[:-1] + "+00:00"
    return datetime.fromisoformat(raw)


def atmosphere_response(series: AtmosphereSeries) -> AtmosphereSeriesResponse:
    return AtmosphereSeriesResponse(
        config=series.config,
        station_labels=series.station_labels,
        adc_labels=series.adc_labels,
        t_eff_points=[
            AtmosphereEffectiveTemperaturePointOut.model_validate(item, from_attributes=True)
            for item in series.t_eff_points
        ],
        measurement_points=[
            AtmosphereMeasurementPointOut.model_validate(item, from_attributes=True)
            for item in series.measurement_points
        ],
        raw_count=series.raw_count,
        bucket_seconds=series.bucket_seconds,
        bucket_label=series.bucket_label,
        aggregated=series.aggregated,
        temp_outlier_filter=series.temp_outlier_filter,
        correction=series.correction,
    )


def sanitize_rtcm_types(values: list[int] | None) -> list[int] | None:
    if values is None:
        return None
    out: list[int] = []
    for value in values:
        try:
            type_id = int(value)
        except (TypeError, ValueError):
            continue
        if 0 < type_id <= 4095 and type_id not in out:
            out.append(type_id)
    return out


def parse_coefficients(value: str | None) -> dict[str, object] | None:
    if not value:
        return None
    try:
        parsed = json.loads(value)
    except json.JSONDecodeError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid coefficients JSON") from exc
    if not isinstance(parsed, dict):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid coefficients payload")
    return parsed


@router.get("", response_model=list[DeviceOut])
@inject
async def list_devices(
    devices: FromDishka[DeviceService],
    current_user: User = Depends(get_current_user),
):
    result = await devices.list_devices()
    return [DeviceOut.model_validate(device, from_attributes=True) for device in result]


@router.post("", response_model=DeviceOut)
@inject
async def create_device(
    payload: DeviceCreateRequest,
    devices: FromDishka[DeviceService],
    current_user: User = Depends(get_current_user),
):
    device = await devices.create_device(payload.id, payload.display_name)
    return DeviceOut.model_validate(device, from_attributes=True)


@router.patch("/{device_id}", response_model=DeviceConfigOut)
@inject
async def update_device(
    device_id: str,
    payload: DeviceUpdateRequest,
    devices: FromDishka[DeviceService],
    current_user: User = Depends(get_current_user),
):
    device = await devices.update_device(
        device_id,
        payload.display_name,
        payload.temp_labels,
        payload.temp_addresses,
        payload.temp_label_map,
        payload.temp_bindings,
        payload.atmosphere_config,
        payload.adc_labels,
    )
    return DeviceConfigOut.model_validate(device, from_attributes=True)


@router.get("/{device_id}", response_model=DeviceConfigOut)
@inject
async def get_device(
    device_id: str,
    devices: FromDishka[DeviceService],
    current_user: User = Depends(get_current_user),
):
    device = await devices.get_device(device_id)
    if not device:
        device = await devices.create_device(device_id)
    return DeviceConfigOut.model_validate(device, from_attributes=True)


@router.put("/{device_id}/location", response_model=DeviceConfigOut)
@inject
async def update_device_location(
    device_id: str,
    payload: DeviceLocationUpdateRequest,
    devices: FromDishka[DeviceService],
    current_user: User = Depends(get_current_user),
):
    device = await devices.set_manual_location(device_id, payload.latitude, payload.longitude)
    if device is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="device not found")
    return DeviceConfigOut.model_validate(device, from_attributes=True)


@router.get("/{device_id}/s3-sync", response_model=DeviceS3SyncConfigOut)
@inject
async def get_device_s3_sync(
    device_id: str,
    s3_sync: FromDishka[S3SyncService],
    current_user: User = Depends(get_current_user),
):
    return s3_sync_response(await s3_sync.get_config(device_id))


@router.patch("/{device_id}/s3-sync", response_model=DeviceS3SyncConfigOut)
@inject
async def update_device_s3_sync(
    device_id: str,
    payload: DeviceS3SyncConfigUpdateRequest,
    s3_sync: FromDishka[S3SyncService],
    current_user: User = Depends(get_current_user),
):
    try:
        config = await s3_sync.update_config(
            device_id=device_id,
            enabled=payload.enabled,
            bucket=payload.bucket,
            interval_minutes=payload.interval_minutes,
            radiometer_prefix=payload.radiometer_prefix,
            meteo_prefix=payload.meteo_prefix,
            max_files_per_prefix=payload.max_files_per_prefix,
        )
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    return s3_sync_response(config)


@router.post("/{device_id}/s3-sync/run", response_model=DeviceS3SyncRunResponse, status_code=status.HTTP_202_ACCEPTED)
@inject
async def run_device_s3_sync(
    device_id: str,
    s3_sync: FromDishka[S3SyncService],
    current_user: User = Depends(get_current_user),
):
    return DeviceS3SyncRunResponse(queued=await s3_sync.enqueue_now(device_id))


@router.get("/{device_id}/atmosphere/coefficients")
@inject
async def get_device_atmosphere_coefficients(
    device_id: str,
    atmosphere: FromDishka[AtmosphereService],
    at: str | None = Query(default=None),
    coefficients: str | None = Query(default=None),
    current_user: User = Depends(get_current_user),
):
    return await atmosphere.coefficient_defaults(
        device_id=device_id,
        timestamp=parse_datetime(at),
        coefficient_config=parse_coefficients(coefficients),
    )


@router.get("/{device_id}/atmosphere", response_model=AtmosphereSeriesResponse)
@inject
async def get_device_atmosphere(
    device_id: str,
    atmosphere: FromDishka[AtmosphereService],
    start: str | None = Query(None, alias="from"),
    end: str | None = Query(None, alias="to"),
    limit: int = Query(default=2000, ge=1, le=10000),
    bucket_seconds: int | None = Query(default=None, ge=0, le=86400),
    tau_station_id: str | None = Query(default=None),
    average: bool = Query(default=False),
    coefficients: str | None = Query(default=None),
    temp_outlier_filter: bool = Query(False),
    temp_outlier_window: int = Query(9, ge=3, le=501),
    temp_outlier_threshold: float = Query(3.5, gt=0, le=100),
    temp_outlier_min_count: int = Query(5, ge=1, le=500),
    current_user: User = Depends(get_current_user),
):
    series = await atmosphere.build_series(
        device_id=device_id,
        start=parse_datetime(start),
        end=parse_datetime(end),
        limit=limit,
        bucket_seconds=bucket_seconds if bucket_seconds and bucket_seconds > 0 else None,
        tau_station_id=tau_station_id,
        average=average,
        coefficient_config=parse_coefficients(coefficients),
        temp_outlier_filter=TemperatureOutlierFilterConfig(
            enabled=temp_outlier_filter,
            window=temp_outlier_window,
            threshold=temp_outlier_threshold,
            min_count=temp_outlier_min_count,
        ),
    )
    return atmosphere_response(series)


@router.get("/{device_id}/history", response_model=DeviceHistoryResponse)
@inject
async def get_device_history(
    device_id: str,
    atmosphere: FromDishka[AtmosphereService],
    start: str | None = Query(None, alias="from"),
    end: str | None = Query(None, alias="to"),
    limit: int = Query(default=2000, ge=1, le=10000),
    bucket_seconds: int | None = Query(default=None, ge=0, le=86400),
    tau_station_id: str | None = Query(default=None),
    average: bool = Query(default=False),
    coefficients: str | None = Query(default=None),
    temp_outlier_filter: bool = Query(False),
    temp_outlier_window: int = Query(9, ge=3, le=501),
    temp_outlier_threshold: float = Query(3.5, gt=0, le=100),
    temp_outlier_min_count: int = Query(5, ge=1, le=500),
    current_user: User = Depends(get_current_user),
):
    series = await atmosphere.build_series(
        device_id=device_id,
        start=parse_datetime(start),
        end=parse_datetime(end),
        limit=limit,
        bucket_seconds=bucket_seconds if bucket_seconds and bucket_seconds > 0 else None,
        tau_station_id=tau_station_id,
        average=average,
        coefficient_config=parse_coefficients(coefficients),
        temp_outlier_filter=TemperatureOutlierFilterConfig(
            enabled=temp_outlier_filter,
            window=temp_outlier_window,
            threshold=temp_outlier_threshold,
            min_count=temp_outlier_min_count,
        ),
    )
    return DeviceHistoryResponse(
        points=[
            MeasurementPointOut.model_validate(item, from_attributes=True)
            for item in series.source_points
        ],
        raw_count=series.raw_count,
        limit=limit,
        bucket_seconds=series.bucket_seconds,
        bucket_label=series.bucket_label,
        aggregated=series.aggregated,
        temp_labels=series.temp_labels,
        adc_labels=series.adc_labels,
        temp_addresses=series.temp_addresses,
        temp_label_map=series.temp_label_map,
        temp_bindings=series.temp_bindings,
        brightness_temp_labels=series.brightness_temp_labels,
        temp_outlier_filter=series.temp_outlier_filter,
        atmosphere=atmosphere_response(series),
    )


@router.get("/{device_id}/gps", response_model=DeviceGpsConfigOut)
@inject
async def get_device_gps(
    device_id: str,
    devices: FromDishka[DeviceService],
    current_user: User = Depends(get_current_user),
):
    config = await devices.get_gps_config(device_id)
    if not config:
        config = await devices.upsert_gps_config(
            device_id=device_id,
            has_gps=False,
            rtcm_types=[1004, 1006, 1033],
            mode="base_time_60",
            actual_mode=None,
        )
    return DeviceGpsConfigOut.model_validate(config, from_attributes=True)


@router.patch("/{device_id}/gps", response_model=DeviceGpsConfigOut)
@inject
async def update_device_gps(
    device_id: str,
    payload: DeviceGpsConfigUpdateRequest,
    devices: FromDishka[DeviceService],
    current_user: User = Depends(get_current_user),
):
    rtcm_types = sanitize_rtcm_types(payload.rtcm_types)
    if payload.rtcm_types is not None and not rtcm_types:
        rtcm_types = [1004, 1006, 1033]
    mode = payload.mode
    if mode is not None and mode not in {"keep", "base_time_60", "base", "rover_uav", "rover"}:
        mode = "base_time_60"
    config = await devices.upsert_gps_config(
        device_id=device_id,
        has_gps=payload.has_gps,
        rtcm_types=rtcm_types,
        mode=mode,
        actual_mode=payload.actual_mode,
    )
    return DeviceGpsConfigOut.model_validate(config, from_attributes=True)


@router.get("/{device_id}/calibrations", response_model=RadiometerCalibrationsResponse)
@inject
async def list_radiometer_calibrations(
    device_id: str,
    calibrations: FromDishka[RadiometerCalibrationService],
    limit: int = Query(default=20, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    current_user: User = Depends(get_current_user),
):
    items, total = await calibrations.list(device_id=device_id, limit=limit, offset=offset)
    return RadiometerCalibrationsResponse(
        items=[RadiometerCalibrationOut.model_validate(item, from_attributes=True) for item in items],
        total=total,
        limit=limit,
        offset=offset,
    )


@router.post("/{device_id}/calibrations", response_model=RadiometerCalibrationOut, status_code=status.HTTP_201_CREATED)
@inject
async def create_radiometer_calibration(
    device_id: str,
    payload: RadiometerCalibrationCreateRequest,
    calibrations: FromDishka[RadiometerCalibrationService],
    current_user: User = Depends(get_current_user),
):
    try:
        calibration = await calibrations.create(
            device_id=device_id,
            t_black_body_1=payload.t_black_body_1,
            t_black_body_2=payload.t_black_body_2,
            adc1_1=payload.adc1_1,
            adc2_1=payload.adc2_1,
            adc3_1=payload.adc3_1,
            adc1_2=payload.adc1_2,
            adc2_2=payload.adc2_2,
            adc3_2=payload.adc3_2,
            t_adc1=payload.t_adc1,
            t_adc2=payload.t_adc2,
            t_adc3=payload.t_adc3,
            comment=payload.comment,
        )
    except CalibrationError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    return RadiometerCalibrationOut.model_validate(calibration, from_attributes=True)


@router.patch("/{device_id}/calibrations/{calibration_id}", response_model=RadiometerCalibrationOut)
@inject
async def update_radiometer_calibration(
    device_id: str,
    calibration_id: str,
    payload: RadiometerCalibrationUpdateRequest,
    calibrations: FromDishka[RadiometerCalibrationService],
    current_user: User = Depends(get_current_user),
):
    try:
        calibration = await calibrations.update(
            device_id=device_id,
            calibration_id=calibration_id,
            t_black_body_1=payload.t_black_body_1,
            t_black_body_2=payload.t_black_body_2,
            adc1_1=payload.adc1_1,
            adc2_1=payload.adc2_1,
            adc3_1=payload.adc3_1,
            adc1_2=payload.adc1_2,
            adc2_2=payload.adc2_2,
            adc3_2=payload.adc3_2,
            t_adc1=payload.t_adc1,
            t_adc2=payload.t_adc2,
            t_adc3=payload.t_adc3,
            comment=payload.comment,
        )
    except CalibrationError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    if calibration is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="calibration not found")
    return RadiometerCalibrationOut.model_validate(calibration, from_attributes=True)


@router.delete("/{device_id}/calibrations/{calibration_id}", status_code=status.HTTP_204_NO_CONTENT)
@inject
async def delete_radiometer_calibration(
    device_id: str,
    calibration_id: str,
    calibrations: FromDishka[RadiometerCalibrationService],
    current_user: User = Depends(get_current_user),
):
    deleted = await calibrations.delete(device_id=device_id, calibration_id=calibration_id)
    if not deleted:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="calibration not found")
    return None


@router.get("/{device_id}/errors", response_model=ErrorEventsResponse)
@inject
async def list_device_errors(
    device_id: str,
    errors: FromDishka[ErrorService],
    start: datetime | None = Query(default=None, alias="from"),
    end: datetime | None = Query(default=None, alias="to"),
    status: str | None = Query(default=None),
    active: bool | None = Query(default=None),
    name: str | None = Query(default=None),
    limit: int = Query(default=200, ge=1, le=5000),
    offset: int = Query(default=0, ge=0),
    current_user: User = Depends(get_current_user),
):
    status_normalized = status.lower().strip() if status else None
    active_filter = active
    if status_normalized:
        if status_normalized in {"active", "open", "on"}:
            active_filter = True
        elif status_normalized in {"cleared", "closed", "off"}:
            active_filter = False
    name_filter = name.strip() if name else None
    total = await errors.count(
        device_id=device_id,
        start=start,
        end=end,
        active=active_filter,
        code=name_filter,
    )
    events = await errors.list(
        device_id=device_id,
        start=start,
        end=end,
        active=active_filter,
        code=name_filter,
        limit=limit,
        offset=offset,
    )
    return ErrorEventsResponse(
        items=[ErrorEventOut.model_validate(event, from_attributes=True) for event in events],
        total=total,
        limit=limit,
        offset=offset,
    )
