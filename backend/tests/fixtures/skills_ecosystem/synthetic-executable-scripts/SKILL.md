---
name: synthetic-executable-scripts
description: Records greenhouse vent positions through the day and summarises how long each vent stayed open. Use when checking whether the automatic vents follow the temperature.
---

# Greenhouse vent log

Two small scripts do the work. Both are run directly, so both need the
executable bit when the skill is written to disk.

## Collect

```
scripts/collect_readings.sh vents.csv
```

Appends one line per vent with the current time and opening in percent.

## Summarise

```
scripts/summarise_readings.py vents.csv
```

Prints, per vent, the total minutes it spent more than half open.

Settings such as the list of vents live in `config/defaults.yaml`.
