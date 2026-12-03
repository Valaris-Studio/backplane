---
name: "tide-table-reader"
description: "Turns a printed harbour tide table into a plain list of high and low water times. Reach for it when someone asks whether a slipway is usable, or types \"when is slack water\" without naming a port."
---

# Tide table reader

A tide table is a grid of times and heights. This skill reads one and answers
the question people actually have: can I launch, and for how long.

## Steps

1. Ask which harbour and which day, unless both are already given.
2. Find the two high waters and the two low waters for that day.
3. Report each as a clock time with the height in metres beside it.
4. If a minimum depth was mentioned, give the window in which the water is
   deeper than that, rounded inward to the nearest ten minutes.

## Things to watch

- Tables printed in winter time need an hour added in summer.
- A day can have three turning points instead of four. Say so plainly.
- Never guess a height that is not in the table.
