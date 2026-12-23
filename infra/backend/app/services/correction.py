"""Daily refinement of the radiometer calibration from the data bound to the device.

The calibration of the device gives ``Tb = a*U + b`` and slowly drifts away from
the truth. For every UTC day the pair is refined at two points, like during a real
calibration, from the medians over the previous ``WINDOW_DAYS`` days:

* the warm point is the internal load at its measured temperature;
* the cold point is the sky. Its true brightness temperature follows from the PWV
  of the GNSS datasets and sounding stations of the device, with the alpha/beta of
  the device.

Without load data only ``b`` is refined. A day uses neither its own references nor
later ones, so a value does not change after its day begins.
"""

from __future__ import annotations

import bisect
import math
from collections import defaultdict
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone
from statistics import median
from typing import Callable, Iterable, Sequence

from app.domain.entities import MeasurementPoint, RadiometerCalibration
from app.services.brightness import bound_temperature, select_coefficients

KELVIN = 273.15
COSMIC_BACKGROUND_K = 2.73
LOAD_TEMP_RANGE_K = (200.0, 350.0)
HIGH_OPACITY_TAU = 1.0

# Averaging step of the rows that daily values are computed from.
CONTEXT_BUCKET_SECONDS = 900
WINDOW_DAYS = 30
MIN_REFERENCE_DAYS = 5
MIN_DAY_PAIRS = 3
GNSS_GAP = timedelta(minutes=40)
SOUNDING_GAP = timedelta(hours=3)
# The effective temperature changes slowly, but a profile must not be older than this.
T_EFF_GAP = timedelta(days=3)
# A load reading this close to the sky one is a stuck flap or a failed channel.
MIN_LOAD_DISTANCE_K = 50.0


def normalize_correction_config(raw: object) -> dict[str, object]:
    return {"enabled": bool(raw.get("enabled", False)) if isinstance(raw, dict) else False}


def aware(value: datetime) -> datetime:
    return value if value.tzinfo else value.replace(tzinfo=timezone.utc)


def utc_day(value: datetime) -> datetime:
    return aware(value).astimezone(timezone.utc).replace(hour=0, minute=0, second=0, microsecond=0)


def _finite(value: float | None) -> bool:
    return value is not None and math.isfinite(value)


class NearestSeries:
    """Reference values looked up by the nearest time."""

    def __init__(self, rows: Iterable[tuple[datetime, float | None]], gap: timedelta) -> None:
        ordered = sorted((aware(time), float(value)) for time, value in rows if _finite(value))
        self._times = [time for time, _ in ordered]
        self._values = [value for _, value in ordered]
        self._gap = gap

    def at(self, timestamp: datetime, before: datetime) -> float | None:
        """The nearest value, looking only at those stamped earlier than `before`."""
        idx = bisect.bisect_left(self._times, timestamp)
        near = [i for i in (idx - 1, idx) if 0 <= i < len(self._times) and self._times[i] < before]
        best = min(near, key=lambda i: abs(self._times[i] - timestamp), default=None)
        if best is None or abs(self._times[best] - timestamp) > self._gap:
            return None
        return self._values[best]


@dataclass(frozen=True)
class References:
    gnss: Sequence[NearestSeries]
    soundings: Sequence[NearestSeries]

    @staticmethod
    def _median_at(series: Sequence[NearestSeries], timestamp: datetime, before: datetime) -> float | None:
        values = [value for item in series if (value := item.at(timestamp, before)) is not None]
        return median(values) if values else None

    def gnss_at(self, timestamp: datetime, before: datetime) -> float | None:
        return self._median_at(self.gnss, timestamp, before)

    def soundings_at(self, timestamp: datetime, before: datetime) -> float | None:
        return self._median_at(self.soundings, timestamp, before)


@dataclass(frozen=True)
class SkyModel:
    """What turns a PWV into a sky brightness temperature at one moment."""

    t_eff: float
    tau_dry: float
    beta: float

    def brightness(self, pwv: float) -> float:
        tau = self.tau_dry + self.beta * pwv
        return self.t_eff - (self.t_eff - COSMIC_BACKGROUND_K) * math.exp(-tau)

    def is_opaque(self, brightness_temp: float) -> bool:
        limit = self.t_eff - (self.t_eff - COSMIC_BACKGROUND_K) * math.exp(-HIGH_OPACITY_TAU)
        return brightness_temp > limit


@dataclass(frozen=True)
class _Pair:
    """The sky and the load measured next to a reference PWV."""

    sky_adc: float
    sky_temp: float
    load_adc: float | None
    load_temp: float | None


@dataclass(frozen=True)
class _DayErrors:
    """Medians of one day under one calibration, in kelvin."""

    sky: float
    sky_error: float
    load: float | None
    load_error: float | None


@dataclass(frozen=True)
class DayCalibration:
    date: date
    calibration_slope: float | None = None
    calibration_intercept: float | None = None
    slope: float | None = None
    intercept: float | None = None
    # What the calibration of the device shows minus the truth at the two points.
    sky_error: float | None = None
    load_error: float | None = None
    reference: str | None = None
    reference_days: int = 0


@dataclass(frozen=True)
class Coefficients:
    slope: float
    intercept: float

    def brightness(self, adc: float) -> float:
        return self.slope * adc + self.intercept


class CorrectionSeries:
    """Refined calibration of one channel for single and averaged points."""

    def __init__(
        self,
        channel: int,
        context: Sequence[MeasurementPoint],
        calibrations: Sequence[RadiometerCalibration],
        references: References,
        sky_model: Callable[[datetime, datetime], SkyModel | None],
        temp_addresses: Sequence[str],
        temp_bindings: dict[str, str],
    ) -> None:
        """`context` rows must already have their brightness temperatures."""
        self._channel = channel
        self._calibrations = calibrations
        self._addresses = temp_addresses
        self._bindings = temp_bindings
        self._times = [aware(point.timestamp) for point in context]
        self._module_temps: dict[datetime, list[float]] = defaultdict(list)
        pairs: dict[str, dict[datetime, list[_Pair]]] = {"gnss": defaultdict(list), "soundings": defaultdict(list)}
        for row, timestamp in zip(context, self._times):
            day = utc_day(timestamp)
            module_temp = bound_temperature(row, f"radiometer_adc{channel}", temp_addresses, temp_bindings)
            self._module_temps[day].extend([module_temp] if _finite(module_temp) else [])
            # Tomorrow's references would change tomorrow's calibration after the fact.
            day_end = day + timedelta(days=1)
            pwv = {
                "gnss": references.gnss_at(timestamp, day_end),
                "soundings": references.soundings_at(timestamp, day_end),
            }
            if all(value is None for value in pwv.values()):
                continue
            model, raw = sky_model(timestamp, day_end), getattr(row, f"brightness_temp{channel}")
            if model is None or not _finite(raw) or model.is_opaque(raw):
                continue
            for kind, value in pwv.items():
                if value is not None:
                    pairs[kind][day].append(self._pair(row, model.brightness(value)))
        self._pairs = {
            kind: {day: items for day, items in days.items() if len(items) >= MIN_DAY_PAIRS}
            for kind, days in pairs.items()
        }
        self._errors: dict[tuple[str, datetime, tuple[float, float]], _DayErrors] = {}
        self._days: dict[datetime, DayCalibration] = {}

    def _pair(self, row: MeasurementPoint, sky_temp: float) -> _Pair:
        load = bound_temperature(row, "calibration_load", self._addresses, self._bindings)
        load_adc = getattr(row, f"adc{self._channel}_cal")
        if load is None or not _finite(load_adc) or not LOAD_TEMP_RANGE_K[0] < load + KELVIN < LOAD_TEMP_RANGE_K[1]:
            load = load_adc = None
        return _Pair(
            sky_adc=getattr(row, f"adc{self._channel}"),
            sky_temp=sky_temp,
            load_adc=load_adc,
            load_temp=load + KELVIN if load is not None else None,
        )

    def _day_errors(self, kind: str, day: datetime, calibration: tuple[float, float]) -> _DayErrors:
        key = (kind, day, calibration)
        if key not in self._errors:
            slope, intercept = calibration
            pairs = self._pairs[kind][day]
            loads = [
                pair
                for pair in pairs
                if pair.load_adc is not None and slope * (pair.load_adc - pair.sky_adc) >= MIN_LOAD_DISTANCE_K
            ]
            self._errors[key] = _DayErrors(
                sky=median(slope * pair.sky_adc + intercept for pair in pairs),
                sky_error=median(slope * pair.sky_adc + intercept - pair.sky_temp for pair in pairs),
                load=median(slope * pair.load_adc + intercept for pair in loads) if loads else None,
                load_error=median(slope * pair.load_adc + intercept - pair.load_temp for pair in loads)
                if loads
                else None,
            )
        return self._errors[key]

    def _window(self, day: datetime) -> tuple[str | None, dict[datetime, str]]:
        """Reference days before this one and where each of them comes from."""
        since = day - timedelta(days=WINDOW_DAYS)

        def select(kind: str) -> dict[datetime, str]:
            return {item: kind for item in self._pairs[kind] if since <= item < day}

        gnss = select("gnss")
        if len(gnss) >= MIN_REFERENCE_DAYS:
            return "gnss", gnss
        # GNSS measures at the site, so it replaces the soundings of the same day.
        merged = {**select("soundings"), **gnss}
        if len(merged) < MIN_REFERENCE_DAYS:
            return None, merged
        return ("mixed" if gnss else "soundings"), merged

    def day(self, day: datetime) -> DayCalibration:
        if day not in self._days:
            self._days[day] = self._make_day(day)
        return self._days[day]

    def _make_day(self, day: datetime) -> DayCalibration:
        # One calibration for the day and its whole window: the one in force at its end.
        # The receiver temperature of the last measured day before chooses between
        # several, otherwise the choice could switch while the day goes on.
        since = day - timedelta(days=WINDOW_DAYS)
        measured = [item for item, values in self._module_temps.items() if values and since <= item < day]
        temps = self._module_temps.get(max(measured, default=day))
        day_end = day + timedelta(days=1) - timedelta(microseconds=1)
        calibration = select_coefficients(
            self._calibrations, day_end, self._channel, median(temps) if temps else None
        )
        if calibration is None:
            return DayCalibration(day.date())
        reference, window = self._window(day)
        base = {
            "date": day.date(),
            "calibration_slope": calibration[0],
            "calibration_intercept": calibration[1],
            "reference_days": len(window),
        }
        if reference is None:
            return DayCalibration(**base)

        errors = [self._day_errors(kind, item, calibration) for item, kind in window.items()]
        sky = median(item.sky for item in errors)
        sky_error = median(item.sky_error for item in errors)
        loads = [item for item in errors if item.load is not None]
        load_error = median(item.load_error for item in loads) if loads else None
        # The error grows linearly from the sky to the load; without a load it is constant.
        distance = median(item.load for item in loads) - sky if loads else 0.0
        growth = (load_error - sky_error) / distance if distance > 0 else 0.0
        return DayCalibration(
            **base,
            slope=calibration[0] * (1.0 - growth),
            intercept=calibration[1] * (1.0 - growth) - sky_error + growth * sky,
            sky_error=sky_error,
            load_error=load_error,
            reference=reference,
        )

    def days(self, start: datetime, end: datetime) -> list[DayCalibration]:
        return [self.day(day) for day in sorted(self._module_temps) if utc_day(start) <= day <= aware(end)]

    def _single(self, timestamp: datetime) -> Coefficients | None:
        day = self.day(utc_day(timestamp))
        return Coefficients(day.slope, day.intercept) if day.slope is not None else None

    def at(
        self,
        timestamp: datetime,
        bucket_seconds: int = 0,
        start: datetime | None = None,
        end: datetime | None = None,
    ) -> Coefficients | None:
        """Calibration at a measurement, or its mean over the measurements in a bucket.

        A bucket is stamped with its start and may reach over midnight, a data gap
        or the requested range, so only context rows that lie inside both the
        bucket and the range are counted.
        """
        if bucket_seconds <= 0:
            return self._single(timestamp)
        low, high = aware(timestamp), aware(timestamp) + timedelta(seconds=bucket_seconds)
        if start is not None:
            low = max(low, aware(start))
        if end is not None:
            high = min(high, aware(end))
        step = timedelta(seconds=CONTEXT_BUCKET_SECONDS)
        weights: dict[Coefficients | None, float] = defaultdict(float)
        for idx in range(bisect.bisect_right(self._times, low - step), len(self._times)):
            row = self._times[idx]
            if row >= high:
                break
            weights[self._single(row)] += (min(high, row + step) - max(low, row)).total_seconds()
        if not weights:
            return self._single(timestamp)
        missing = weights.pop(None, 0.0)
        total = sum(weights.values())
        if total <= missing:
            return None
        return Coefficients(
            sum(item.slope * weight for item, weight in weights.items()) / total,
            sum(item.intercept * weight for item, weight in weights.items()) / total,
        )
