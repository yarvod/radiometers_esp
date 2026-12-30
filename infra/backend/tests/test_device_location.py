import json
from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock

import pytest

from app.api.schemas import DeviceConfigOut, DeviceOut
from app.db.models import DeviceModel
from app.domain.entities import Device, GnssLocation
from app.repositories.sqlalchemy import SqlDeviceRepository
from app.services.devices import DeviceService
from app.services.measurements import MeasurementService
from app.worker import handle_measurement, handle_state, parse_gnss_location


NOW = datetime(2026, 12, 30, 12, 0, tzinfo=timezone.utc)
FIX = {"gpsPositionValid": True, "gpsLat": 55.75, "gpsLon": 37.61, "gpsAlt": 182.5}


def make_device(**overrides) -> Device:
    fields = {
        "id": "dev1",
        "display_name": None,
        "created_at": NOW,
        "last_seen_at": None,
        "temp_labels": [],
        "temp_addresses": [],
        "temp_label_map": {},
        "temp_bindings": {},
        "atmosphere_config": {},
        "adc_labels": {},
    }
    return Device(**{**fields, **overrides})


def make_session(model: DeviceModel | None) -> AsyncMock:
    session = AsyncMock()
    session.add = Mock()
    session.execute = AsyncMock(return_value=SimpleNamespace(scalar_one_or_none=lambda: model))
    return session


def make_container(session: AsyncMock):
    services = {
        DeviceService: DeviceService(SqlDeviceRepository(session)),
        MeasurementService: AsyncMock(),
    }

    class Container:
        def __call__(self):
            return self

        async def __aenter__(self):
            return self

        async def __aexit__(self, exc_type, exc, tb):
            return False

        async def get(self, service_type):
            return services[service_type]

    return Container()


def payload(**fields) -> bytes:
    return json.dumps({"timestampIso": "2026-12-30T12:00:00Z", **fields}).encode()


def test_location_is_null_without_any_position():
    device = make_device()

    assert DeviceOut.model_validate(device, from_attributes=True).location is None
    config = DeviceConfigOut.model_validate(device, from_attributes=True)
    assert config.location is None
    assert config.gnss_location is None


def test_gnss_location_is_used_without_manual_one():
    device = make_device(
        gnss_location=GnssLocation(55.75, 37.61, 182.5), atmosphere_config={"altitude_m": 900.0}
    )

    config = DeviceConfigOut.model_validate(device, from_attributes=True).model_dump()

    position = {"latitude": 55.75, "longitude": 37.61, "altitude_m": 182.5}
    assert config["location"] == {**position, "source": "gnss"}
    assert config["gnss_location"] == position


@pytest.mark.parametrize("atmosphere_config,altitude_m", [({"altitude_m": 900.0}, 900.0), ({}, None)])
def test_manual_location_wins_and_takes_altitude_from_atmosphere_config(atmosphere_config, altitude_m):
    device = make_device(
        manual_latitude=0.0,
        manual_longitude=-70.5,
        gnss_location=GnssLocation(55.75, 37.61, 182.5),
        atmosphere_config=atmosphere_config,
    )

    out = DeviceOut.model_validate(device, from_attributes=True).model_dump()
    config = DeviceConfigOut.model_validate(device, from_attributes=True).model_dump()

    manual = {"latitude": 0.0, "longitude": -70.5, "altitude_m": altitude_m, "source": "manual"}
    assert out["location"] == config["location"] == manual
    assert config["gnss_location"] == {"latitude": 55.75, "longitude": 37.61, "altitude_m": 182.5}


@pytest.mark.parametrize(
    "fields",
    [
        {},
        {"gpsPositionValid": False},
        {**FIX, "gpsPositionValid": False},
        {**FIX, "gpsLat": 0.0, "gpsLon": 0.0},
        {**FIX, "gpsLat": 90.1},
        {**FIX, "gpsLon": -180.1},
        {**FIX, "gpsLat": float("nan")},
        {**FIX, "gpsLon": float("inf")},
        {**FIX, "gpsLat": "55.75"},
        {**FIX, "gpsLon": None},
    ],
)
def test_parse_gnss_location_rejects_invalid_fix(fields):
    assert parse_gnss_location(fields) is None


def test_parse_gnss_location_keeps_fix_without_altitude():
    assert parse_gnss_location(FIX) == GnssLocation(55.75, 37.61, 182.5)
    assert parse_gnss_location({**FIX, "gpsAlt": float("nan")}) == GnssLocation(55.75, 37.61, None)


@pytest.mark.asyncio
@pytest.mark.parametrize("handler,topic", [(handle_measurement, "dev1/measure"), (handle_state, "dev1/state")])
async def test_worker_stores_position_in_the_last_seen_update(handler, topic):
    model = DeviceModel(id="dev1", manual_lat=10.0, manual_lon=20.0)
    session = make_session(model)
    container = make_container(session)

    await handler(topic, payload(**FIX), container)

    assert (model.gps_lat, model.gps_lon, model.gps_alt) == (55.75, 37.61, 182.5)
    assert (model.manual_lat, model.manual_lon) == (10.0, 20.0)
    assert model.last_seen_at is not None
    session.flush.assert_awaited_once()

    # A repeated or an invalid fix keeps the position and costs no extra write.
    await handler(topic, payload(**FIX), container)
    await handler(topic, payload(gpsPositionValid=False), container)
    await handler(topic, payload(**{**FIX, "gpsLat": 0, "gpsLon": 0}), container)

    assert (model.gps_lat, model.gps_lon, model.gps_alt) == (55.75, 37.61, 182.5)
    assert session.flush.await_count == 4


@pytest.mark.asyncio
async def test_worker_stores_position_of_a_new_device():
    session = make_session(None)

    await handle_state("dev1/state", payload(**FIX), make_container(session))

    model = session.add.call_args.args[0]
    assert (model.id, model.gps_lat, model.gps_lon, model.gps_alt) == ("dev1", 55.75, 37.61, 182.5)
