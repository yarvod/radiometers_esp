from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone
from typing import AsyncIterator, Sequence

from sqlalchemy import and_, delete, func, or_, select, update
from sqlalchemy.dialects.postgresql import aggregate_order_by, insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.domain.entities import (
    AccessToken,
    Device,
    DeviceGpsConfig,
    DeviceS3SyncConfig,
    ErrorEvent,
    GnssData,
    GnssDataMeasurementPoint,
    GnssLocation,
    Measurement,
    MeasurementPoint,
    MeteoReading,
    RadiometerCalibration,
    S3SyncObjectState,
    Sounding,
    SoundingExportJob,
    SoundingJob,
    SoundingScheduleConfig,
    SoundingScheduleItem,
    Station,
    User,
)
from app.domain.recovery_fingerprint import measurement_recovery_hash, meteo_recovery_hash
from app.db.models import (
    AccessTokenModel,
    DeviceModel,
    DeviceGpsConfigModel,
    DeviceS3SyncConfigModel,
    DeviceS3SyncObjectModel,
    ErrorEventModel,
    GnssDataMeasurementModel,
    GnssDataModel,
    MeasurementModel,
    MeteoReadingModel,
    RadiometerCalibrationModel,
    SoundingExportJobModel,
    SoundingJobModel,
    SoundingModel,
    SoundingScheduleConfigModel,
    SoundingScheduleModel,
    StationModel,
    UserModel,
)
from app.repositories.interfaces import (
    DeviceRepository,
    ErrorRepository,
    GnssDataRepository,
    MeasurementRepository,
    MeteoReadingRepository,
    RadiometerCalibrationRepository,
    S3SyncRepository,
    SoundingJobRepository,
    SoundingExportJobRepository,
    SoundingRepository,
    SoundingScheduleConfigRepository,
    SoundingScheduleRepository,
    StationRepository,
    TokenRepository,
    UserRepository,
)


def to_device(model: DeviceModel) -> Device:
    return Device(
        id=model.id,
        display_name=model.display_name,
        created_at=model.created_at,
        last_seen_at=model.last_seen_at,
        temp_labels=list(model.temp_labels or []),
        temp_addresses=list(model.temp_addresses or []),
        temp_label_map=dict(model.temp_label_map or {}),
        temp_bindings=dict(model.temp_bindings or {}),
        atmosphere_config=dict(model.atmosphere_config or {}),
        adc_labels=dict(model.adc_labels or {}),
        has_meteo=bool(model.has_meteo),
        manual_latitude=model.manual_lat,
        manual_longitude=model.manual_lon,
        gnss_location=(
            GnssLocation(latitude=model.gps_lat, longitude=model.gps_lon, altitude_m=model.gps_alt)
            if model.gps_lat is not None and model.gps_lon is not None
            else None
        ),
    )


def to_s3_sync_config(model: DeviceS3SyncConfigModel) -> DeviceS3SyncConfig:
    return DeviceS3SyncConfig(
        device_id=model.device_id,
        enabled=bool(model.enabled),
        bucket=model.bucket,
        interval_minutes=int(model.interval_minutes),
        radiometer_prefix=model.radiometer_prefix,
        meteo_prefix=model.meteo_prefix,
        max_files_per_prefix=int(model.max_files_per_prefix),
        last_radiometer_key=model.last_radiometer_key,
        last_meteo_key=model.last_meteo_key,
        next_run_at=model.next_run_at,
        last_started_at=model.last_started_at,
        last_success_at=model.last_success_at,
        last_error=model.last_error,
        processed_files=int(model.processed_files or 0),
        inserted_measurements=int(model.inserted_measurements or 0),
        inserted_meteo_readings=int(model.inserted_meteo_readings or 0),
        lease_owner=model.lease_owner,
        lease_until=model.lease_until,
        created_at=model.created_at,
        updated_at=model.updated_at,
    )


def to_gnss_data(model: GnssDataModel) -> GnssData:
    return GnssData(
        id=model.id,
        device_id=model.device_id,
        name=model.name,
        description=model.description,
        measurement_count=int(model.measurement_count or 0),
        start_at=model.start_at,
        end_at=model.end_at,
        last_import_at=model.last_import_at,
        created_at=model.created_at,
        updated_at=model.updated_at,
    )


def to_gnss_data_measurement_point(model: GnssDataMeasurementModel) -> GnssDataMeasurementPoint:
    return GnssDataMeasurementPoint(
        measured_at=model.measured_at,
        timestamp_ms=int(model.measured_at.timestamp() * 1000) if model.measured_at else None,
        pw_mm=float(model.pw_mm),
        spw_mm=float(model.spw_mm) if model.spw_mm is not None else None,
        temperature_c=float(model.temperature_c) if model.temperature_c is not None else None,
    )


def to_device_gps_config(model: DeviceGpsConfigModel) -> DeviceGpsConfig:
    return DeviceGpsConfig(
        device_id=model.device_id,
        has_gps=bool(model.has_gps),
        rtcm_types=[int(v) for v in (model.rtcm_types or [])],
        mode=model.mode or "base_time_60",
        actual_mode=model.actual_mode,
        updated_at=model.updated_at,
        created_at=model.created_at,
    )


def to_device_gps_config_values(
    *,
    device_id: str,
    has_gps: bool,
    rtcm_types: list[int] | None,
    mode: str | None,
    actual_mode: str | None,
    updated_at: datetime | None,
    created_at: datetime | None,
) -> DeviceGpsConfig:
    created = created_at or updated_at or datetime.now(timezone.utc)
    return DeviceGpsConfig(
        device_id=device_id,
        has_gps=bool(has_gps),
        rtcm_types=[int(v) for v in (rtcm_types or [1004, 1006, 1033])],
        mode=mode or "base_time_60",
        actual_mode=actual_mode,
        updated_at=updated_at,
        created_at=created,
    )


def to_measurement(model: MeasurementModel) -> Measurement:
    return Measurement(
        id=model.id,
        device_id=model.device_id,
        timestamp=model.timestamp,
        timestamp_ms=model.timestamp_ms,
        adc1=model.adc1,
        adc2=model.adc2,
        adc3=model.adc3,
        temps=list(model.temps or []),
        bus_v=model.bus_v,
        bus_i=model.bus_i,
        bus_p=model.bus_p,
        adc1_cal=model.adc1_cal,
        adc2_cal=model.adc2_cal,
        adc3_cal=model.adc3_cal,
        gps_lat=model.gps_lat,
        gps_lon=model.gps_lon,
        gps_alt=model.gps_alt,
        gps_fix_quality=model.gps_fix_quality,
        gps_satellites=model.gps_satellites,
        gps_fix_age_ms=model.gps_fix_age_ms,
        log_use_motor=model.log_use_motor,
        log_duration=model.log_duration,
        log_filename=model.log_filename,
        meteo_reading_id=model.meteo_reading_id,
    )


def _timestamps_by_device(
    rows: Sequence[Measurement] | Sequence[MeteoReading],
) -> dict[str, set[datetime]]:
    grouped: dict[str, set[datetime]] = {}
    for row in rows:
        grouped.setdefault(row.device_id, set()).add(row.timestamp)
    return grouped


def to_point_from_measurement(model: MeasurementModel) -> MeasurementPoint:
    return MeasurementPoint(
        timestamp=model.timestamp,
        timestamp_ms=model.timestamp_ms,
        adc1=model.adc1,
        adc2=model.adc2,
        adc3=model.adc3,
        temps=list(model.temps or []),
        bus_v=model.bus_v,
        bus_i=model.bus_i,
        bus_p=model.bus_p,
        adc1_cal=model.adc1_cal,
        adc2_cal=model.adc2_cal,
        adc3_cal=model.adc3_cal,
        gps_lat=model.gps_lat,
        gps_lon=model.gps_lon,
        gps_alt=model.gps_alt,
        gps_fix_quality=model.gps_fix_quality,
        gps_satellites=model.gps_satellites,
        gps_fix_age_ms=model.gps_fix_age_ms,
    )


def to_radiometer_calibration(model: RadiometerCalibrationModel) -> RadiometerCalibration:
    return RadiometerCalibration(
        id=model.id,
        device_id=model.device_id,
        created_at=model.created_at,
        t_black_body_1=model.t_black_body_1,
        t_black_body_2=model.t_black_body_2,
        adc1_1=model.adc1_1,
        adc2_1=model.adc2_1,
        adc3_1=model.adc3_1,
        adc1_2=model.adc1_2,
        adc2_2=model.adc2_2,
        adc3_2=model.adc3_2,
        t_adc1=model.t_adc1,
        t_adc2=model.t_adc2,
        t_adc3=model.t_adc3,
        adc1_slope=model.adc1_slope,
        adc2_slope=model.adc2_slope,
        adc3_slope=model.adc3_slope,
        adc1_intercept=model.adc1_intercept,
        adc2_intercept=model.adc2_intercept,
        adc3_intercept=model.adc3_intercept,
        adc1_noise_temp=model.adc1_noise_temp,
        adc2_noise_temp=model.adc2_noise_temp,
        adc3_noise_temp=model.adc3_noise_temp,
        comment=model.comment,
    )


def to_user(model: UserModel) -> User:
    return User(
        id=model.id,
        username=model.username,
        password_hash=model.password_hash,
        created_at=model.created_at,
    )


def to_station(model: StationModel) -> Station:
    return Station(
        id=model.id,
        station_id=model.station_id,
        name=model.name,
        lat=model.lat,
        lon=model.lon,
        src=model.src,
        updated_at=model.updated_at,
        created_at=model.created_at,
    )


def to_sounding(model: SoundingModel) -> Sounding:
    return Sounding(
        id=model.id,
        station_id=model.station_id,
        sounding_time=model.sounding_time,
        station_name=model.station_name,
        columns=list(model.columns or []),
        rows=list(model.rows or []),
        units=dict(model.units or {}),
        raw_text=model.raw_text,
        row_count=model.row_count,
        fetched_at=model.fetched_at,
    )


def to_sounding_job(model: SoundingJobModel) -> SoundingJob:
    return SoundingJob(
        id=model.id,
        station_id=model.station_id,
        status=model.status,
        start_at=model.start_at,
        end_at=model.end_at,
        step_hours=model.step_hours,
        total=model.total,
        done=model.done,
        error=model.error,
        created_at=model.created_at,
        updated_at=model.updated_at,
    )


def to_sounding_export_job(model: SoundingExportJobModel) -> SoundingExportJob:
    return SoundingExportJob(
        id=model.id,
        station_id=model.station_id,
        status=model.status,
        sounding_ids=list(model.sounding_ids or []),
        total=model.total,
        done=model.done,
        error=model.error,
        file_path=model.file_path,
        file_name=model.file_name,
        created_at=model.created_at,
        updated_at=model.updated_at,
    )


def to_sounding_schedule_item(
    schedule: SoundingScheduleModel,
    station: StationModel,
) -> SoundingScheduleItem:
    return SoundingScheduleItem(
        id=schedule.id,
        station_id=schedule.station_id,
        station_code=station.station_id,
        station_name=station.name,
        enabled=schedule.enabled,
        created_at=schedule.created_at,
    )


def to_sounding_schedule_config(model: SoundingScheduleConfigModel) -> SoundingScheduleConfig:
    return SoundingScheduleConfig(
        id=model.id,
        interval_hours=model.interval_hours,
        offset_hours=model.offset_hours,
        updated_at=model.updated_at,
    )


def to_token(model: AccessTokenModel) -> AccessToken:
    return AccessToken(
        token=model.token,
        user_id=model.user_id,
        created_at=model.created_at,
        expires_at=model.expires_at,
    )


def to_error_event(model: ErrorEventModel) -> ErrorEvent:
    return ErrorEvent(
        id=model.id,
        device_id=model.device_id,
        timestamp=model.timestamp,
        timestamp_ms=model.timestamp_ms,
        code=model.code,
        severity=model.severity,
        message=model.message,
        active=model.active,
        created_at=model.created_at,
    )


class SqlDeviceRepository(DeviceRepository):
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def list(self) -> Sequence[Device]:
        result = await self._session.execute(select(DeviceModel).order_by(DeviceModel.id))
        return [to_device(row) for row in result.scalars().all()]

    async def get(self, device_id: str) -> Device | None:
        result = await self._session.execute(select(DeviceModel).where(DeviceModel.id == device_id))
        model = result.scalar_one_or_none()
        return to_device(model) if model else None

    async def create(self, device_id: str, display_name: str | None = None) -> Device:
        model = DeviceModel(
            id=device_id,
            display_name=display_name,
            temp_labels=[],
            temp_addresses=[],
            temp_label_map={},
            temp_bindings={},
            atmosphere_config={},
            adc_labels={},
        )
        self._session.add(model)
        await self._session.flush()
        return to_device(model)

    async def touch(
        self, device_id: str, seen_at: datetime, gnss_location: GnssLocation | None = None
    ) -> Device:
        result = await self._session.execute(select(DeviceModel).where(DeviceModel.id == device_id))
        model = result.scalar_one_or_none()
        if model is None:
            model = DeviceModel(
                id=device_id,
                last_seen_at=seen_at,
                temp_labels=[],
                temp_addresses=[],
                temp_label_map={},
                temp_bindings={},
                atmosphere_config={},
                adc_labels={},
            )
            self._session.add(model)
        else:
            model.last_seen_at = seen_at
        # Every message updates this row anyway, so the position needs no extra UPDATE.
        if gnss_location is not None:
            model.gps_lat = gnss_location.latitude
            model.gps_lon = gnss_location.longitude
            model.gps_alt = gnss_location.altitude_m
        await self._session.flush()
        return to_device(model)

    async def set_manual_location(
        self, device_id: str, latitude: float | None, longitude: float | None
    ) -> Device | None:
        result = await self._session.execute(select(DeviceModel).where(DeviceModel.id == device_id))
        model = result.scalar_one_or_none()
        if model is None:
            return None
        model.manual_lat = latitude
        model.manual_lon = longitude
        await self._session.flush()
        return to_device(model)

    async def update(
        self,
        device_id: str,
        display_name: str | None,
        temp_labels: list[str] | None,
        temp_addresses: list[str] | None,
        temp_label_map: dict[str, str] | None,
        temp_bindings: dict[str, str] | None,
        atmosphere_config: dict[str, object] | None,
        adc_labels: dict[str, str] | None,
    ) -> Device:
        result = await self._session.execute(select(DeviceModel).where(DeviceModel.id == device_id))
        model = result.scalar_one_or_none()
        if not model:
            model = DeviceModel(
                id=device_id,
                display_name=display_name,
                temp_labels=temp_labels or [],
                temp_addresses=temp_addresses or [],
                temp_label_map=temp_label_map or {},
                temp_bindings=temp_bindings or {},
                atmosphere_config=atmosphere_config or {},
                adc_labels=adc_labels or {},
            )
            self._session.add(model)
        else:
            if display_name is not None:
                model.display_name = display_name
            if temp_labels is not None:
                model.temp_labels = temp_labels
            if temp_addresses is not None:
                model.temp_addresses = temp_addresses
            if temp_label_map is not None:
                model.temp_label_map = temp_label_map
            if temp_bindings is not None:
                model.temp_bindings = temp_bindings
            if atmosphere_config is not None:
                model.atmosphere_config = atmosphere_config
            if adc_labels is not None:
                model.adc_labels = adc_labels
        await self._session.flush()
        return to_device(model)

    async def get_gps_config(self, device_id: str) -> DeviceGpsConfig | None:
        result = await self._session.execute(select(DeviceGpsConfigModel).where(DeviceGpsConfigModel.device_id == device_id))
        model = result.scalar_one_or_none()
        return to_device_gps_config(model) if model else None

    async def upsert_gps_config(
        self,
        device_id: str,
        has_gps: bool | None,
        rtcm_types: list[int] | None,
        mode: str | None,
        actual_mode: str | None,
    ) -> DeviceGpsConfig:
        device_result = await self._session.execute(select(DeviceModel).where(DeviceModel.id == device_id))
        device = device_result.scalar_one_or_none()
        if not device:
            self._session.add(
                DeviceModel(
                    id=device_id,
                    temp_labels=[],
                    temp_addresses=[],
                    temp_label_map={},
                    temp_bindings={},
                    atmosphere_config={},
                    adc_labels={},
                )
            )
        result = await self._session.execute(select(DeviceGpsConfigModel).where(DeviceGpsConfigModel.device_id == device_id))
        model = result.scalar_one_or_none()
        now = datetime.now(timezone.utc)
        if not model:
            model = DeviceGpsConfigModel(
                device_id=device_id,
                has_gps=bool(has_gps) if has_gps is not None else True,
                rtcm_types=rtcm_types or [1004, 1006, 1033],
                mode=mode or "base_time_60",
                actual_mode=actual_mode,
                created_at=now,
                updated_at=now,
            )
            self._session.add(model)
        else:
            if has_gps is not None:
                model.has_gps = has_gps
            if rtcm_types is not None:
                model.rtcm_types = rtcm_types
            if mode is not None:
                model.mode = mode
            if actual_mode is not None:
                model.actual_mode = actual_mode
            model.updated_at = now
        await self._session.flush()
        return to_device_gps_config_values(
            device_id=model.device_id,
            has_gps=model.has_gps,
            rtcm_types=model.rtcm_types,
            mode=model.mode,
            actual_mode=model.actual_mode,
            updated_at=model.updated_at,
            created_at=model.created_at,
        )

    async def set_has_meteo(self, device_id: str, value: bool) -> None:
        result = await self._session.execute(select(DeviceModel).where(DeviceModel.id == device_id))
        device = result.scalar_one_or_none()
        if device:
            device.has_meteo = value
            await self._session.flush()


class SqlS3SyncRepository(S3SyncRepository):
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def get_or_create_config(self, device_id: str) -> DeviceS3SyncConfig:
        model = await self._get_config_model(device_id)
        if model is None:
            await self._session.execute(
                pg_insert(DeviceModel)
                .values(
                    id=device_id,
                    temp_labels=[],
                    temp_addresses=[],
                    temp_label_map={},
                    temp_bindings={},
                    atmosphere_config={},
                    adc_labels={},
                    has_meteo=False,
                )
                .on_conflict_do_nothing(index_elements=[DeviceModel.id])
            )
            await self._session.execute(
                pg_insert(DeviceS3SyncConfigModel)
                .values(device_id=device_id, bucket=device_id)
                .on_conflict_do_nothing(index_elements=[DeviceS3SyncConfigModel.device_id])
            )
            await self._session.flush()
            model = await self._get_config_model(device_id)
            assert model is not None
        return to_s3_sync_config(model)

    async def update_config(
        self,
        device_id: str,
        enabled: bool | None,
        bucket: str | None,
        interval_minutes: int | None,
        radiometer_prefix: str | None,
        meteo_prefix: str | None,
        max_files_per_prefix: int | None,
    ) -> DeviceS3SyncConfig:
        await self.get_or_create_config(device_id)
        model = await self._get_config_model(device_id)
        assert model is not None
        if enabled is not None:
            model.enabled = enabled
        if bucket is not None:
            if model.bucket != bucket:
                model.last_radiometer_key = None
                model.last_meteo_key = None
            model.bucket = bucket
        if interval_minutes is not None:
            model.interval_minutes = interval_minutes
        if radiometer_prefix is not None:
            if model.radiometer_prefix != radiometer_prefix:
                model.last_radiometer_key = None
            model.radiometer_prefix = radiometer_prefix
        if meteo_prefix is not None:
            if model.meteo_prefix != meteo_prefix:
                model.last_meteo_key = None
            model.meteo_prefix = meteo_prefix
        if max_files_per_prefix is not None:
            model.max_files_per_prefix = max_files_per_prefix
        model.next_run_at = datetime.now(timezone.utc)
        model.updated_at = datetime.now(timezone.utc)
        await self._session.flush()
        await self._session.refresh(model)
        return to_s3_sync_config(model)

    async def list_due(self, now: datetime, limit: int = 100) -> Sequence[DeviceS3SyncConfig]:
        result = await self._session.execute(
            select(DeviceS3SyncConfigModel)
            .where(
                DeviceS3SyncConfigModel.enabled.is_(True),
                DeviceS3SyncConfigModel.next_run_at <= now,
                or_(
                    DeviceS3SyncConfigModel.lease_until.is_(None),
                    DeviceS3SyncConfigModel.lease_until < now,
                ),
            )
            .order_by(DeviceS3SyncConfigModel.next_run_at.asc(), DeviceS3SyncConfigModel.device_id.asc())
            .limit(limit)
        )
        return [to_s3_sync_config(model) for model in result.scalars().all()]

    async def claim(
        self,
        device_id: str,
        owner: str,
        now: datetime,
        lease_until: datetime,
        force: bool = False,
    ) -> DeviceS3SyncConfig | None:
        filters = [
            DeviceS3SyncConfigModel.device_id == device_id,
            or_(
                DeviceS3SyncConfigModel.lease_until.is_(None),
                DeviceS3SyncConfigModel.lease_until < now,
            ),
        ]
        if not force:
            filters.append(DeviceS3SyncConfigModel.enabled.is_(True))
        result = await self._session.execute(
            select(DeviceS3SyncConfigModel)
            .where(*filters)
            .with_for_update(skip_locked=True)
        )
        model = result.scalar_one_or_none()
        if model is None:
            return None
        model.lease_owner = owner
        model.lease_until = lease_until
        model.last_started_at = now
        model.next_run_at = now + timedelta(minutes=max(1, model.interval_minutes))
        model.last_error = None
        model.updated_at = now
        await self._session.flush()
        return to_s3_sync_config(model)

    async def list_object_states(self, device_id: str, bucket: str) -> Sequence[S3SyncObjectState]:
        result = await self._session.execute(
            select(DeviceS3SyncObjectModel).where(
                DeviceS3SyncObjectModel.device_id == device_id,
                DeviceS3SyncObjectModel.bucket == bucket,
            )
        )
        return [
            S3SyncObjectState(
                key=model.object_key,
                etag=model.etag,
                status=model.status,
                next_retry_at=model.next_retry_at,
            )
            for model in result.scalars().all()
        ]

    async def record_object_result(
        self,
        device_id: str,
        bucket: str,
        object_key: str,
        etag: str,
        kind: str,
        status: str,
        row_count: int,
        inserted_count: int,
        invalid_count: int,
        error: str | None,
        next_retry_at: datetime | None,
        last_modified: datetime | None,
        processed_at: datetime,
    ) -> None:
        insert_stmt = pg_insert(DeviceS3SyncObjectModel).values(
            id=str(uuid.uuid4()),
            device_id=device_id,
            bucket=bucket,
            object_key=object_key,
            etag=etag,
            kind=kind,
            status=status,
            row_count=row_count,
            inserted_count=inserted_count,
            invalid_count=invalid_count,
            attempt_count=1,
            last_error=error,
            next_retry_at=next_retry_at,
            last_modified=last_modified,
            processed_at=processed_at,
            updated_at=processed_at,
        )
        stmt = insert_stmt.on_conflict_do_update(
            constraint="uq_device_s3_sync_object",
            set_={
                "etag": insert_stmt.excluded.etag,
                "kind": insert_stmt.excluded.kind,
                "status": insert_stmt.excluded.status,
                "row_count": insert_stmt.excluded.row_count,
                "inserted_count": insert_stmt.excluded.inserted_count,
                "invalid_count": insert_stmt.excluded.invalid_count,
                "attempt_count": DeviceS3SyncObjectModel.attempt_count + 1,
                "last_error": insert_stmt.excluded.last_error,
                "next_retry_at": insert_stmt.excluded.next_retry_at,
                "last_modified": insert_stmt.excluded.last_modified,
                "processed_at": insert_stmt.excluded.processed_at,
                "updated_at": insert_stmt.excluded.updated_at,
            },
        )
        await self._session.execute(stmt)

        config = await self._get_config_model(device_id)
        if config is None:
            return
        if status in {"done", "ignored"}:
            if kind == "radiometer":
                config.last_radiometer_key = object_key
            else:
                config.last_meteo_key = object_key
        if status == "done":
            config.processed_files += 1
            if kind == "radiometer":
                config.inserted_measurements += inserted_count
            else:
                config.inserted_meteo_readings += inserted_count
        config.updated_at = processed_at
        await self._session.flush()

    async def finish_run(
        self,
        device_id: str,
        owner: str,
        finished_at: datetime,
        error: str | None,
    ) -> None:
        model = await self._get_config_model(device_id)
        if model is None or model.lease_owner != owner:
            return
        model.lease_owner = None
        model.lease_until = None
        model.last_error = error
        if error is None:
            model.last_success_at = finished_at
        model.updated_at = finished_at
        await self._session.flush()

    async def commit(self) -> None:
        await self._session.commit()

    async def rollback(self) -> None:
        await self._session.rollback()

    async def _get_config_model(self, device_id: str) -> DeviceS3SyncConfigModel | None:
        result = await self._session.execute(
            select(DeviceS3SyncConfigModel).where(DeviceS3SyncConfigModel.device_id == device_id)
        )
        return result.scalar_one_or_none()


class SqlGnssDataRepository(GnssDataRepository):
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def list(self, device_id: str) -> Sequence[GnssData]:
        result = await self._session.execute(
            select(GnssDataModel).where(GnssDataModel.device_id == device_id).order_by(GnssDataModel.created_at.asc())
        )
        return [to_gnss_data(model) for model in result.scalars().all()]

    async def get(self, device_id: str, gnss_data_id: str) -> GnssData | None:
        model = await self._get_model(device_id, gnss_data_id)
        return to_gnss_data(model) if model else None

    async def create(
        self,
        device_id: str,
        name: str,
        description: str | None,
    ) -> GnssData:
        model = GnssDataModel(
            device_id=device_id,
            name=name,
            description=description,
        )
        self._session.add(model)
        await self._session.flush()
        await self._session.refresh(model)
        return to_gnss_data(model)

    async def update(
        self,
        device_id: str,
        gnss_data_id: str,
        name: str | None,
        description: str | None,
        description_set: bool,
    ) -> GnssData | None:
        model = await self._get_model(device_id, gnss_data_id)
        if not model:
            return None
        if name is not None:
            model.name = name
        if description_set:
            model.description = description
        model.updated_at = datetime.now(timezone.utc)
        await self._session.flush()
        await self._session.refresh(model)
        return to_gnss_data(model)

    async def delete(self, device_id: str, gnss_data_id: str) -> bool:
        result = await self._session.execute(
            delete(GnssDataModel).where(GnssDataModel.device_id == device_id, GnssDataModel.id == gnss_data_id)
        )
        return bool(result.rowcount)

    async def upsert_measurements(self, gnss_data_id: str, rows: Sequence[dict[str, object]]) -> int:
        if not rows:
            return 0
        now = datetime.now(timezone.utc)
        values = [
            {
                "id": str(uuid.uuid4()),
                "gnss_data_id": gnss_data_id,
                "measured_at": row["measured_at"],
                "pw_mm": row["pw_mm"],
                "spw_mm": row.get("spw_mm"),
                "temperature_c": row.get("temperature_c"),
                "updated_at": now,
            }
            for row in rows
        ]
        stmt = pg_insert(GnssDataMeasurementModel).values(values)
        stmt = stmt.on_conflict_do_update(
            index_elements=[GnssDataMeasurementModel.gnss_data_id, GnssDataMeasurementModel.measured_at],
            set_={
                "pw_mm": stmt.excluded.pw_mm,
                "spw_mm": stmt.excluded.spw_mm,
                "temperature_c": stmt.excluded.temperature_c,
                "updated_at": now,
            },
        )
        result = await self._session.execute(stmt)
        return int(result.rowcount or 0)

    async def refresh_stats(self, device_id: str, gnss_data_id: str) -> GnssData | None:
        model = await self._get_model(device_id, gnss_data_id)
        if not model:
            return None
        result = await self._session.execute(
            select(
                func.count(GnssDataMeasurementModel.id),
                func.min(GnssDataMeasurementModel.measured_at),
                func.max(GnssDataMeasurementModel.measured_at),
            ).where(GnssDataMeasurementModel.gnss_data_id == gnss_data_id)
        )
        count, start_at, end_at = result.one()
        now = datetime.now(timezone.utc)
        model.measurement_count = int(count or 0)
        model.start_at = start_at
        model.end_at = end_at
        model.last_import_at = now
        model.updated_at = now
        await self._session.flush()
        await self._session.refresh(model)
        return to_gnss_data(model)

    async def commit(self) -> None:
        await self._session.commit()

    async def list_points(
        self,
        device_id: str,
        gnss_data_ids: Sequence[str],
        start: datetime,
        end: datetime,
        limit_per_dataset: int,
    ) -> dict[str, Sequence[GnssDataMeasurementPoint]]:
        if not gnss_data_ids:
            return {}
        grouped: dict[str, list[GnssDataMeasurementPoint]] = {item: [] for item in gnss_data_ids}
        for dataset_id in gnss_data_ids:
            result = await self._session.execute(
                select(GnssDataMeasurementModel)
                .join(GnssDataModel, GnssDataModel.id == GnssDataMeasurementModel.gnss_data_id)
                .where(
                    GnssDataModel.device_id == device_id,
                    GnssDataModel.id == dataset_id,
                    GnssDataMeasurementModel.measured_at >= start,
                    GnssDataMeasurementModel.measured_at <= end,
                )
                .order_by(GnssDataMeasurementModel.measured_at.asc())
                .limit(limit_per_dataset)
            )
            grouped[dataset_id] = [to_gnss_data_measurement_point(model) for model in result.scalars().all()]
        return grouped

    async def _get_model(self, device_id: str, gnss_data_id: str) -> GnssDataModel | None:
        result = await self._session.execute(
            select(GnssDataModel).where(GnssDataModel.device_id == device_id, GnssDataModel.id == gnss_data_id)
        )
        return result.scalar_one_or_none()


class SqlMeasurementRepository(MeasurementRepository):
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def add(self, measurement: Measurement) -> None:
        recovery_hash = measurement_recovery_hash(measurement)
        stmt = (
            pg_insert(MeasurementModel)
            .values(**self._values(measurement, recovery_hash))
            .on_conflict_do_nothing(
                index_elements=[MeasurementModel.device_id, MeasurementModel.recovery_hash],
            )
        )
        await self._session.execute(stmt)

    async def add_many_ignore_conflicts(self, measurements: Sequence[Measurement]) -> int:
        if not measurements:
            return 0

        unique: dict[tuple[str, str], Measurement] = {}
        for measurement in measurements:
            recovery_hash = measurement_recovery_hash(measurement)
            unique.setdefault((measurement.device_id, recovery_hash), measurement)
        existing_hashes = await self._existing_hashes(tuple(unique.values()))
        rows = [
            self._values(measurement, recovery_hash)
            for (device_id, recovery_hash), measurement in unique.items()
            if (device_id, recovery_hash) not in existing_hashes
        ]
        if not rows:
            return 0
        stmt = (
            pg_insert(MeasurementModel)
            .values(rows)
            .on_conflict_do_nothing(
                index_elements=[MeasurementModel.device_id, MeasurementModel.recovery_hash],
            )
        )
        result = await self._session.execute(stmt)
        return max(0, int(result.rowcount or 0))

    @staticmethod
    def _values(measurement: Measurement, recovery_hash: str) -> dict[str, object]:
        return {
            "id": measurement.id,
            "device_id": measurement.device_id,
            "timestamp": measurement.timestamp,
            "timestamp_ms": measurement.timestamp_ms,
            "recovery_hash": recovery_hash,
            "adc1": measurement.adc1,
            "adc2": measurement.adc2,
            "adc3": measurement.adc3,
            "temps": measurement.temps,
            "bus_v": measurement.bus_v,
            "bus_i": measurement.bus_i,
            "bus_p": measurement.bus_p,
            "adc1_cal": measurement.adc1_cal,
            "adc2_cal": measurement.adc2_cal,
            "adc3_cal": measurement.adc3_cal,
            "gps_lat": measurement.gps_lat,
            "gps_lon": measurement.gps_lon,
            "gps_alt": measurement.gps_alt,
            "gps_fix_quality": measurement.gps_fix_quality,
            "gps_satellites": measurement.gps_satellites,
            "gps_fix_age_ms": measurement.gps_fix_age_ms,
            "log_use_motor": measurement.log_use_motor,
            "log_duration": measurement.log_duration,
            "log_filename": measurement.log_filename,
            "meteo_reading_id": measurement.meteo_reading_id,
        }

    async def _existing_hashes(self, measurements: Sequence[Measurement]) -> set[tuple[str, str]]:
        filters = [
            and_(
                MeasurementModel.device_id == device_id,
                MeasurementModel.timestamp.in_(timestamps),
            )
            for device_id, timestamps in _timestamps_by_device(measurements).items()
        ]
        if not filters:
            return set()
        result = await self._session.execute(select(MeasurementModel).where(or_(*filters)))
        return {
            (
                model.device_id,
                model.recovery_hash or measurement_recovery_hash(to_measurement(model)),
            )
            for model in result.scalars().all()
        }

    async def list(self, device_id: str, start: datetime | None, end: datetime | None, limit: int) -> Sequence[Measurement]:
        query = select(MeasurementModel).where(MeasurementModel.device_id == device_id)
        if start:
            query = query.where(MeasurementModel.timestamp >= start)
        if end:
            query = query.where(MeasurementModel.timestamp <= end)
        query = query.order_by(MeasurementModel.timestamp.asc()).limit(limit)
        result = await self._session.execute(query)
        return [to_measurement(row) for row in result.scalars().all()]

    async def stream_points(
        self,
        device_id: str,
        start: datetime | None,
        end: datetime | None,
        batch_size: int,
    ) -> AsyncIterator[Sequence[MeasurementPoint]]:
        query = select(
            MeasurementModel.timestamp,
            MeasurementModel.timestamp_ms,
            MeasurementModel.adc1,
            MeasurementModel.adc2,
            MeasurementModel.adc3,
            MeasurementModel.temps,
            MeasurementModel.bus_v,
            MeasurementModel.bus_i,
            MeasurementModel.bus_p,
            MeasurementModel.adc1_cal,
            MeasurementModel.adc2_cal,
            MeasurementModel.adc3_cal,
            MeasurementModel.gps_lat,
            MeasurementModel.gps_lon,
            MeasurementModel.gps_alt,
            MeasurementModel.gps_fix_quality,
            MeasurementModel.gps_satellites,
            MeasurementModel.gps_fix_age_ms,
        ).where(MeasurementModel.device_id == device_id)
        if start:
            query = query.where(MeasurementModel.timestamp >= start)
        if end:
            query = query.where(MeasurementModel.timestamp <= end)
        query = query.order_by(MeasurementModel.timestamp.asc(), MeasurementModel.id.asc())
        result = await self._session.stream(query.execution_options(yield_per=batch_size))
        async for rows in result.partitions(batch_size):
            yield [
                MeasurementPoint(
                    timestamp=row.timestamp,
                    timestamp_ms=row.timestamp_ms,
                    adc1=float(row.adc1),
                    adc2=float(row.adc2),
                    adc3=float(row.adc3),
                    temps=[float(value) for value in (row.temps or [])],
                    bus_v=float(row.bus_v),
                    bus_i=float(row.bus_i),
                    bus_p=float(row.bus_p),
                    adc1_cal=float(row.adc1_cal) if row.adc1_cal is not None else None,
                    adc2_cal=float(row.adc2_cal) if row.adc2_cal is not None else None,
                    adc3_cal=float(row.adc3_cal) if row.adc3_cal is not None else None,
                    gps_lat=float(row.gps_lat) if row.gps_lat is not None else None,
                    gps_lon=float(row.gps_lon) if row.gps_lon is not None else None,
                    gps_alt=float(row.gps_alt) if row.gps_alt is not None else None,
                    gps_fix_quality=int(row.gps_fix_quality) if row.gps_fix_quality is not None else None,
                    gps_satellites=int(row.gps_satellites) if row.gps_satellites is not None else None,
                    gps_fix_age_ms=int(row.gps_fix_age_ms) if row.gps_fix_age_ms is not None else None,
                )
                for row in rows
            ]

    async def count(self, device_id: str, start: datetime | None, end: datetime | None) -> int:
        query = select(func.count()).select_from(MeasurementModel).where(MeasurementModel.device_id == device_id)
        if start:
            query = query.where(MeasurementModel.timestamp >= start)
        if end:
            query = query.where(MeasurementModel.timestamp <= end)
        result = await self._session.execute(query)
        return int(result.scalar_one())

    async def bounds(self, device_id: str, start: datetime | None, end: datetime | None) -> tuple[datetime | None, datetime | None]:
        query = select(func.min(MeasurementModel.timestamp), func.max(MeasurementModel.timestamp)).where(
            MeasurementModel.device_id == device_id
        )
        if start:
            query = query.where(MeasurementModel.timestamp >= start)
        if end:
            query = query.where(MeasurementModel.timestamp <= end)
        result = await self._session.execute(query)
        row = result.one()
        return row[0], row[1]

    async def list_aggregated(
        self,
        device_id: str,
        start: datetime | None,
        end: datetime | None,
        bucket_seconds: int,
        limit: int,
    ) -> Sequence[MeasurementPoint]:
        bucket = func.floor(func.extract("epoch", MeasurementModel.timestamp) / bucket_seconds) * bucket_seconds
        bucket_ts = func.to_timestamp(bucket).label("bucket_ts")
        columns = [
            bucket_ts,
            func.avg(MeasurementModel.adc1).label("adc1"),
            func.avg(MeasurementModel.adc2).label("adc2"),
            func.avg(MeasurementModel.adc3).label("adc3"),
            func.avg(MeasurementModel.bus_v).label("bus_v"),
            func.avg(MeasurementModel.bus_i).label("bus_i"),
            func.avg(MeasurementModel.bus_p).label("bus_p"),
            func.avg(MeasurementModel.adc1_cal).label("adc1_cal"),
            func.avg(MeasurementModel.adc2_cal).label("adc2_cal"),
            func.avg(MeasurementModel.adc3_cal).label("adc3_cal"),
            func.avg(MeasurementModel.gps_lat).label("gps_lat"),
            func.avg(MeasurementModel.gps_lon).label("gps_lon"),
            func.avg(MeasurementModel.gps_alt).label("gps_alt"),
            func.max(MeasurementModel.gps_fix_quality).label("gps_fix_quality"),
            func.max(MeasurementModel.gps_satellites).label("gps_satellites"),
            func.avg(MeasurementModel.gps_fix_age_ms).label("gps_fix_age_ms"),
        ]
        max_temps = 8
        for idx in range(1, max_temps + 1):
            columns.append(func.avg(MeasurementModel.temps[idx]).label(f"temp{idx}"))

        query = select(*columns).where(MeasurementModel.device_id == device_id)
        if start:
            query = query.where(MeasurementModel.timestamp >= start)
        if end:
            query = query.where(MeasurementModel.timestamp <= end)
        query = query.group_by(bucket_ts).order_by(bucket_ts.asc()).limit(limit)

        result = await self._session.execute(query)
        points: list[MeasurementPoint] = []
        for row in result:
            temps = [getattr(row, f"temp{idx}") for idx in range(1, max_temps + 1)]
            while temps and temps[-1] is None:
                temps.pop()
            timestamp = row.bucket_ts
            points.append(
                MeasurementPoint(
                    timestamp=timestamp,
                    timestamp_ms=int(timestamp.timestamp() * 1000) if timestamp else None,
                    adc1=float(row.adc1 or 0.0),
                    adc2=float(row.adc2 or 0.0),
                    adc3=float(row.adc3 or 0.0),
                    temps=[float(v) for v in temps if v is not None],
                    bus_v=float(row.bus_v or 0.0),
                    bus_i=float(row.bus_i or 0.0),
                    bus_p=float(row.bus_p or 0.0),
                    adc1_cal=float(row.adc1_cal) if row.adc1_cal is not None else None,
                    adc2_cal=float(row.adc2_cal) if row.adc2_cal is not None else None,
                    adc3_cal=float(row.adc3_cal) if row.adc3_cal is not None else None,
                    gps_lat=float(row.gps_lat) if row.gps_lat is not None else None,
                    gps_lon=float(row.gps_lon) if row.gps_lon is not None else None,
                    gps_alt=float(row.gps_alt) if row.gps_alt is not None else None,
                    gps_fix_quality=int(row.gps_fix_quality) if row.gps_fix_quality is not None else None,
                    gps_satellites=int(row.gps_satellites) if row.gps_satellites is not None else None,
                    gps_fix_age_ms=int(row.gps_fix_age_ms) if row.gps_fix_age_ms is not None else None,
                )
            )
        return points


class SqlMeteoReadingRepository(MeteoReadingRepository):
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def upsert(self, reading: MeteoReading) -> str:
        new_id = str(uuid.uuid4())
        recovery_hash = meteo_recovery_hash(reading)
        insert_stmt = pg_insert(MeteoReadingModel).values(
            id=new_id,
            device_id=reading.device_id,
            timestamp=reading.timestamp,
            timestamp_ms=reading.timestamp_ms,
            recovery_hash=recovery_hash,
            temp_c=reading.temp_c,
            humidity_pct=reading.humidity_pct,
            wind_speed_ms=reading.wind_speed_ms,
            gust_speed_ms=reading.gust_speed_ms,
            wind_dir_deg=reading.wind_dir_deg,
            pressure_hpa=reading.pressure_hpa,
            rainfall_mm=reading.rainfall_mm,
            light_lux=reading.light_lux,
            uvi=reading.uvi,
        )
        stmt = (
            insert_stmt
            .on_conflict_do_update(
                index_elements=[MeteoReadingModel.device_id, MeteoReadingModel.recovery_hash],
                set_={
                    "timestamp_ms": func.coalesce(
                        insert_stmt.excluded.timestamp_ms, MeteoReadingModel.timestamp_ms
                    ),
                    "temp_c": func.coalesce(insert_stmt.excluded.temp_c, MeteoReadingModel.temp_c),
                    "humidity_pct": func.coalesce(
                        insert_stmt.excluded.humidity_pct, MeteoReadingModel.humidity_pct
                    ),
                    "wind_speed_ms": func.coalesce(
                        insert_stmt.excluded.wind_speed_ms, MeteoReadingModel.wind_speed_ms
                    ),
                    "gust_speed_ms": func.coalesce(
                        insert_stmt.excluded.gust_speed_ms, MeteoReadingModel.gust_speed_ms
                    ),
                    "wind_dir_deg": func.coalesce(
                        insert_stmt.excluded.wind_dir_deg, MeteoReadingModel.wind_dir_deg
                    ),
                    "pressure_hpa": func.coalesce(
                        insert_stmt.excluded.pressure_hpa, MeteoReadingModel.pressure_hpa
                    ),
                    "rainfall_mm": func.coalesce(
                        insert_stmt.excluded.rainfall_mm, MeteoReadingModel.rainfall_mm
                    ),
                    "light_lux": func.coalesce(
                        insert_stmt.excluded.light_lux, MeteoReadingModel.light_lux
                    ),
                    "uvi": func.coalesce(insert_stmt.excluded.uvi, MeteoReadingModel.uvi),
                },
            )
            .returning(MeteoReadingModel.id)
        )
        result = await self._session.execute(stmt)
        return result.scalar_one()

    async def add_many_ignore_conflicts(self, readings: Sequence[MeteoReading]) -> int:
        if not readings:
            return 0
        unique: dict[tuple[str, str], MeteoReading] = {}
        for reading in readings:
            recovery_hash = meteo_recovery_hash(reading)
            unique.setdefault((reading.device_id, recovery_hash), reading)
        existing_hashes = await self._existing_hashes(tuple(unique.values()))
        rows = [
            {
                "id": str(uuid.uuid4()),
                "device_id": reading.device_id,
                "timestamp": reading.timestamp,
                "timestamp_ms": reading.timestamp_ms,
                "recovery_hash": recovery_hash,
                "temp_c": reading.temp_c,
                "humidity_pct": reading.humidity_pct,
                "wind_speed_ms": reading.wind_speed_ms,
                "gust_speed_ms": reading.gust_speed_ms,
                "wind_dir_deg": reading.wind_dir_deg,
                "pressure_hpa": reading.pressure_hpa,
                "rainfall_mm": reading.rainfall_mm,
                "light_lux": reading.light_lux,
                "uvi": reading.uvi,
            }
            for (device_id, recovery_hash), reading in unique.items()
            if (device_id, recovery_hash) not in existing_hashes
        ]
        if not rows:
            return 0
        stmt = (
            pg_insert(MeteoReadingModel)
            .values(rows)
            .on_conflict_do_nothing(
                index_elements=[MeteoReadingModel.device_id, MeteoReadingModel.recovery_hash]
            )
        )
        result = await self._session.execute(stmt)
        return max(0, int(result.rowcount or 0))

    async def _existing_hashes(self, readings: Sequence[MeteoReading]) -> set[tuple[str, str]]:
        filters = [
            and_(
                MeteoReadingModel.device_id == device_id,
                MeteoReadingModel.timestamp.in_(timestamps),
            )
            for device_id, timestamps in _timestamps_by_device(readings).items()
        ]
        if not filters:
            return set()
        result = await self._session.execute(select(MeteoReadingModel).where(or_(*filters)))
        return {
            (
                model.device_id,
                model.recovery_hash or meteo_recovery_hash(self._to_entity(model)),
            )
            for model in result.scalars().all()
        }

    def _base_query(self, device_id: str, start: datetime | None, end: datetime | None):
        filters = [MeteoReadingModel.device_id == device_id]
        if start:
            filters.append(MeteoReadingModel.timestamp >= start)
        if end:
            filters.append(MeteoReadingModel.timestamp <= end)
        return filters

    async def count(self, device_id: str, start: datetime | None, end: datetime | None) -> int:
        query = select(func.count()).select_from(MeteoReadingModel).where(*self._base_query(device_id, start, end))
        result = await self._session.execute(query)
        return int(result.scalar_one())

    async def bounds(
        self, device_id: str, start: datetime | None, end: datetime | None
    ) -> tuple[datetime | None, datetime | None]:
        query = select(func.min(MeteoReadingModel.timestamp), func.max(MeteoReadingModel.timestamp)).where(
            *self._base_query(device_id, start, end)
        )
        result = await self._session.execute(query)
        row = result.one()
        return row[0], row[1]

    async def list(
        self, device_id: str, start: datetime | None, end: datetime | None, limit: int
    ) -> Sequence[MeteoReading]:
        query = (
            select(MeteoReadingModel)
            .where(*self._base_query(device_id, start, end))
            .order_by(MeteoReadingModel.timestamp.asc())
            .limit(limit)
        )
        result = await self._session.execute(query)
        return [self._to_entity(model) for model in result.scalars().all()]

    async def list_aggregated(
        self,
        device_id: str,
        start: datetime | None,
        end: datetime | None,
        bucket_seconds: int,
        limit: int,
        origin: datetime,
        coverage_end: datetime,
    ) -> Sequence[MeteoReading]:
        origin_epoch = origin.timestamp()
        bucket = origin_epoch + func.floor(
            (func.extract("epoch", MeteoReadingModel.timestamp) - origin_epoch) / bucket_seconds
        ) * bucket_seconds
        bucket_ts = func.to_timestamp(bucket).label("bucket_ts")
        wind_radians = func.radians(MeteoReadingModel.wind_dir_deg)
        mean_direction = func.degrees(
            func.atan2(func.avg(func.sin(wind_radians)), func.avg(func.cos(wind_radians)))
        )
        wind_direction = (
            mean_direction - func.floor(mean_direction / 360.0) * 360.0
        ).label("wind_dir_deg")
        rainfall = (
            func.array_agg(
                aggregate_order_by(MeteoReadingModel.rainfall_mm, MeteoReadingModel.timestamp.desc())
            )
            .filter(MeteoReadingModel.rainfall_mm.is_not(None))[1]
            .label("rainfall_mm")
        )
        query = (
            select(
                bucket_ts,
                func.avg(MeteoReadingModel.temp_c).label("temp_c"),
                func.avg(MeteoReadingModel.humidity_pct).label("humidity_pct"),
                func.avg(MeteoReadingModel.wind_speed_ms).label("wind_speed_ms"),
                func.max(MeteoReadingModel.gust_speed_ms).label("gust_speed_ms"),
                wind_direction,
                func.avg(MeteoReadingModel.pressure_hpa).label("pressure_hpa"),
                rainfall,
                func.avg(MeteoReadingModel.light_lux).label("light_lux"),
                func.avg(MeteoReadingModel.uvi).label("uvi"),
            )
            .where(*self._base_query(device_id, start, end), MeteoReadingModel.timestamp <= coverage_end)
            .group_by(bucket_ts)
            .order_by(bucket_ts.asc())
            .limit(limit)
        )
        result = await self._session.execute(query)
        return [
            MeteoReading(
                device_id=device_id,
                timestamp=row.bucket_ts,
                timestamp_ms=int(row.bucket_ts.timestamp() * 1000),
                temp_c=float(row.temp_c) if row.temp_c is not None else None,
                humidity_pct=float(row.humidity_pct) if row.humidity_pct is not None else None,
                wind_speed_ms=float(row.wind_speed_ms) if row.wind_speed_ms is not None else None,
                gust_speed_ms=float(row.gust_speed_ms) if row.gust_speed_ms is not None else None,
                wind_dir_deg=int(round(float(row.wind_dir_deg))) % 360 if row.wind_dir_deg is not None else None,
                pressure_hpa=float(row.pressure_hpa) if row.pressure_hpa is not None else None,
                rainfall_mm=float(row.rainfall_mm) if row.rainfall_mm is not None else None,
                light_lux=float(row.light_lux) if row.light_lux is not None else None,
                uvi=float(row.uvi) if row.uvi is not None else None,
            )
            for row in result
        ]

    @staticmethod
    def _to_entity(model: MeteoReadingModel) -> MeteoReading:
        return MeteoReading(
            device_id=model.device_id,
            timestamp=model.timestamp,
            timestamp_ms=model.timestamp_ms,
            temp_c=model.temp_c,
            humidity_pct=model.humidity_pct,
            wind_speed_ms=model.wind_speed_ms,
            gust_speed_ms=model.gust_speed_ms,
            wind_dir_deg=model.wind_dir_deg,
            pressure_hpa=model.pressure_hpa,
            rainfall_mm=model.rainfall_mm,
            light_lux=model.light_lux,
            uvi=model.uvi,
        )


class SqlRadiometerCalibrationRepository(RadiometerCalibrationRepository):
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def create(self, calibration: RadiometerCalibration) -> RadiometerCalibration:
        device_result = await self._session.execute(select(DeviceModel).where(DeviceModel.id == calibration.device_id))
        if device_result.scalar_one_or_none() is None:
            self._session.add(
                DeviceModel(
                    id=calibration.device_id,
                    temp_labels=[],
                    temp_addresses=[],
                    temp_label_map={},
                    temp_bindings={},
                    atmosphere_config={},
                    adc_labels={},
                )
            )
            await self._session.flush()
        model = RadiometerCalibrationModel(
            id=calibration.id,
            device_id=calibration.device_id,
            created_at=calibration.created_at,
            t_black_body_1=calibration.t_black_body_1,
            t_black_body_2=calibration.t_black_body_2,
            adc1_1=calibration.adc1_1,
            adc2_1=calibration.adc2_1,
            adc3_1=calibration.adc3_1,
            adc1_2=calibration.adc1_2,
            adc2_2=calibration.adc2_2,
            adc3_2=calibration.adc3_2,
            t_adc1=calibration.t_adc1,
            t_adc2=calibration.t_adc2,
            t_adc3=calibration.t_adc3,
            adc1_slope=calibration.adc1_slope,
            adc2_slope=calibration.adc2_slope,
            adc3_slope=calibration.adc3_slope,
            adc1_intercept=calibration.adc1_intercept,
            adc2_intercept=calibration.adc2_intercept,
            adc3_intercept=calibration.adc3_intercept,
            adc1_noise_temp=calibration.adc1_noise_temp,
            adc2_noise_temp=calibration.adc2_noise_temp,
            adc3_noise_temp=calibration.adc3_noise_temp,
            comment=calibration.comment,
        )
        self._session.add(model)
        await self._session.flush()
        return to_radiometer_calibration(model)

    async def get(self, device_id: str, calibration_id: str) -> RadiometerCalibration | None:
        result = await self._session.execute(
            select(RadiometerCalibrationModel).where(
                RadiometerCalibrationModel.device_id == device_id,
                RadiometerCalibrationModel.id == calibration_id,
            )
        )
        model = result.scalar_one_or_none()
        return to_radiometer_calibration(model) if model else None

    async def update(self, calibration: RadiometerCalibration) -> RadiometerCalibration | None:
        result = await self._session.execute(
            select(RadiometerCalibrationModel).where(
                RadiometerCalibrationModel.device_id == calibration.device_id,
                RadiometerCalibrationModel.id == calibration.id,
            )
        )
        model = result.scalar_one_or_none()
        if model is None:
            return None
        model.t_black_body_1 = calibration.t_black_body_1
        model.t_black_body_2 = calibration.t_black_body_2
        model.adc1_1 = calibration.adc1_1
        model.adc2_1 = calibration.adc2_1
        model.adc3_1 = calibration.adc3_1
        model.adc1_2 = calibration.adc1_2
        model.adc2_2 = calibration.adc2_2
        model.adc3_2 = calibration.adc3_2
        model.t_adc1 = calibration.t_adc1
        model.t_adc2 = calibration.t_adc2
        model.t_adc3 = calibration.t_adc3
        model.adc1_slope = calibration.adc1_slope
        model.adc2_slope = calibration.adc2_slope
        model.adc3_slope = calibration.adc3_slope
        model.adc1_intercept = calibration.adc1_intercept
        model.adc2_intercept = calibration.adc2_intercept
        model.adc3_intercept = calibration.adc3_intercept
        model.adc1_noise_temp = calibration.adc1_noise_temp
        model.adc2_noise_temp = calibration.adc2_noise_temp
        model.adc3_noise_temp = calibration.adc3_noise_temp
        model.comment = calibration.comment
        await self._session.flush()
        return to_radiometer_calibration(model)

    async def delete(self, device_id: str, calibration_id: str) -> bool:
        result = await self._session.execute(
            select(RadiometerCalibrationModel).where(
                RadiometerCalibrationModel.device_id == device_id,
                RadiometerCalibrationModel.id == calibration_id,
            )
        )
        model = result.scalar_one_or_none()
        if model is None:
            return False
        await self._session.delete(model)
        await self._session.flush()
        return True

    async def list(self, device_id: str, limit: int, offset: int) -> Sequence[RadiometerCalibration]:
        query = (
            select(RadiometerCalibrationModel)
            .where(RadiometerCalibrationModel.device_id == device_id)
            .order_by(RadiometerCalibrationModel.created_at.desc())
            .offset(offset)
            .limit(limit)
        )
        result = await self._session.execute(query)
        return [to_radiometer_calibration(row) for row in result.scalars().all()]

    async def count(self, device_id: str) -> int:
        result = await self._session.execute(
            select(func.count()).select_from(RadiometerCalibrationModel).where(RadiometerCalibrationModel.device_id == device_id)
        )
        return int(result.scalar_one())


class SqlStationRepository(StationRepository):
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def list(self, limit: int, offset: int, query: str | None) -> Sequence[Station]:
        stmt = select(StationModel).order_by(StationModel.station_id.asc()).offset(offset).limit(limit)
        if query:
            pattern = f"%{query}%"
            stmt = stmt.where(or_(StationModel.station_id.ilike(pattern), StationModel.name.ilike(pattern)))
        result = await self._session.execute(stmt)
        return [to_station(row) for row in result.scalars().all()]

    async def count(self, query: str | None) -> int:
        stmt = select(func.count()).select_from(StationModel)
        if query:
            pattern = f"%{query}%"
            stmt = stmt.where(or_(StationModel.station_id.ilike(pattern), StationModel.name.ilike(pattern)))
        result = await self._session.execute(stmt)
        return int(result.scalar_one())

    async def get(self, station_id: str) -> Station | None:
        result = await self._session.execute(select(StationModel).where(StationModel.station_id == station_id))
        model = result.scalar_one_or_none()
        return to_station(model) if model else None

    async def get_by_internal_id(self, station_id: str) -> Station | None:
        result = await self._session.execute(select(StationModel).where(StationModel.id == station_id))
        model = result.scalar_one_or_none()
        return to_station(model) if model else None

    async def upsert(
        self,
        station_id: str,
        name: str | None,
        lat: float | None,
        lon: float | None,
        src: str | None,
        updated_at: datetime,
    ) -> Station:
        result = await self._session.execute(select(StationModel).where(StationModel.station_id == station_id))
        model = result.scalar_one_or_none()
        if not model:
            model = StationModel(
                station_id=station_id,
                name=name,
                lat=lat,
                lon=lon,
                src=src,
                updated_at=updated_at,
            )
            self._session.add(model)
        else:
            if name is not None:
                model.name = name
            if lat is not None:
                model.lat = lat
            if lon is not None:
                model.lon = lon
            if src is not None:
                model.src = src
            model.updated_at = updated_at
        await self._session.flush()
        await self._session.refresh(model)
        return to_station(model)


class SqlSoundingRepository(SoundingRepository):
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def list(
        self,
        station_id: str,
        start: datetime | None,
        end: datetime | None,
        limit: int,
        offset: int,
    ) -> Sequence[Sounding]:
        query = select(SoundingModel).where(SoundingModel.station_id == station_id)
        if start:
            query = query.where(SoundingModel.sounding_time >= start)
        if end:
            query = query.where(SoundingModel.sounding_time <= end)
        query = query.order_by(SoundingModel.sounding_time.desc()).offset(offset).limit(limit)
        result = await self._session.execute(query)
        return [to_sounding(row) for row in result.scalars().all()]

    async def count(self, station_id: str, start: datetime | None, end: datetime | None) -> int:
        query = select(func.count()).select_from(SoundingModel).where(SoundingModel.station_id == station_id)
        if start:
            query = query.where(SoundingModel.sounding_time >= start)
        if end:
            query = query.where(SoundingModel.sounding_time <= end)
        result = await self._session.execute(query)
        return int(result.scalar_one())

    async def get(self, sounding_id: str) -> Sounding | None:
        result = await self._session.execute(select(SoundingModel).where(SoundingModel.id == sounding_id))
        model = result.scalar_one_or_none()
        return to_sounding(model) if model else None

    async def get_many(self, sounding_ids: Sequence[str]) -> Sequence[Sounding]:
        ids = list(dict.fromkeys([sid for sid in sounding_ids if sid]))
        if not ids:
            return []
        result = await self._session.execute(select(SoundingModel).where(SoundingModel.id.in_(ids)))
        return [to_sounding(row) for row in result.scalars().all()]

    async def upsert(
        self,
        station_id: str,
        sounding_time: datetime,
        station_name: str | None,
        columns: list[str],
        rows: list[list[object]],
        units: dict[str, str],
        raw_text: str,
        row_count: int,
    ) -> Sounding:
        result = await self._session.execute(
            select(SoundingModel).where(
                SoundingModel.station_id == station_id,
                SoundingModel.sounding_time == sounding_time,
            )
        )
        model = result.scalar_one_or_none()
        if not model:
            model = SoundingModel(
                station_id=station_id,
                sounding_time=sounding_time,
                station_name=station_name,
                columns=columns,
                rows=rows,
                units=units,
                raw_text=raw_text,
                row_count=row_count,
            )
            self._session.add(model)
        else:
            model.station_name = station_name
            model.columns = columns
            model.rows = rows
            model.units = units
            model.raw_text = raw_text
            model.row_count = row_count
        await self._session.flush()
        await self._session.refresh(model)
        return to_sounding(model)


class SqlSoundingJobRepository(SoundingJobRepository):
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def create(
        self,
        station_id: str,
        start_at: datetime,
        end_at: datetime,
        step_hours: int,
    ) -> SoundingJob:
        model = SoundingJobModel(
            station_id=station_id,
            status="pending",
            start_at=start_at,
            end_at=end_at,
            step_hours=step_hours,
            total=0,
            done=0,
        )
        self._session.add(model)
        await self._session.flush()
        await self._session.refresh(model)
        return to_sounding_job(model)

    async def get(self, job_id: str) -> SoundingJob | None:
        result = await self._session.execute(select(SoundingJobModel).where(SoundingJobModel.id == job_id))
        model = result.scalar_one_or_none()
        return to_sounding_job(model) if model else None

    async def update_progress(
        self,
        job_id: str,
        status: str | None,
        total: int | None,
        done: int | None,
        error: str | None,
    ) -> SoundingJob:
        result = await self._session.execute(select(SoundingJobModel).where(SoundingJobModel.id == job_id))
        model = result.scalar_one_or_none()
        if not model:
            raise ValueError("Job not found")
        if status is not None:
            model.status = status
        if total is not None:
            model.total = total
        if done is not None:
            model.done = done
        if error is not None:
            model.error = error
        await self._session.flush()
        await self._session.refresh(model)
        await self._session.commit()
        return to_sounding_job(model)


class SqlSoundingExportJobRepository(SoundingExportJobRepository):
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def create(self, station_id: str, sounding_ids: list[str]) -> SoundingExportJob:
        model = SoundingExportJobModel(
            station_id=station_id,
            status="pending",
            sounding_ids=list(sounding_ids),
            total=0,
            done=0,
        )
        self._session.add(model)
        await self._session.flush()
        await self._session.refresh(model)
        return to_sounding_export_job(model)

    async def get(self, job_id: str) -> SoundingExportJob | None:
        result = await self._session.execute(select(SoundingExportJobModel).where(SoundingExportJobModel.id == job_id))
        model = result.scalar_one_or_none()
        return to_sounding_export_job(model) if model else None

    async def update_progress(
        self,
        job_id: str,
        status: str | None,
        total: int | None,
        done: int | None,
        error: str | None,
        file_path: str | None,
        file_name: str | None,
    ) -> SoundingExportJob:
        result = await self._session.execute(select(SoundingExportJobModel).where(SoundingExportJobModel.id == job_id))
        model = result.scalar_one_or_none()
        if not model:
            raise ValueError("Export job not found")
        if status is not None:
            model.status = status
        if total is not None:
            model.total = total
        if done is not None:
            model.done = done
        if error is not None:
            model.error = error
        if file_path is not None:
            model.file_path = file_path
        if file_name is not None:
            model.file_name = file_name
        await self._session.flush()
        await self._session.refresh(model)
        await self._session.commit()
        return to_sounding_export_job(model)


class SqlSoundingScheduleRepository(SoundingScheduleRepository):
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def list(self) -> Sequence[SoundingScheduleItem]:
        result = await self._session.execute(
            select(SoundingScheduleModel, StationModel)
            .join(StationModel, StationModel.id == SoundingScheduleModel.station_id)
            .order_by(StationModel.station_id.asc())
        )
        return [to_sounding_schedule_item(schedule, station) for schedule, station in result.all()]

    async def add(self, station_id: str) -> SoundingScheduleItem:
        result = await self._session.execute(
            select(SoundingScheduleModel).where(SoundingScheduleModel.station_id == station_id)
        )
        model = result.scalar_one_or_none()
        if not model:
            model = SoundingScheduleModel(station_id=station_id, enabled=True)
            self._session.add(model)
            await self._session.flush()
            await self._session.refresh(model)
        station = await self._session.get(StationModel, station_id)
        return to_sounding_schedule_item(model, station)

    async def set_enabled(self, schedule_id: str, enabled: bool) -> SoundingScheduleItem:
        result = await self._session.execute(select(SoundingScheduleModel).where(SoundingScheduleModel.id == schedule_id))
        model = result.scalar_one_or_none()
        if not model:
            raise ValueError("Schedule not found")
        model.enabled = enabled
        await self._session.flush()
        await self._session.refresh(model)
        station = await self._session.get(StationModel, model.station_id)
        return to_sounding_schedule_item(model, station)

    async def delete(self, schedule_id: str) -> None:
        await self._session.execute(delete(SoundingScheduleModel).where(SoundingScheduleModel.id == schedule_id))


class SqlSoundingScheduleConfigRepository(SoundingScheduleConfigRepository):
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def get(self) -> SoundingScheduleConfig:
        result = await self._session.execute(select(SoundingScheduleConfigModel).where(SoundingScheduleConfigModel.id == 1))
        model = result.scalar_one_or_none()
        if not model:
            model = SoundingScheduleConfigModel(id=1, interval_hours=3, offset_hours=2)
            self._session.add(model)
            await self._session.flush()
            await self._session.refresh(model)
        return to_sounding_schedule_config(model)

    async def update(self, interval_hours: int | None, offset_hours: int | None) -> SoundingScheduleConfig:
        result = await self._session.execute(select(SoundingScheduleConfigModel).where(SoundingScheduleConfigModel.id == 1))
        model = result.scalar_one_or_none()
        if not model:
            model = SoundingScheduleConfigModel(id=1, interval_hours=3, offset_hours=2)
            self._session.add(model)
        if interval_hours is not None:
            model.interval_hours = interval_hours
        if offset_hours is not None:
            model.offset_hours = offset_hours
        await self._session.flush()
        await self._session.refresh(model)
        return to_sounding_schedule_config(model)


class SqlErrorRepository(ErrorRepository):
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def add(self, event: ErrorEvent) -> None:
        model = ErrorEventModel(
            id=event.id,
            device_id=event.device_id,
            timestamp=event.timestamp,
            timestamp_ms=event.timestamp_ms,
            code=event.code,
            severity=event.severity,
            message=event.message,
            active=event.active,
        )
        self._session.add(model)
        await self._session.flush()

    async def list(
        self,
        device_id: str,
        start: datetime | None,
        end: datetime | None,
        active: bool | None,
        code: str | None,
        limit: int,
        offset: int,
    ) -> Sequence[ErrorEvent]:
        query = select(ErrorEventModel).where(ErrorEventModel.device_id == device_id)
        if start:
            query = query.where(ErrorEventModel.timestamp >= start)
        if end:
            query = query.where(ErrorEventModel.timestamp <= end)
        if active is not None:
            query = query.where(ErrorEventModel.active.is_(active))
        if code:
            query = query.where(ErrorEventModel.code.ilike(f"%{code}%"))
        query = query.order_by(ErrorEventModel.timestamp.desc()).offset(offset).limit(limit)
        result = await self._session.execute(query)
        return [to_error_event(row) for row in result.scalars().all()]

    async def count(
        self,
        device_id: str,
        start: datetime | None,
        end: datetime | None,
        active: bool | None,
        code: str | None,
    ) -> int:
        query = select(func.count()).select_from(ErrorEventModel).where(ErrorEventModel.device_id == device_id)
        if start:
            query = query.where(ErrorEventModel.timestamp >= start)
        if end:
            query = query.where(ErrorEventModel.timestamp <= end)
        if active is not None:
            query = query.where(ErrorEventModel.active.is_(active))
        if code:
            query = query.where(ErrorEventModel.code.ilike(f"%{code}%"))
        result = await self._session.execute(query)
        return int(result.scalar_one())


class SqlUserRepository(UserRepository):
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def list(self) -> Sequence[User]:
        result = await self._session.execute(select(UserModel).order_by(UserModel.created_at.asc()))
        return [to_user(row) for row in result.scalars().all()]

    async def count(self) -> int:
        result = await self._session.execute(select(func.count()).select_from(UserModel))
        return int(result.scalar_one())

    async def get_by_username(self, username: str) -> User | None:
        result = await self._session.execute(select(UserModel).where(UserModel.username == username))
        model = result.scalar_one_or_none()
        return to_user(model) if model else None

    async def get(self, user_id: str) -> User | None:
        result = await self._session.execute(select(UserModel).where(UserModel.id == user_id))
        model = result.scalar_one_or_none()
        return to_user(model) if model else None

    async def create(self, username: str, password_hash: str) -> User:
        model = UserModel(username=username, password_hash=password_hash)
        self._session.add(model)
        await self._session.flush()
        return to_user(model)

    async def update(self, user_id: str, username: str | None, password_hash: str | None) -> User:
        result = await self._session.execute(select(UserModel).where(UserModel.id == user_id))
        model = result.scalar_one_or_none()
        if not model:
            raise ValueError("User not found")
        if username is not None:
            model.username = username
        if password_hash is not None:
            model.password_hash = password_hash
        await self._session.flush()
        return to_user(model)

    async def delete(self, user_id: str) -> None:
        await self._session.execute(delete(UserModel).where(UserModel.id == user_id))


class SqlTokenRepository(TokenRepository):
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def create(self, token: str, user_id: str, expires_at: datetime) -> AccessToken:
        model = AccessTokenModel(token=token, user_id=user_id, expires_at=expires_at)
        self._session.add(model)
        await self._session.flush()
        return to_token(model)

    async def get(self, token: str) -> AccessToken | None:
        result = await self._session.execute(select(AccessTokenModel).where(AccessTokenModel.token == token))
        model = result.scalar_one_or_none()
        return to_token(model) if model else None

    async def delete(self, token: str) -> None:
        await self._session.execute(delete(AccessTokenModel).where(AccessTokenModel.token == token))
