# Order Management

This is an internal order management app. You can check the contents of your order now.
`src/routes/` to the screen,`src/features/orders/` Custom moulds to API put down the display parts.

`npm install` Later `npm run dev` Start with,`npm run build` Type inspection and build.
Development hosts are `/api` Provides. The backend implementation is out of the scope of this project.

- `GET /api/orders/:id`: `Order`
- `GET /api/customers`: `Customer[]`
- `GET /api/products`: `Product[]`
- `PUT /api/orders/:id`: `Order` Received and confirmed `Order` return. Not failing 2xx.

The price is an integer yen with tax `standard` / `partner` There is a price category,
Per item `prices` has the unit price of each category. The order details are the goods ID and save the quantity.
`/orders/42` Open directly and order 42 Display.
