from __future__ import annotations

import math
from datetime import datetime
from typing import Sequence

from app.domain.entities import Device, DeviceGpsConfig, GnssLocation
from app.repositories.interfaces import DeviceRepository
from app.services.correction import normalize_correction_config


VALID_BAND_MODES = {"auto", "off", "2mm", "3mm", "manual"}
VALID_SEASONS = {"auto", "summer", "winter"}


def optional_float(value: object) -> float | None:
    if value is None or value == "":
        return None
    try:
        parsed = float(value)
    except (TypeError, ValueError):
        return None
    return parsed if math.isfinite(parsed) else None


def normalize_band_config(raw: object, default_mode: str) -> dict[str, object]:
    cfg = raw if isinstance(raw, dict) else {}
    mode = str(cfg.get("mode", default_mode)).strip().lower()
    if mode not in VALID_BAND_MODES:
        mode = default_mode
    out: dict[str, object] = {"mode": mode}
    alpha = optional_float(cfg.get("alpha"))
    beta = optional_float(cfg.get("beta"))
    if alpha is not None:
        out["alpha"] = alpha
    if beta is not None:
        out["beta"] = beta
    return out


class DeviceService:
    def __init__(self, devices: DeviceRepository) -> None:
        self._devices = devices

    async def list_devices(self) -> Sequence[Device]:
        return await self._devices.list()

    async def create_device(self, device_id: str, display_name: str | None = None) -> Device:
        return await self._devices.create(device_id=device_id, display_name=display_name)

    async def update_device(
        self,
        device_id: str,
        display_name: str | None,
        temp_labels: list[str] | None = None,
        temp_addresses: list[str] | None = None,
        temp_label_map: dict[str, str] | None = None,
        temp_bindings: dict[str, str] | None = None,
        atmosphere_config: dict[str, object] | None = None,
        adc_labels: dict[str, str] | None = None,
    ) -> Device:
        if temp_label_map is not None:
            temp_label_map = {
                str(address).strip(): str(label).strip()
                for address, label in temp_label_map.items()
                if str(address).strip() and str(label).strip()
            }
        elif temp_addresses is not None and temp_labels is not None:
            temp_label_map = {
                address: label
                for address, label in zip(temp_addresses, temp_labels)
                if address and label
            }

        if temp_addresses is not None and temp_labels is None:
            existing = await self._devices.get(device_id=device_id)
            if existing:
                labels_by_address = {
                    address: label
                    for address, label in zip(existing.temp_addresses, existing.temp_labels)
                    if address and label
                }
                labels_by_address.update(existing.temp_label_map or {})
                labels_by_address.update(temp_label_map or {})
                had_addresses = any(existing.temp_addresses)
                aligned_labels: list[str] = []
                for idx, address in enumerate(temp_addresses):
                    if address and address in labels_by_address:
                        aligned_labels.append(labels_by_address[address])
                    elif not had_addresses and idx < len(existing.temp_labels) and existing.temp_labels[idx]:
                        aligned_labels.append(existing.temp_labels[idx])
                    else:
                        aligned_labels.append(f"t{idx + 1}")
                temp_labels = aligned_labels
                if temp_label_map is None:
                    temp_label_map = dict(existing.temp_label_map or {})
                    temp_label_map.update(
                        {
                            address: label
                            for address, label in zip(temp_addresses, temp_labels)
                            if address and label
                        }
                    )
            else:
                temp_labels = [
                    ((temp_label_map or {}).get(address) if address else None) or f"t{idx + 1}"
                    for idx, address in enumerate(temp_addresses)
                ]
                if temp_label_map is None:
                    temp_label_map = {
                        address: label
                        for address, label in zip(temp_addresses, temp_labels)
                        if address and label
                    }
        if temp_bindings is not None:
            allowed_keys = {
                "radiometer_adc1",
                "radiometer_adc2",
                "radiometer_adc3",
                "calibration_load",
            }
            temp_bindings = {
                str(role).strip(): str(address).strip()
                for role, address in temp_bindings.items()
                if str(role).strip() in allowed_keys and str(address).strip()
            }
        if atmosphere_config is not None:
            station_ids: list[str] = []
            for raw in atmosphere_config.get("station_ids", []) if isinstance(atmosphere_config, dict) else []:
                value = str(raw).strip()
                if value and value not in station_ids:
                    station_ids.append(value)
            try:
                altitude_m = float(atmosphere_config.get("altitude_m", 0.0))
            except (TypeError, ValueError, AttributeError):
                altitude_m = 0.0
            try:
                h0_m = float(atmosphere_config.get("h0_m", 5300.0))
            except (TypeError, ValueError, AttributeError):
                h0_m = 5300.0
            tau_station_id = str(atmosphere_config.get("tau_station_id", "")).strip()
            season = str(atmosphere_config.get("season", "auto")).strip().lower()
            if season not in VALID_SEASONS:
                season = "auto"
            raw_bands = atmosphere_config.get("bands", {})
            bands = {
                "adc2": normalize_band_config(
                    raw_bands.get("adc2") if isinstance(raw_bands, dict) else None,
                    "2mm",
                ),
                "adc3": normalize_band_config(
                    raw_bands.get("adc3") if isinstance(raw_bands, dict) else None,
                    "3mm",
                ),
            }
            if isinstance(raw_bands, dict) and "adc1" in raw_bands:
                bands["adc1"] = normalize_band_config(raw_bands.get("adc1"), "off")
            atmosphere_config = {
                "station_ids": station_ids,
                "altitude_m": max(0.0, altitude_m),
                "h0_m": h0_m if h0_m > 0 else 5300.0,
                "tau_station_id": tau_station_id if tau_station_id in station_ids else (station_ids[0] if station_ids else ""),
                "tau_average": bool(atmosphere_config.get("tau_average", False)),
                "season": season,
                "bands": bands,
                "correction": normalize_correction_config(atmosphere_config.get("correction")),
            }
        return await self._devices.update(
            device_id=device_id,
            display_name=display_name,
            temp_labels=temp_labels,
            temp_addresses=temp_addresses,
            temp_label_map=temp_label_map,
            temp_bindings=temp_bindings,
            atmosphere_config=atmosphere_config,
            adc_labels=adc_labels,
        )

    async def touch_device(
        self, device_id: str, seen_at: datetime, gnss_location: GnssLocation | None = None
    ) -> Device:
        return await self._devices.touch(device_id=device_id, seen_at=seen_at, gnss_location=gnss_location)

    async def set_manual_location(
        self, device_id: str, latitude: float | None, longitude: float | None
    ) -> Device | None:
        return await self._devices.set_manual_location(
            device_id=device_id, latitude=latitude, longitude=longitude
        )

    async def get_device(self, device_id: str) -> Device | None:
        return await self._devices.get(device_id=device_id)

    async def get_gps_config(self, device_id: str) -> DeviceGpsConfig | None:
        return await self._devices.get_gps_config(device_id=device_id)

    async def upsert_gps_config(
        self,
        device_id: str,
        has_gps: bool | None = True,
        rtcm_types: list[int] | None = None,
        mode: str | None = None,
        actual_mode: str | None = None,
    ) -> DeviceGpsConfig:
        return await self._devices.upsert_gps_config(
            device_id=device_id,
            has_gps=has_gps,
            rtcm_types=rtcm_types,
            mode=mode,
            actual_mode=actual_mode,
        )

    async def set_has_meteo(self, device_id: str, value: bool) -> None:
        await self._devices.set_has_meteo(device_id=device_id, value=value)
