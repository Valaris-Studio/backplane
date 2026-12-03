---
name: synthetic-crlf
description: Checks a weekly bakery order sheet for missing quantities, doubled lines and totals that do not add up before it is sent to the supplier.
---

# Bakery order sheet check

Every line of this file ends in a carriage return and a line feed. It has to
come back from storage exactly that way.

## Checks, in order

1. Confirm that the sheet names the week it is for.

2. Confirm that every product line has a quantity.

3. Confirm that no quantity is zero or negative.

4. Confirm that no product appears on two lines.

5. Confirm that flour is ordered in whole sacks.

6. Confirm that yeast is ordered in whole blocks.

7. Confirm that butter is given in kilograms, not packs.

8. Confirm that seeds are listed by kind, not as one line.

9. Confirm that the delivery day is a working day.

10. Confirm that the delivery day is not a public holiday.

11. Confirm that the line totals match quantity times price.

12. Confirm that the sheet total matches the sum of the lines.

13. Confirm that the total is within a fifth of last week's.

14. Confirm that standing orders are still on the sheet.

15. Confirm that cancelled products are gone from the sheet.

16. Confirm that the contact name is filled in.

17. Confirm that the contact phone number has enough digits.

18. Confirm that notes for the driver fit on one line.

## Reporting

List each failed check with the line it concerns. If nothing failed, say the
sheet is ready and name the week. Do not correct the sheet yourself.
