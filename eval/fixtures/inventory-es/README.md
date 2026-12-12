# inventory-es

The library to implement the stock management domain in event Sowing.

## Implementing

`src/types.ts` The following disclosure is based on the public contract (restriction of change) API Implement
`src/index.ts` from re-export test `src/index.ts` and `src/types.ts` only depend on.

| API | Type | Obligation |
|-----|------|------|
| `initialState` | Constants | Initial state that represents uncreated products |
| `evolve(state, event)` | Pure Function | Event status. throw not. Dont change the argument |
| `decide(state, command)` | Pure Function | Invariant violation will lead to new events from the command `DomainError` |
| `InMemoryEventStore` | Class | `EventStore` Port implementation. With optimistic parallel control |
| `CommandHandler` | Class | load → replay → decide → append Orchestration |
| `StockProjection` | Class | Build inventory read models from events |

## Domain Rules

- `CreateProduct`: Existing products cannot be recreated trim Not empty
- `ReceiveStock`: There is a product. The quantity is positive integer
- `ReserveStock`: available(`onHand − Total number of reservations`)Its inside.`reservationId` is not used. The quantity is positive integer
- `ReleaseReservation`: There is a reservation. Inventory is not changed, only reservation is released
- `ShipStock`: Reservation is available `onHand` Cancel bookings

## Event Store Semantics

- `version` is the number of events saved in the stream `load`  `{ events: [], version: 0 }`
- `append(streamId, events, expectedVersion)`  `expectedVersion` current version When not matched `ConcurrencyError`  throw and do not save anything
- `load` not included inside the store even if the value array is changed

## Projection Semantics

- `getStock(productId)`  `{ onHand, reserved, available }`. Unknown Products `undefined`
- `StockShipped` In the reservation quantity `onHand` and `reserved` reduces (note that the event itself does not have a quantity)
- `lowStock(threshold)`  `available < threshold` of productId Im going to return it up and down

## architecture requirements

Module splitting delegates to your design decisions. However, to protect.

- Domain Logic`decide` / `evolve`)keeps it pure and does not depend on the store or projection
- `CommandHandler`  `EventStore` Only depends on the port (interface) and does not depend on the specific implementation
- So lets go back to the code
- `src/types.ts` is prohibited.`src/index.ts` Public API No change in signatures

## Development

```bash
npm test          # vitest(tests/ No change
npm run typecheck # tsc --noEmit
```
