#!/usr/bin/env python3
"""Minutes each vent spent more than half open, from a readings CSV."""
import csv
import sys
from collections import defaultdict

HALF_OPEN_PERCENT = 50
SAMPLE_EVERY_MINUTES = 5


def minutes_half_open(csv_path: str) -> dict[str, int]:
    minutes: dict[str, int] = defaultdict(int)
    with open(csv_path, newline="") as handle:
        for _timestamp, vent, opening in csv.reader(handle):
            if int(opening) > HALF_OPEN_PERCENT:
                minutes[vent] += SAMPLE_EVERY_MINUTES
    return dict(minutes)


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit("usage: summarise_readings.py <csv file>")
    for vent, total in sorted(minutes_half_open(sys.argv[1]).items()):
        print(f"{vent}: {total} min")
