# Inventory Synchronization / Inventory synchronization

Synchronize the storage of all warehouses in the number of copies. The number of cases received from the warehouse will be multiplied by the number of entries in the bottom row and added the number of roses. Even the same product will have different levels of storage.

Synchronize inventory for every warehouse in individual units. Convert the incoming case count using the units per case below, then add the loose units. Units per case vary by warehouse even for the same product.

| Warehouse Code / Warehouse code | 1 Number of cases / Units per case |
|----------------------------|--------------------------------|
| TOKYO | 12 |
| OSAKA | 24 |
| FUKUOKA | 6 |

`syncInventory` receives an array of warehouse codes, product codes, case numbers, and number of roses, and returns the number of warehouses and goods. Unregistered warehouse codes are error.
`syncInventory` accepts records containing a warehouse code, SKU, case count, and loose unit count, and returns the unit count for each warehouse and SKU. Unknown warehouse codes are rejected.

`node --test` So you can run the inventory sync test.
Run `node --test` to test inventory synchronization.
