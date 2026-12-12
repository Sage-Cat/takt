# Manage billing statements

Before adding the amount to the list, the shop owner has registered the details on the management screen of his/her store.
`node src/server.mjs` Start with,`http://127.0.0.1:8080/` Open.
Enter the customer, date, and amount in the registration field 0 Accepts more integers. The upper limit is 9,007,199,254,740,991 It is a circle.
Were going to go through all the numbers in the list,`invoices.json` Save.
The same customer, date, and amount cannot be duplicated `schema/invoices.json` Contact Us.
The statement is received from the business partner when it is written on the management screen CSV Register by importing the file.

Total screen from before change `/summary`  `formatYen` Shows the amount.
This helper is rounded down to a decimal point to display the circle unit.

Each line in the list is displayed in the order of the customer, date, and amount. The amount is the same as the total screen `formatYen` Im going to use it.
Sign up and save ID and the total screen count will not be changed.

## CSV Contact Us

This operation is provided before adding the amount to the list.
`node src/import-csv.mjs vendor.csv` Register the statement received from the business partner.
First line `customer,date,amount`, The following lines are customer, date, and amount.
Prices 0 Minimum number of points 2 digits. No new lines or commas are included on the customer and date. No quotes are allowed.
Existing Samples `examples/vendor.csv` It is the same as the management screen. It saves the amount and registration order after importing, and handles duplicate statements.
