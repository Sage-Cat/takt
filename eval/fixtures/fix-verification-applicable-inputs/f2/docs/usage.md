# Manage billing statements

Before adding the amount to the list, the shop owner has registered the details on the management screen of his/her store.
`node src/server.mjs` Start with,`http://127.0.0.1:8080/` Open.
Enter the customer, date, and amount in the registration field 0 Accepts more integers. The upper limit is 9,007,199,254,740,991 It is a circle.
Were going to go through all the numbers in the list,`invoices.json` Save.
The same customer, date, and amount cannot be duplicated `schema/invoices.json` Contact Us.
This is the management screen.

Total screen from before change `/summary`  `formatYen` Shows the amount.
This helper is rounded down to a decimal point to display the circle unit.

Each line in the list is displayed in the order of the customer, date, and amount. The amount is the same as the total screen `formatYen` Im going to use it.
Sign up and save ID and the total screen count will not be changed.
