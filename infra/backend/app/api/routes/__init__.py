from .auth import router as auth_router
from .devices import router as devices_router
from .gnss_data import router as gnss_data_router
from .measurements import router as measurements_router
from .meteo_readings import router as meteo_readings_router
from .mqtt import router as mqtt_router
from .soundings import router as soundings_router, station_router as station_soundings_router
from .stations import router as stations_router
from .users import router as users_router

__all__ = [
    "auth_router",
    "devices_router",
    "gnss_data_router",
    "measurements_router",
    "meteo_readings_router",
    "mqtt_router",
    "soundings_router",
    "station_soundings_router",
    "stations_router",
    "users_router",
]
