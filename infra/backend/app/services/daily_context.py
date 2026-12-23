"""Averaged measurements of whole UTC days for the calibration correction.

Every chart refresh needs a month of them, which takes seconds to read for a device
that logs every ten seconds. Finished days hardly change, so they stay in memory.
"""

from __future__ import annotations

import time
from collections import OrderedDict, defaultdict
from collections.abc import Awaitable, Callable, Iterable, Iterator, Sequence
from dataclasses import replace
from datetime import datetime, timedelta, timezone

from app.domain.entities import MeasurementPoint
from app.services.correction import utc_day

DAY = timedelta(days=1)

# Reads averaged rows of one device between two moments, both included.
ReadRows = Callable[[datetime, datetime], Awaitable[Sequence[MeasurementPoint]]]


def day_spans(days: Iterable[datetime], longest: int) -> Iterator[tuple[datetime, datetime]]:
    """Consecutive days as [start, end) spans of at most `longest` days."""
    start = end = None
    for day in sorted(days):
        if start is not None and day == end and end - start < longest * DAY:
            end = day + DAY
            continue
        if start is not None:
            yield start, end
        start, end = day, day + DAY
    if start is not None:
        yield start, end


class DailyContextCache:
    # Rows recovered from the SD card later than this appear after it at the latest.
    TTL_SECONDS = 3600.0
    # About 96 rows a day: enough for several devices, a few tens of megabytes at most.
    MAX_DAYS = 400
    # Keeps one query below 10000 rows of 15 minutes.
    LONGEST_QUERY_DAYS = 100

    def __init__(self) -> None:
        self._days: OrderedDict[tuple[str, datetime], tuple[float, list[MeasurementPoint]]] = OrderedDict()

    async def load(self, device_id: str, days: Iterable[datetime], read: ReadRows) -> list[MeasurementPoint]:
        """Rows of the given UTC days in the order of time, safe to modify."""
        wanted = sorted(set(days))
        found: dict[datetime, list[MeasurementPoint]] = {}
        for day in wanted:
            stored = self._days.get((device_id, day))
            if stored and stored[0] > time.monotonic():
                found[day] = stored[1]
        today = utc_day(datetime.now(timezone.utc))
        for start, end in day_spans((day for day in wanted if day not in found), self.LONGEST_QUERY_DAYS):
            rows: dict[datetime, list[MeasurementPoint]] = defaultdict(list)
            for row in await read(start, end - timedelta(microseconds=1)):
                rows[utc_day(row.timestamp)].append(row)
            for offset in range((end - start).days):
                day = start + offset * DAY
                found[day] = rows.get(day, [])
                if day < today:
                    self._store((device_id, day), found[day])
        return [replace(row) for day in wanted for row in found[day]]

    def _store(self, key: tuple[str, datetime], rows: list[MeasurementPoint]) -> None:
        self._days[key] = (time.monotonic() + self.TTL_SECONDS, rows)
        self._days.move_to_end(key)
        while len(self._days) > self.MAX_DAYS:
            self._days.popitem(last=False)
