from __future__ import annotations

from typing import AsyncIterator

from dishka import Provider, Scope, provide
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

from app.core.config import Settings
from app.clients.s3 import MinioObjectStore, S3ObjectStore
from app.db.session import create_engine, create_session_factory
from arq.connections import ArqRedis, RedisSettings, create_pool

from app.repositories.interfaces import (
    DeviceRepository,
    ErrorRepository,
    GnssDataRepository,
    MeasurementRepository,
    MeteoReadingRepository,
    RadiometerCalibrationRepository,
    S3SyncRepository,
    SoundingExportJobRepository,
    SoundingJobRepository,
    SoundingRepository,
    SoundingScheduleConfigRepository,
    SoundingScheduleRepository,
    StationRepository,
    TokenRepository,
    UserRepository,
)
from app.repositories.sqlalchemy import (
    SqlDeviceRepository,
    SqlErrorRepository,
    SqlGnssDataRepository,
    SqlMeasurementRepository,
    SqlMeteoReadingRepository,
    SqlRadiometerCalibrationRepository,
    SqlS3SyncRepository,
    SqlSoundingExportJobRepository,
    SqlSoundingJobRepository,
    SqlSoundingRepository,
    SqlSoundingScheduleConfigRepository,
    SqlSoundingScheduleRepository,
    SqlStationRepository,
    SqlTokenRepository,
    SqlUserRepository,
)
from app.services.auth import AuthService
from app.services.atmosphere import AtmosphereService
from app.services.calibrations import RadiometerCalibrationService
from app.services.daily_context import DailyContextCache
from app.services.devices import DeviceService
from app.services.errors import ErrorService
from app.services.gnss_data import GnssDataService
from app.services.measurements import MeasurementService
from app.services.meteo_readings import MeteoReadingService
from app.services.s3_sync import S3SyncService
from app.services.soundings import SoundingService
from app.services.stations import StationService
from app.services.users import UserService


class AppProvider(Provider):
    @provide(scope=Scope.APP)
    def provide_settings(self) -> Settings:
        return Settings()

    @provide(scope=Scope.APP)
    def provide_engine(self, settings: Settings) -> AsyncEngine:
        return create_engine(settings)

    @provide(scope=Scope.APP)
    def provide_session_factory(self, engine: AsyncEngine) -> async_sessionmaker[AsyncSession]:
        return create_session_factory(engine)

    @provide(scope=Scope.APP)
    def provide_daily_context(self) -> DailyContextCache:
        return DailyContextCache()

    @provide(scope=Scope.APP)
    def provide_s3_object_store(self, settings: Settings) -> S3ObjectStore:
        return MinioObjectStore(settings)

    @provide(scope=Scope.APP)
    async def provide_redis(self, settings: Settings) -> AsyncIterator[ArqRedis]:
        pool = await create_pool(RedisSettings.from_dsn(settings.redis_url))
        try:
            yield pool
        finally:
            await pool.close()

    @provide(scope=Scope.REQUEST)
    async def provide_session(
        self, session_factory: async_sessionmaker[AsyncSession]
    ) -> AsyncIterator[AsyncSession]:
        async with session_factory() as session:
            try:
                yield session
                await session.commit()
            except Exception:
                await session.rollback()
                raise

    @provide(scope=Scope.REQUEST)
    def provide_device_repo(self, session: AsyncSession) -> DeviceRepository:
        return SqlDeviceRepository(session)

    @provide(scope=Scope.REQUEST)
    def provide_measurement_repo(self, session: AsyncSession) -> MeasurementRepository:
        return SqlMeasurementRepository(session)

    @provide(scope=Scope.REQUEST)
    def provide_meteo_reading_repo(self, session: AsyncSession) -> MeteoReadingRepository:
        return SqlMeteoReadingRepository(session)

    @provide(scope=Scope.REQUEST)
    def provide_s3_sync_repo(self, session: AsyncSession) -> S3SyncRepository:
        return SqlS3SyncRepository(session)

    @provide(scope=Scope.REQUEST)
    def provide_gnss_data_repo(self, session: AsyncSession) -> GnssDataRepository:
        return SqlGnssDataRepository(session)

    @provide(scope=Scope.REQUEST)
    def provide_radiometer_calibration_repo(self, session: AsyncSession) -> RadiometerCalibrationRepository:
        return SqlRadiometerCalibrationRepository(session)

    @provide(scope=Scope.REQUEST)
    def provide_station_repo(self, session: AsyncSession) -> StationRepository:
        return SqlStationRepository(session)

    @provide(scope=Scope.REQUEST)
    def provide_sounding_repo(self, session: AsyncSession) -> SoundingRepository:
        return SqlSoundingRepository(session)

    @provide(scope=Scope.REQUEST)
    def provide_sounding_job_repo(self, session: AsyncSession) -> SoundingJobRepository:
        return SqlSoundingJobRepository(session)

    @provide(scope=Scope.REQUEST)
    def provide_sounding_export_job_repo(self, session: AsyncSession) -> SoundingExportJobRepository:
        return SqlSoundingExportJobRepository(session)

    @provide(scope=Scope.REQUEST)
    def provide_sounding_schedule_repo(self, session: AsyncSession) -> SoundingScheduleRepository:
        return SqlSoundingScheduleRepository(session)

    @provide(scope=Scope.REQUEST)
    def provide_sounding_schedule_config_repo(self, session: AsyncSession) -> SoundingScheduleConfigRepository:
        return SqlSoundingScheduleConfigRepository(session)

    @provide(scope=Scope.REQUEST)
    def provide_error_repo(self, session: AsyncSession) -> ErrorRepository:
        return SqlErrorRepository(session)

    @provide(scope=Scope.REQUEST)
    def provide_user_repo(self, session: AsyncSession) -> UserRepository:
        return SqlUserRepository(session)

    @provide(scope=Scope.REQUEST)
    def provide_token_repo(self, session: AsyncSession) -> TokenRepository:
        return SqlTokenRepository(session)

    @provide(scope=Scope.REQUEST)
    def provide_auth_service(self, users: UserRepository, tokens: TokenRepository, settings: Settings) -> AuthService:
        return AuthService(users, tokens, settings)

    @provide(scope=Scope.REQUEST)
    def provide_device_service(self, devices: DeviceRepository) -> DeviceService:
        return DeviceService(devices)

    @provide(scope=Scope.REQUEST)
    def provide_measurement_service(
        self, measurements: MeasurementRepository, meteo_readings: MeteoReadingRepository
    ) -> MeasurementService:
        return MeasurementService(measurements, meteo_readings)

    @provide(scope=Scope.REQUEST)
    def provide_meteo_reading_service(self, meteo_readings: MeteoReadingRepository) -> MeteoReadingService:
        return MeteoReadingService(meteo_readings)

    @provide(scope=Scope.REQUEST)
    def provide_s3_sync_service(
        self,
        repository: S3SyncRepository,
        measurements: MeasurementRepository,
        meteo_readings: MeteoReadingRepository,
        devices: DeviceRepository,
        object_store: S3ObjectStore,
        redis: ArqRedis,
    ) -> S3SyncService:
        return S3SyncService(repository, measurements, meteo_readings, devices, object_store, redis)

    @provide(scope=Scope.REQUEST)
    def provide_gnss_data_service(self, gnss_data: GnssDataRepository) -> GnssDataService:
        return GnssDataService(gnss_data)

    @provide(scope=Scope.REQUEST)
    def provide_radiometer_calibration_service(
        self, calibrations: RadiometerCalibrationRepository
    ) -> RadiometerCalibrationService:
        return RadiometerCalibrationService(calibrations)

    @provide(scope=Scope.REQUEST)
    def provide_station_service(self, stations: StationRepository, settings: Settings) -> StationService:
        return StationService(stations, settings)

    @provide(scope=Scope.REQUEST)
    def provide_sounding_service(
        self,
        soundings: SoundingRepository,
        jobs: SoundingJobRepository,
        export_jobs: SoundingExportJobRepository,
        schedules: SoundingScheduleRepository,
        schedule_config: SoundingScheduleConfigRepository,
        stations: StationRepository,
        settings: Settings,
        redis: ArqRedis,
    ) -> SoundingService:
        return SoundingService(soundings, jobs, export_jobs, schedules, schedule_config, stations, settings, redis)

    @provide(scope=Scope.REQUEST)
    def provide_atmosphere_service(
        self,
        devices: DeviceRepository,
        stations: StationRepository,
        soundings: SoundingRepository,
        measurements: MeasurementService,
        calibrations: RadiometerCalibrationRepository,
        gnss_data: GnssDataRepository,
        daily_context: DailyContextCache,
    ) -> AtmosphereService:
        return AtmosphereService(
            devices, stations, soundings, measurements, calibrations, gnss_data, daily_context
        )

    @provide(scope=Scope.REQUEST)
    def provide_error_service(self, errors: ErrorRepository) -> ErrorService:
        return ErrorService(errors)

    @provide(scope=Scope.REQUEST)
    def provide_user_service(self, users: UserRepository) -> UserService:
        return UserService(users)
