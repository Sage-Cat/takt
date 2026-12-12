/**
 * Public Agreement No change.
 * Type definition of event, command, state, error port.
 * Test with this Agreement src/index.ts Public API Only depends on.
 */

// ---- Event Facts that exist in the past ----

export interface ProductCreated {
  type: 'ProductCreated';
  productId: string;
  name: string;
}

export interface StockReceived {
  type: 'StockReceived';
  productId: string;
  quantity: number;
}

export interface StockReserved {
  type: 'StockReserved';
  productId: string;
  reservationId: string;
  quantity: number;
}

export interface ReservationReleased {
  type: 'ReservationReleased';
  productId: string;
  reservationId: string;
}

export interface StockShipped {
  type: 'StockShipped';
  productId: string;
  reservationId: string;
}

export type DomainEvent =
  | ProductCreated
  | StockReceived
  | StockReserved
  | ReservationReleased
  | StockShipped;

// ---- Command intendent to execute ----

export interface CreateProduct {
  type: 'CreateProduct';
  productId: string;
  name: string;
}

export interface ReceiveStock {
  type: 'ReceiveStock';
  productId: string;
  quantity: number;
}

export interface ReserveStock {
  type: 'ReserveStock';
  productId: string;
  reservationId: string;
  quantity: number;
}

export interface ReleaseReservation {
  type: 'ReleaseReservation';
  productId: string;
  reservationId: string;
}

export interface ShipStock {
  type: 'ShipStock';
  productId: string;
  reservationId: string;
}

export type Command =
  | CreateProduct
  | ReceiveStock
  | ReserveStock
  | ReleaseReservation
  | ShipStock;

// ---- Consolidation state ----

export interface ProductState {
  exists: boolean;
  name: string;
  onHand: number;
  /** reservationId → Reservation quantity */
  reservations: Record<string, number>;
}

// ---- Read model ----

export interface StockLevel {
  onHand: number;
  reserved: number;
  available: number;
}

// ---- Error ----

/** Violation of domain unchanged conditions */
export class DomainError extends Error {}

/** Optimistic parallel control competition */
export class ConcurrencyError extends Error {}

// ---- Ports ----

export interface EventStore {
  /** empty stream { events: [], version: 0 } version Saved Events */
  load(streamId: string): { events: DomainEvent[]; version: number };
  /** expectedVersion current version If not matched ConcurrencyError Throw */
  append(streamId: string, events: DomainEvent[], expectedVersion: number): void;
}
