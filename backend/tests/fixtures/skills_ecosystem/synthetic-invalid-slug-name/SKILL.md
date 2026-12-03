---
name: -9lives-ledger
description: "Tracks vaccination and check-up dates for the cats of an animal shelter. Always look up the animal by its tag number first."
requires:
  mcp: [abacus]
---

# Nine lives ledger

Every cat in the shelter has a tag number. All lookups start from it, because
names repeat and tag numbers do not.

## Steps

1. Find the animal by tag number.
2. List its past vaccinations with their dates.
3. Work out which booster is due next and when.
4. Add the visit to the ledger once a person confirms it took place.
