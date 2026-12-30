from __future__ import annotations

from abc import ABC, abstractmethod
from datetime import datetime
from typing import AsyncIterator, Iterable, Sequence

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


class DeviceRepository(ABC):
    @abstractmethod
    async def list(self) -> Sequence[Device]:
        raise NotImplementedError

    @abstractmethod
    async def get(self, device_id: str) -> Device | None:
        raise NotImplementedError

    @abstractmethod
    async def create(self, device_id: str, display_name: str | None = None) -> Device:
        raise NotImplementedError

    @abstractmethod
    async def touch(
        self, device_id: str, seen_at: datetime, gnss_location: GnssLocation | None = None
    ) -> Device:
        raise NotImplementedError

    @abstractmethod
    async def set_manual_location(
        self, device_id: str, latitude: float | None, longitude: float | None
    ) -> Device | None:
        raise NotImplementedError

    @abstractmethod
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
        raise NotImplementedError

    @abstractmethod
    async def get_gps_config(self, device_id: str) -> DeviceGpsConfig | None:
        raise NotImplementedError

    @abstractmethod
    async def upsert_gps_config(
        self,
        device_id: str,
        has_gps: bool | None,
        rtcm_types: list[int] | None,
        mode: str | None,
        actual_mode: str | None,
    ) -> DeviceGpsConfig:
        raise NotImplementedError

    @abstractmethod
    async def set_has_meteo(self, device_id: str, value: bool) -> None:
        raise NotImplementedError


class S3SyncRepository(ABC):
    @abstractmethod
    async def get_or_create_config(self, device_id: str) -> DeviceS3SyncConfig:
        raise NotImplementedError

    @abstractmethod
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
        raise NotImplementedError

    @abstractmethod
    async def list_due(self, now: datetime, limit: int = 100) -> Sequence[DeviceS3SyncConfig]:
        raise NotImplementedError

    @abstractmethod
    async def claim(
        self,
        device_id: str,
        owner: str,
        now: datetime,
        lease_until: datetime,
        force: bool = False,
    ) -> DeviceS3SyncConfig | None:
        raise NotImplementedError

    @abstractmethod
    async def list_object_states(self, device_id: str, bucket: str) -> Sequence[S3SyncObjectState]:
        raise NotImplementedError

    @abstractmethod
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
        raise NotImplementedError

    @abstractmethod
    async def finish_run(
        self,
        device_id: str,
        owner: str,
        finished_at: datetime,
        error: str | None,
    ) -> None:
        raise NotImplementedError

    @abstractmethod
    async def commit(self) -> None:
        raise NotImplementedError

    @abstractmethod
    async def rollback(self) -> None:
        raise NotImplementedError


class StationRepository(ABC):
    @abstractmethod
    async def list(self, limit: int, offset: int, query: str | None) -> Sequence[Station]:
        raise NotImplementedError

    @abstractmethod
    async def count(self, query: str | None) -> int:
        raise NotImplementedError

    @abstractmethod
    async def get(self, station_id: str) -> Station | None:
        raise NotImplementedError

    @abstractmethod
    async def get_by_internal_id(self, station_id: str) -> Station | None:
        raise NotImplementedError

    @abstractmethod
    async def upsert(
        self,
        station_id: str,
        name: str | None,
        lat: float | None,
        lon: float | None,
        src: str | None,
        updated_at: datetime,
    ) -> Station:
        raise NotImplementedError


class SoundingRepository(ABC):
    @abstractmethod
    async def list(
        self,
        station_id: str,
        start: datetime | None,
        end: datetime | None,
        limit: int,
        offset: int,
    ) -> Sequence[Sounding]:
        raise NotImplementedError

    @abstractmethod
    async def count(self, station_id: str, start: datetime | None, end: datetime | None) -> int:
        raise NotImplementedError

    @abstractmethod
    async def get(self, sounding_id: str) -> Sounding | None:
        raise NotImplementedError

    @abstractmethod
    async def get_many(self, sounding_ids: Iterable[str]) -> Sequence[Sounding]:
        raise NotImplementedError

    @abstractmethod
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
        raise NotImplementedError


class SoundingJobRepository(ABC):
    @abstractmethod
    async def create(
        self,
        station_id: str,
        start_at: datetime,
        end_at: datetime,
        step_hours: int,
    ) -> SoundingJob:
        raise NotImplementedError

    @abstractmethod
    async def get(self, job_id: str) -> SoundingJob | None:
        raise NotImplementedError

    @abstractmethod
    async def update_progress(
        self,
        job_id: str,
        status: str | None,
        total: int | None,
        done: int | None,
        error: str | None,
    ) -> SoundingJob:
        raise NotImplementedError


class SoundingExportJobRepository(ABC):
    @abstractmethod
    async def create(self, station_id: str, sounding_ids: list[str]) -> SoundingExportJob:
        raise NotImplementedError

    @abstractmethod
    async def get(self, job_id: str) -> SoundingExportJob | None:
        raise NotImplementedError

    @abstractmethod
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
        raise NotImplementedError


class SoundingScheduleRepository(ABC):
    @abstractmethod
    async def list(self) -> Sequence[SoundingScheduleItem]:
        raise NotImplementedError

    @abstractmethod
    async def add(self, station_id: str) -> SoundingScheduleItem:
        raise NotImplementedError

    @abstractmethod
    async def set_enabled(self, schedule_id: str, enabled: bool) -> SoundingScheduleItem:
        raise NotImplementedError

    @abstractmethod
    async def delete(self, schedule_id: str) -> None:
        raise NotImplementedError


class SoundingScheduleConfigRepository(ABC):
    @abstractmethod
    async def get(self) -> SoundingScheduleConfig:
        raise NotImplementedError

    @abstractmethod
    async def update(self, interval_hours: int | None, offset_hours: int | None) -> SoundingScheduleConfig:
        raise NotImplementedError


class GnssDataRepository(ABC):
    @abstractmethod
    async def list(self, device_id: str) -> Sequence[GnssData]:
        raise NotImplementedError

    @abstractmethod
    async def get(self, device_id: str, gnss_data_id: str) -> GnssData | None:
        raise NotImplementedError

    @abstractmethod
    async def create(
        self,
        device_id: str,
        name: str,
        description: str | None,
    ) -> GnssData:
        raise NotImplementedError

    @abstractmethod
    async def update(
        self,
        device_id: str,
        gnss_data_id: str,
        name: str | None,
        description: str | None,
        description_set: bool,
    ) -> GnssData | None:
        raise NotImplementedError

    @abstractmethod
    async def delete(self, device_id: str, gnss_data_id: str) -> bool:
        raise NotImplementedError

    @abstractmethod
    async def upsert_measurements(self, gnss_data_id: str, rows: Sequence[dict[str, object]]) -> int:
        raise NotImplementedError

    @abstractmethod
    async def refresh_stats(self, device_id: str, gnss_data_id: str) -> GnssData | None:
        raise NotImplementedError

    @abstractmethod
    async def commit(self) -> None:
        raise NotImplementedError

    @abstractmethod
    async def list_points(
        self,
        device_id: str,
        gnss_data_ids: Sequence[str],
        start: datetime,
        end: datetime,
        limit_per_dataset: int,
    ) -> dict[str, Sequence[GnssDataMeasurementPoint]]:
        raise NotImplementedError


class MeasurementRepository(ABC):
    @abstractmethod
    async def add(self, measurement: Measurement) -> None:
        raise NotImplementedError

    @abstractmethod
    async def add_many_ignore_conflicts(self, measurements: Sequence[Measurement]) -> int:
        """Insert rows not already present by canonical recovery content hash."""
        raise NotImplementedError

    @abstractmethod
    async def list(self, device_id: str, start: datetime | None, end: datetime | None, limit: int) -> Sequence[Measurement]:
        raise NotImplementedError

    @abstractmethod
    def stream_points(
        self,
        device_id: str,
        start: datetime | None,
        end: datetime | None,
        batch_size: int,
    ) -> AsyncIterator[Sequence[MeasurementPoint]]:
        raise NotImplementedError

    @abstractmethod
    async def count(self, device_id: str, start: datetime | None, end: datetime | None) -> int:
        raise NotImplementedError

    @abstractmethod
    async def bounds(self, device_id: str, start: datetime | None, end: datetime | None) -> tuple[datetime | None, datetime | None]:
        raise NotImplementedError

    @abstractmethod
    async def list_aggregated(
        self,
        device_id: str,
        start: datetime | None,
        end: datetime | None,
        bucket_seconds: int,
        limit: int,
    ) -> Sequence[MeasurementPoint]:
        raise NotImplementedError


class MeteoReadingRepository(ABC):
    @abstractmethod
    async def upsert(self, reading: MeteoReading) -> str:
        """Insert a station reading or return its content-identical row."""
        raise NotImplementedError

    @abstractmethod
    async def add_many_ignore_conflicts(self, readings: Sequence[MeteoReading]) -> int:
        """Insert rows not already present by canonical recovery content hash."""
        raise NotImplementedError

    @abstractmethod
    async def count(self, device_id: str, start: datetime | None, end: datetime | None) -> int:
        raise NotImplementedError

    @abstractmethod
    async def bounds(
        self, device_id: str, start: datetime | None, end: datetime | None
    ) -> tuple[datetime | None, datetime | None]:
        raise NotImplementedError

    @abstractmethod
    async def list(
        self, device_id: str, start: datetime | None, end: datetime | None, limit: int
    ) -> Sequence[MeteoReading]:
        raise NotImplementedError

    @abstractmethod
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
        raise NotImplementedError


class RadiometerCalibrationRepository(ABC):
    @abstractmethod
    async def create(self, calibration: RadiometerCalibration) -> RadiometerCalibration:
        raise NotImplementedError

    @abstractmethod
    async def get(self, device_id: str, calibration_id: str) -> RadiometerCalibration | None:
        raise NotImplementedError

    @abstractmethod
    async def update(self, calibration: RadiometerCalibration) -> RadiometerCalibration | None:
        raise NotImplementedError

    @abstractmethod
    async def delete(self, device_id: str, calibration_id: str) -> bool:
        raise NotImplementedError

    @abstractmethod
    async def list(self, device_id: str, limit: int, offset: int) -> Sequence[RadiometerCalibration]:
        raise NotImplementedError

    @abstractmethod
    async def count(self, device_id: str) -> int:
        raise NotImplementedError


class UserRepository(ABC):
    @abstractmethod
    async def list(self) -> Sequence[User]:
        raise NotImplementedError

    @abstractmethod
    async def count(self) -> int:
        raise NotImplementedError

    @abstractmethod
    async def get_by_username(self, username: str) -> User | None:
        raise NotImplementedError

    @abstractmethod
    async def get(self, user_id: str) -> User | None:
        raise NotImplementedError

    @abstractmethod
    async def create(self, username: str, password_hash: str) -> User:
        raise NotImplementedError

    @abstractmethod
    async def update(self, user_id: str, username: str | None, password_hash: str | None) -> User:
        raise NotImplementedError

    @abstractmethod
    async def delete(self, user_id: str) -> None:
        raise NotImplementedError


class TokenRepository(ABC):
    @abstractmethod
    async def create(self, token: str, user_id: str, expires_at: datetime) -> AccessToken:
        raise NotImplementedError

    @abstractmethod
    async def get(self, token: str) -> AccessToken | None:
        raise NotImplementedError

    @abstractmethod
    async def delete(self, token: str) -> None:
        raise NotImplementedError


class ErrorRepository(ABC):
    @abstractmethod
    async def add(self, event: ErrorEvent) -> None:
        raise NotImplementedError

    @abstractmethod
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
        raise NotImplementedError

    @abstractmethod
    async def count(
        self,
        device_id: str,
        start: datetime | None,
        end: datetime | None,
        active: bool | None,
        code: str | None,
    ) -> int:
        raise NotImplementedError
