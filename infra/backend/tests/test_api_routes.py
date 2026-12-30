from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
from dishka import Provider, Scope, make_async_container
from dishka.integrations.fastapi import setup_dishka
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.api.routes import devices_router, mqtt_router
from app.core.config import Settings
from app.db.models import DeviceModel
from app.domain.entities import User
from app.main import create_app
from app.repositories.sqlalchemy import SqlDeviceRepository
from app.services.auth import AuthService
from app.services.devices import DeviceService


NOW = datetime(2026, 12, 30, 12, 0, tzinfo=timezone.utc)
AUTH = {"Authorization": "Bearer token"}
LOCATION_URL = "/api/devices/dev1/location"


def make_client(device: DeviceModel | None = None, **settings) -> TestClient:
    user = User(id="u1", username="admin", password_hash="", created_at=NOW)
    auth = AsyncMock()
    auth.authenticate.side_effect = lambda token: user if token == "token" else None
    session = AsyncMock()
    session.execute.return_value = SimpleNamespace(scalar_one_or_none=lambda: device)

    provider = Provider(scope=Scope.REQUEST)
    provider.provide(lambda: Settings(**settings), provides=Settings)
    provider.provide(lambda: auth, provides=AuthService)
    provider.provide(lambda: DeviceService(SqlDeviceRepository(session)), provides=DeviceService)

    app = FastAPI()
    app.include_router(devices_router, prefix="/api")
    app.include_router(mqtt_router, prefix="/api")
    setup_dishka(make_async_container(provider), app)
    return TestClient(app)


def make_model() -> DeviceModel:
    return DeviceModel(
        id="dev1",
        created_at=NOW,
        gps_lat=55.75,
        gps_lon=37.61,
        gps_alt=182.5,
        atmosphere_config={"altitude_m": 900.0},
    )


def test_new_routes_are_registered():
    paths = create_app().openapi()["paths"]
    assert "put" in paths["/api/devices/{device_id}/location"]
    assert "get" in paths["/api/mqtt/credentials"]


def test_manual_location_is_set_and_cleared():
    model = make_model()
    client = make_client(model)
    gnss = {"latitude": 55.75, "longitude": 37.61, "altitude_m": 182.5}

    response = client.put(LOCATION_URL, json={"latitude": -90, "longitude": 180}, headers=AUTH)

    assert response.status_code == 200
    assert response.json()["location"] == {
        "latitude": -90.0, "longitude": 180.0, "altitude_m": 900.0, "source": "manual"
    }
    assert response.json()["gnss_location"] == gnss

    response = client.put(LOCATION_URL, json={"latitude": None, "longitude": None}, headers=AUTH)

    assert response.status_code == 200
    assert response.json()["location"] == {**gnss, "source": "gnss"}
    assert (model.manual_lat, model.manual_lon) == (None, None)


@pytest.mark.parametrize(
    "body",
    [
        '{"latitude": 55.7, "longitude": null}',
        '{"latitude": null, "longitude": 37.6}',
        '{"latitude": 55.7}',
        "{}",
        '{"latitude": 90.1, "longitude": 37.6}',
        '{"latitude": 55.7, "longitude": -180.1}',
        '{"latitude": "north", "longitude": 37.6}',
    ],
)
def test_invalid_manual_location_is_rejected(body):
    model = make_model()

    response = make_client(model).put(LOCATION_URL, content=body, headers=AUTH)

    assert response.status_code == 422
    assert model.manual_lat is None


def test_location_of_unknown_device_is_404():
    response = make_client(None).put(LOCATION_URL, json={"latitude": 1, "longitude": 2}, headers=AUTH)
    assert response.status_code == 404


def test_location_needs_auth():
    model = make_model()
    response = make_client(model).put(LOCATION_URL, json={"latitude": 1, "longitude": 2})
    assert response.status_code == 401
    assert model.manual_lat is None


def test_mqtt_credentials_need_auth():
    client = make_client(mqtt_user="user", mqtt_password="secret")

    for headers in ({}, {"Authorization": "Bearer other"}):
        response = client.get("/api/mqtt/credentials", headers=headers)
        assert response.status_code == 401
        assert "secret" not in response.text


def test_mqtt_credentials_are_returned_uncached_to_a_user():
    client = make_client(mqtt_user="user", mqtt_password="secret")

    response = client.get("/api/mqtt/credentials", headers=AUTH)

    assert response.status_code == 200
    assert response.json() == {"username": "user", "password": "secret"}
    assert response.headers["cache-control"] == "no-store"


def test_mqtt_credentials_are_null_when_not_configured():
    client = make_client(mqtt_user=None, mqtt_password=None)
    assert client.get("/api/mqtt/credentials", headers=AUTH).json() == {"username": None, "password": None}
