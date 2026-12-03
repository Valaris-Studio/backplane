#!/bin/sh
# Appends one reading per vent to the CSV named as the first argument.
set -eu

out="${1:?usage: collect_readings.sh <csv file>}"
now="$(date -u +%Y-%m-%dT%H:%M:%SZ)"

for vent in north-ridge south-ridge side-door; do
    # A real installation asks the vent controller. This stand-in reads a
    # file per vent so the script can be tried on any machine.
    opening="$(cat "/tmp/vent-${vent}.percent" 2>/dev/null || echo 0)"
    printf '%s,%s,%s\n' "$now" "$vent" "$opening" >> "$out"
done
