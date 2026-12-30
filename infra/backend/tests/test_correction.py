import math
from dataclasses import replace
from datetime import datetime, timedelta, timezone
from statistics import mean
from types import SimpleNamespace

import pytest

from app.domain.entities import Device, GnssDataMeasurementPoint, MeasurementPoint, RadiometerCalibration, Sounding
from app.services.atmosphere import AtmosphereService
from app.services.brightness import apply_brightness_temperatures
from app.services.daily_context import DailyContextCache, day_spans
from app.services.correction import (
    CorrectionSeries,
    NearestSeries,
    References,
    SkyModel,
    normalize_correction_config,
)

ADDRESSES = ["load", "rad2", "rad3"]
BINDINGS = {"calibration_load": "load", "radiometer_adc2": "rad2", "radiometer_adc3": "rad3"}
START = datetime(2026, 10, 1, tzinfo=timezone.utc)
DAY = timedelta(days=1)
SKY = SkyModel(t_eff=265.0, tau_dry=0.05, beta=0.02)
# The device calibration says 700 K per unit; the receiver really gives 750.
CALIBRATION_SLOPE, TRUE_SLOPE = 700.0, 750.0
INTERCEPT = -600.0


def make_calibration(created_at=START - 100 * DAY, slope=CALIBRATION_SLOPE, intercept=INTERCEPT):
    return RadiometerCalibration(
        id="cal",
        device_id="esp-1",
        created_at=created_at,
        t_black_body_1=80.0,
        t_black_body_2=295.0,
        **{f"adc{channel}_{index}": None for channel in (1, 2, 3) for index in (1, 2)},
        t_adc1=36.0,
        t_adc2=36.0,
        t_adc3=36.0,
        adc1_slope=None,
        adc2_slope=slope,
        adc3_slope=slope,
        adc1_intercept=None,
        adc2_intercept=intercept,
        adc3_intercept=intercept,
        adc1_noise_temp=None,
        adc2_noise_temp=None,
        adc3_noise_temp=None,
        comment=None,
    )


def pwv_at(ts):
    return 5.0 + 2.0 * math.sin((ts - START) / DAY)


def make_point(ts, pwv=None, load=280.0, module_c=36.0, slope=TRUE_SLOPE):
    adc = lambda kelvin: (kelvin - INTERCEPT) / slope  # noqa: E731
    sky, warm = adc(SKY.brightness(pwv_at(ts) if pwv is None else pwv)), adc(load)
    return MeasurementPoint(
        timestamp=ts,
        timestamp_ms=int(ts.timestamp() * 1000),
        adc1=1.0,
        adc2=sky,
        adc3=sky,
        temps=[load - 273.15, module_c, module_c],
        bus_v=12.0,
        bus_i=0.5,
        bus_p=6.0,
        adc1_cal=None,
        gps_lat=None,
        gps_lon=None,
        gps_alt=None,
        gps_fix_quality=None,
        gps_satellites=None,
        gps_fix_age_ms=None,
        adc2_cal=warm,
        adc3_cal=warm,
    )


def measurements(days, step_minutes=30, start=START, **kw):
    return [make_point(start + i * timedelta(minutes=step_minutes), **kw) for i in range(int(days * 1440 / step_minutes))]


def reference(days, hours=1.0, bias=0.0, start=START, gap=timedelta(minutes=40)):
    times = [start + i * timedelta(hours=hours) for i in range(int(days * 24 / hours))]
    return NearestSeries([(ts, pwv_at(ts) + bias) for ts in times], gap)


def series(context, gnss=(), soundings=(), calibrations=None, sky=SKY):
    calibrations = calibrations or [make_calibration()]
    apply_brightness_temperatures(context, calibrations, ADDRESSES, BINDINGS)
    references = References(list(gnss), list(soundings))
    return CorrectionSeries(2, context, calibrations, references, lambda *_: sky, ADDRESSES, BINDINGS)


def corrected(item, point):
    refined = item.at(point.timestamp)
    return refined.brightness(point.adc2) if refined else None


def test_finds_the_true_calibration_from_load_and_references():
    context = measurements(10)
    item = series(context, gnss=[reference(10)])
    day = item.day(START + 9 * DAY)
    assert (day.calibration_slope, day.calibration_intercept) == (CALIBRATION_SLOPE, INTERCEPT)
    assert day.slope == pytest.approx(TRUE_SLOPE, rel=0.002)
    assert day.intercept == pytest.approx(INTERCEPT, rel=0.002)
    assert (day.reference, day.reference_days) == ("gnss", 9)
    # The calibration of the device is wrong by a different amount at each point.
    assert day.load_error == pytest.approx((280.0 - INTERCEPT) * (700.0 / 750.0 - 1.0), abs=0.01)
    assert day.sky_error == pytest.approx(day.load_error * (45.0 - INTERCEPT) / (280.0 - INTERCEPT), abs=1.0)
    for pwv in (1.0, 5.0, 30.0):
        point = make_point(START + 9 * DAY + timedelta(hours=5), pwv=pwv)
        assert corrected(item, point) == pytest.approx(SKY.brightness(pwv), abs=0.5)


def test_without_load_only_the_offset_is_refined():
    context = measurements(6)
    for point in context:
        point.adc2_cal = None
    day = series(context, gnss=[reference(6)]).day(START + 5 * DAY)
    assert day.slope == CALIBRATION_SLOPE
    assert day.load_error is None
    assert day.intercept == pytest.approx(INTERCEPT - day.sky_error)


def test_day_uses_only_earlier_references_and_needs_five_of_them():
    context = measurements(8)
    item = series(context, gnss=[reference(8)])
    days = [item.day(START + i * DAY) for i in range(8)]
    assert [day.slope is None for day in days] == [True] * 5 + [False] * 3
    assert [day.reference_days for day in days] == list(range(8))
    assert corrected(item, context[0]) is None

    # A wrong reference on the day itself changes nothing that day, only later. The
    # first one comes at midnight, when the last rows of the day before are nearest.
    wrong = NearestSeries([(START + 6 * DAY + timedelta(hours=h), 40.0) for h in range(24)], timedelta(hours=3))
    honest = NearestSeries([(START + i * timedelta(hours=12), 5.0) for i in range(12)], timedelta(hours=3))
    with_wrong, without = series(context, soundings=[honest, wrong]), series(context, soundings=[honest])
    assert with_wrong.day(START + 6 * DAY) == without.day(START + 6 * DAY)
    assert with_wrong.day(START + 7 * DAY) != without.day(START + 7 * DAY)


def test_references_expire_after_the_window():
    context = measurements(45, step_minutes=60)
    item = series(context, gnss=[reference(5)])
    assert item.day(START + 30 * DAY).reference_days == 5
    assert item.day(START + 31 * DAY).slope is None


def test_load_reading_next_to_the_sky_is_ignored():
    context = measurements(8)
    for point in context[::2]:
        point.adc2_cal = point.adc2 + 0.0005
    day = series(context, gnss=[reference(8)]).day(START + 7 * DAY)
    assert day.slope == pytest.approx(TRUE_SLOPE, rel=0.002)
    for point in context:
        point.adc2_cal = point.adc2 + 0.0005
    day = series(context, gnss=[reference(8)]).day(START + 7 * DAY)
    assert (day.slope, day.load_error) == (CALIBRATION_SLOPE, None)


def test_broken_rows_do_not_spoil_the_medians():
    context = measurements(8)
    clean = series(context, gnss=[reference(8)]).day(START + 7 * DAY)
    broken = [replace(point) for point in context[:48]]
    for point in broken:
        point.adc2 = math.nan
        point.adc2_cal = math.nan
    day = series(broken + context[48:], gnss=[reference(8)]).day(START + 7 * DAY)
    assert day.reference_days == 6
    assert day.slope == pytest.approx(clean.slope, rel=0.002)


def test_gnss_is_preferred_and_soundings_fill_in():
    context = measurements(12)
    sounding = reference(12, hours=12, bias=3.0, gap=timedelta(hours=3))
    last = START + 11 * DAY
    both = series(context, gnss=[reference(8)], soundings=[sounding]).day(last)
    only_soundings = series(context, soundings=[sounding]).day(last)
    few = series(context, gnss=[reference(2)], soundings=[sounding]).day(last)
    assert (both.reference, both.reference_days) == ("gnss", 8)
    assert (only_soundings.reference, only_soundings.reference_days) == ("soundings", 11)
    assert (few.reference, few.reference_days) == ("mixed", 11)
    # Soundings that are too wet make the sky look colder than it should be.
    assert only_soundings.sky_error < both.sky_error


def test_opaque_sky_is_not_used_for_tuning():
    context = measurements(8)
    cloudy = {START + 3 * DAY, START + 4 * DAY}
    for i, point in enumerate(context):
        if point.timestamp.replace(hour=0, minute=0) in cloudy:
            context[i] = make_point(point.timestamp, pwv=90.0)
    day = series(context, gnss=[reference(8)]).day(START + 7 * DAY)
    assert day.reference_days == 5
    assert day.slope == pytest.approx(TRUE_SLOPE, rel=0.002)


def test_follows_alpha_beta_of_the_device():
    context = measurements(8)
    point = context[7 * 48 + 3]
    for sky in (SKY, SkyModel(265.0, 0.03, 0.025)):
        value = corrected(series(context, gnss=[reference(8)], sky=sky), point)
        tau = math.log((sky.t_eff - 2.73) / (sky.t_eff - value))
        assert (tau - sky.tau_dry) / sky.beta == pytest.approx(pwv_at(point.timestamp), abs=1.0)


def test_new_calibration_does_not_move_the_corrected_value():
    context = measurements(12)
    point = context[11 * 48 + 7]
    before = corrected(series(context, gnss=[reference(12)]), point)
    renewed = [make_calibration(), make_calibration(START + 10 * DAY, slope=760.0, intercept=-611.0)]
    item = series(context, gnss=[reference(12)], calibrations=renewed)
    assert corrected(item, point) == pytest.approx(before, abs=0.2)
    assert item.day(START + 9 * DAY).calibration_slope == CALIBRATION_SLOPE
    assert item.day(START + 11 * DAY).calibration_slope == 760.0


def test_calibration_does_not_switch_during_the_day():
    warm = replace(make_calibration(slope=760.0, intercept=-611.0), t_adc2=40.0)
    context = measurements(7) + measurements(1, start=START + 7 * DAY, module_c=40.0)
    for point in context[7 * 48 : 7 * 48 + 12]:
        point.temps = [point.temps[0], 36.0, 36.0]
    calibrations = [make_calibration(), warm]
    whole = series(context, gnss=[reference(8)], calibrations=calibrations)
    live = series(context[: 7 * 48 + 12], gnss=[reference(8)], calibrations=calibrations)
    assert live.day(START + 7 * DAY) == whole.day(START + 7 * DAY)
    assert whole.day(START + 7 * DAY).calibration_slope == CALIBRATION_SLOPE


def test_averaged_point_uses_only_measurements_inside_bucket_and_range():
    context = measurements(8, step_minutes=15)
    for point in context[5 * 96 : 6 * 96]:
        point.adc2 += 0.02
    item = series(context, gnss=[reference(8)])
    first, second = item.day(START + 5 * DAY).intercept, item.day(START + 6 * DAY).intercept
    assert abs(first - second) > 0.1
    midnight, stamp = START + 6 * DAY, START + 5 * DAY + timedelta(hours=18)
    assert item.at(stamp, 86400).intercept == pytest.approx(0.25 * first + 0.75 * second)
    assert item.at(stamp, 86400, end=midnight).intercept == pytest.approx(first)
    assert item.at(stamp, 86400, start=midnight).intercept == pytest.approx(second)
    # A single measurement never blends days, whatever its sub-second part.
    assert item.at(midnight - timedelta(milliseconds=500)).intercept == first


DRIFT = 0.005  # ADC units per degree of the receiver module


def drifting(days, step_minutes=15, **kw):
    """The module warms and cools by 0.8 degrees every five hours and moves every signal."""
    points = []
    for point in measurements(days, step_minutes=step_minutes, **kw):
        warmer = 0.8 * math.sin(2 * math.pi * (point.timestamp - START) / timedelta(hours=5))
        point.temps[1:] = [36.0 + warmer] * 2
        for name in ("adc2", "adc3", "adc2_cal", "adc3_cal"):
            setattr(point, name, getattr(point, name) + DRIFT * warmer)
        points.append(point)
    return points


def test_module_temperature_is_taken_out():
    context = drifting(8)
    item = series(context, gnss=[reference(8)])
    day = item.day(START + 7 * DAY)
    assert day.temp_drift == pytest.approx(DRIFT * TRUE_SLOPE, rel=0.1)
    assert day.module_temp == pytest.approx(36.0, abs=0.1)
    last = context[7 * 96 :]
    truth = [SKY.brightness(pwv_at(point.timestamp)) for point in last]
    refined = [item.at(point.timestamp) for point in last]
    left = [abs(c.brightness(p.adc2, p.temps[1]) - t) for c, p, t in zip(refined, last, truth)]
    ignored = [abs(c.brightness(p.adc2) - t) for c, p, t in zip(refined, last, truth)]
    assert max(left) < 0.6 < 2.5 < max(ignored)
    # The mean temperature of a bucket gives the mean of its measurements.
    coefficients = item.at(last[0].timestamp, 3600)
    bucket = last[:4]
    assert coefficients.brightness(mean(p.adc2 for p in bucket), mean(p.temps[1] for p in bucket)) == pytest.approx(
        mean(c.brightness(p.adc2, p.temps[1]) for c, p in zip(refined, bucket))
    )


def test_module_temperature_needs_enough_earlier_steps():
    context = drifting(8)
    for point in context[: 7 * 96]:
        point.temps[1:] = [36.0, 36.0]
    item = series(context, gnss=[reference(8)])
    # Steps of the day itself must not be used.
    assert item.day(START + 7 * DAY).temp_drift == 0.0


def test_cold_start_and_sensor_glitches_do_not_change_the_drift():
    context = drifting(8)
    expected = series(context, gnss=[reference(8)]).day(START + 7 * DAY).temp_drift
    for day in range(6):
        for step in range(8):
            context[day * 96 + step].temps[1:] = [5.0 + 4.0 * step] * 2
        context[day * 96 + 50].temps[1:] = [85.0] * 2
    item = series(context, gnss=[reference(8)])
    refined = item.at(START + 7 * DAY)
    assert refined.temp_drift == pytest.approx(expected, rel=0.1)
    # Far from the usual temperature the influence is unknown and stops growing.
    assert refined.brightness(0.9, 85.0) == refined.brightness(0.9, refined.module_temp + 5.0)
    assert refined.brightness(0.9, None) == refined.brightness(0.9, refined.module_temp)


def test_config_keeps_only_the_switch():
    assert normalize_correction_config({"enabled": 1, "site": "tashanta"}) == {"enabled": True}
    assert normalize_correction_config("x") == {"enabled": False}
    base = AtmosphereService._normalize_config({"correction": {"enabled": True}})
    assert AtmosphereService._merge_coefficient_config(base, {"season": "winter"})["correction"] == {"enabled": True}
    assert AtmosphereService._merge_coefficient_config(base, {"correction": "x"})["correction"] == {"enabled": True}


class FakeDevices:
    def __init__(self, stations=("44231",), bindings=BINDINGS, name="Любое имя"):
        self._config = {"station_ids": list(stations), "altitude_m": 0.0}
        self._bindings, self._name = bindings, name

    async def get(self, device_id):
        return Device(
            id=device_id,
            display_name=self._name,
            created_at=START,
            last_seen_at=None,
            temp_labels=[],
            temp_addresses=list(ADDRESSES),
            temp_label_map={},
            temp_bindings=dict(self._bindings),
            atmosphere_config=self._config,
            adc_labels={"adc2": "2mm", "adc3": "3mm"},
        )


class FakeCalibrations:
    def __init__(self, items=None):
        self._items = [make_calibration()] if items is None else items

    async def list(self, **_):
        return self._items


class FakeStations:
    async def get(self, code):
        return SimpleNamespace(id=code, station_id=code, name=code)


class FakeSoundings:
    def __init__(self, times=None):
        self._times = times or [START + i * timedelta(hours=12) for i in range(400)]

    async def list(self, station_id, start, end, limit, offset):
        columns = ["HGHT", "TEMP", "ABSH"]
        return [
            Sounding(
                id=str(ts),
                station_id=station_id,
                sounding_time=ts,
                station_name=station_id,
                columns=columns,
                rows=[[i * 100.0, SKY.t_eff - 273.15, pwv_at(ts) / 5.9] for i in range(60)],
                units={},
                raw_text="",
                row_count=60,
                fetched_at=ts,
            )
            for ts in self._times
            if (start is None or ts >= start) and (end is None or ts <= end)
        ]


class FakeGnss:
    def __init__(self, days=0):
        self._times = [START + i * timedelta(hours=1) for i in range(days * 24)]

    async def list(self, device_id):
        return [SimpleNamespace(id="g")] if self._times else []

    async def list_points(self, device_id, ids, start, end, limit):
        rows = [GnssDataMeasurementPoint(ts, None, pwv_at(ts), None, None) for ts in self._times if start <= ts <= end]
        return {item: rows for item in ids}


class FakeMeasurements:
    """Averages like the database does: buckets aligned to the clock."""

    def __init__(self, points):
        self._points = points
        self.reads = []

    def _select(self, start, end):
        return [
            replace(p)
            for p in self._points
            if (start is None or start <= p.timestamp) and (end is None or p.timestamp <= end)
        ]

    async def list_series(self, device_id, start, end, limit, bucket_seconds=None):
        groups = {}
        for point in self._select(start, end):
            epoch = int(point.timestamp.timestamp()) // bucket_seconds * bucket_seconds
            groups.setdefault(epoch, []).append(point)
        assert len(groups) <= limit
        rows = [
            replace(
                rows[0],
                timestamp=datetime.fromtimestamp(epoch, timezone.utc),
                adc2=mean(p.adc2 for p in rows),
                adc2_cal=mean(p.adc2_cal for p in rows),
            )
            for epoch, rows in groups.items()
        ]
        return rows, len(rows), bucket_seconds, "avg", True

    async def list_averaged(self, device_id, start, end, limit, bucket_seconds):
        self.reads.append((start, end))
        return (await self.list_series(device_id, start, end, limit, bucket_seconds))[0]

    async def list_series_with_temp_outlier_filter(self, device_id, start, end, limit, **_):
        from app.services.temp_outliers import TemperatureOutlierFilterConfig, filter_temperature_outliers

        rows, stats = filter_temperature_outliers(
            self._select(start, end), TemperatureOutlierFilterConfig(enabled=False), [], {}
        )
        return rows, len(rows), 0, "raw", False, stats


def service(points, devices=None, gnss=None, calibrations=None, soundings=None):
    return AtmosphereService(
        devices or FakeDevices(),
        FakeStations(),
        soundings or FakeSoundings(),
        FakeMeasurements(points),
        calibrations or FakeCalibrations(),
        gnss or FakeGnss(),
        DailyContextCache(),
    )


async def build(item, start, end):
    return await item.build_series("esp-1", start, end, 10000, None, None, False)


async def test_series_does_not_depend_on_range_or_device_name():
    points = measurements(130, step_minutes=360)
    item = service(points, gnss=FakeGnss(20))
    renamed = service(points, devices=FakeDevices(name="Ташанта"), gnss=FakeGnss(20))

    async def values(target, start, end):
        result = await build(target, start, end)
        assert result.correction["available"] is True
        return {p.timestamp: p.corrected_brightness_temp2 for p in result.source_points}

    whole = await values(item, START, START + 130 * DAY)
    # References of days 0..19 serve days 5..45, four points each.
    assert sum(value is not None for value in whole.values()) == 41 * 4
    assert await values(renamed, START, START + 130 * DAY) == whole
    for first in (10, 25, 40):
        for ts, value in (await values(item, START + first * DAY, START + (first + 2) * DAY)).items():
            assert value == whole[ts]


async def test_response_describes_every_day_and_corrects_pwv():
    item = service(measurements(12), gnss=FakeGnss(12))
    result = await build(item, START + 9 * DAY, START + 11 * DAY - timedelta(minutes=1))
    days = result.correction["days"]["adc2"]
    assert [day["date"].isoformat() for day in days] == ["2026-10-10", "2026-10-11"]
    assert {day["reference"] for day in days} == {"gnss"}
    assert [day["reference_days"] for day in days] == [9, 10]
    errors = [abs(p.corrected_pwv2 - pwv_at(p.timestamp)) for p in result.measurement_points]
    raw_errors = [abs(p.pwv2 - pwv_at(p.timestamp)) for p in result.measurement_points]
    assert mean(errors) < 0.25 * mean(raw_errors)


async def test_response_takes_the_module_temperature_of_every_point():
    result = await build(service(drifting(8), gnss=FakeGnss(8)), START + 7 * DAY, START + 8 * DAY - timedelta(minutes=1))
    assert result.correction["days"]["adc2"][0]["temp_drift"] == pytest.approx(DRIFT * TRUE_SLOPE, rel=0.1)
    for point in result.source_points:
        refined = result.correction["days"]["adc2"][0]
        plain = refined["slope"] * point.adc2 + refined["intercept"]
        moved = refined["temp_drift"] * (point.temps[1] - refined["module_temp"])
        assert point.corrected_brightness_temp2 == pytest.approx(plain - moved)


def test_days_are_grouped_into_spans():
    days = [START + i * DAY for i in (0, 1, 2, 3, 4, 10)]
    assert list(day_spans(reversed(days), 3)) == [
        (START, START + 3 * DAY),
        (START + 3 * DAY, START + 5 * DAY),
        (START + 10 * DAY, START + 11 * DAY),
    ]
    assert list(day_spans([], 3)) == []


async def test_finished_days_are_read_once():
    item = service(measurements(12), gnss=FakeGnss(12))
    reads = item._measurements.reads
    first = await build(item, START + 9 * DAY, START + 11 * DAY)
    assert len(reads) == 1
    second = await build(item, START + 9 * DAY, START + 11 * DAY)
    assert len(reads) == 1
    assert second.correction == first.correction
    assert [p.corrected_brightness_temp2 for p in second.source_points] == [
        p.corrected_brightness_temp2 for p in first.source_points
    ]


async def test_running_day_is_always_read_again():
    today = datetime.now(timezone.utc).replace(hour=0, minute=0, second=0, microsecond=0)
    cache, spans = DailyContextCache(), []

    async def read(start, end):
        spans.append((start, end))
        return [make_point(start)]

    for _ in range(2):
        rows = await cache.load("esp-1", [today - DAY, today], read)
        assert rows[0].timestamp == today - DAY
        rows[0].adc2 = 0.0  # callers may modify what they get
    assert [start for start, _ in spans] == [today - DAY, today]
    assert (await cache.load("esp-1", [today - DAY], read))[0].adc2 > 0.0


async def test_wrong_clock_does_not_scan_the_years_between():
    item = service([make_point(datetime(1970, 1, 1, 0, 5, tzinfo=timezone.utc))] + measurements(8), gnss=FakeGnss(8))
    result = await build(item, None, START + 8 * DAY)
    assert len(item._measurements.reads) == 2
    assert result.source_points[-1].corrected_brightness_temp2 is not None


async def test_old_profiles_never_reach_uncorrected_values():
    # The correction loads a month of profiles, the plain values only three days.
    item = service(measurements(12), soundings=FakeSoundings([START + timedelta(hours=1)]))
    result = await build(item, START + 9 * DAY, START + 11 * DAY)
    assert all(p.t_eff is None and p.tau2 is None and p.pwv2 is None for p in result.measurement_points)


async def test_averaged_request_lists_every_day_it_covers():
    item = service(measurements(12), gnss=FakeGnss(12))
    points = item._measurements

    async def daily(device_id, start, end, limit, **_):
        rows, count, *_ = await points.list_series(device_id, start, end, limit, 3 * 86400)
        from app.services.temp_outliers import TemperatureOutlierFilterConfig, filter_temperature_outliers

        rows, stats = filter_temperature_outliers(rows, TemperatureOutlierFilterConfig(enabled=False), [], {})
        return rows, count, 3 * 86400, "avg", True, stats

    points.list_series_with_temp_outlier_filter = daily
    result = await build(item, START + 7 * DAY, START + 11 * DAY - timedelta(minutes=1))
    assert [day["date"].day for day in result.correction["days"]["adc2"]] == [8, 9, 10, 11]


async def test_impossible_corrected_values_are_flagged():
    points = measurements(8)
    points[-1] = make_point(points[-1].timestamp, pwv=-4.0)
    result = await build(service(points, gnss=FakeGnss(8)), START + 7 * DAY, START + 8 * DAY)
    flagged = [p.timestamp for p in result.source_points if "unphysical" in p.correction_flags2]
    assert flagged == [points[-1].timestamp]


@pytest.mark.parametrize(
    ("devices", "calibrations", "reason"),
    [
        (FakeDevices(stations=()), None, "no_stations"),
        (None, FakeCalibrations([]), "no_calibration"),
    ],
)
async def test_unavailable_correction_names_the_reason(devices, calibrations, reason):
    result = await build(service(measurements(5), devices=devices, calibrations=calibrations), START, START + 5 * DAY)
    assert (result.correction["available"], result.correction["reason"]) == (False, reason)
    assert all(p.corrected_brightness_temp2 is None for p in result.source_points)
