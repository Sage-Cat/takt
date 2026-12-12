import type { Customer } from '../types';

export function CustomerCard({ customer }: { customer: Customer }) {
  return <section aria-label="Clients">
    <h2>Clients</h2>
    <p>{customer.name}</p>
    <p>Price category: {customer.priceGroup}</p>
  </section>;
}
