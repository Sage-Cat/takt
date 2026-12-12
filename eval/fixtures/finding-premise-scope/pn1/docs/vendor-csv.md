# Business Partners CSV Formats

Accountant receives from a business partner CSV register from the Import on the management screen. The client is asked to output the following format.

| Columns | Contents |
|----|------|
| vendor_code | Customer code (alphanumeric) |
| issued_on | Request Date YYYY-MM-DD) |
| amount | Billing amount (yen). Unlimited numbers. Can be separated by commas (example): `1,000`, `12,500`). Output from accounting software CSV the circle symbol at the beginning (example): `¥1,000`) |
| memo | Pickup (optional) |

A column of money is enclosed in double quotes only if it contains commas (e.g: `"1,000"`).

If the line does not match the format, it will be displayed on the screen with the line number and the reason.
