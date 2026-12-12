export interface LineRow {
  productId: string;
  name: string;
  quantity: number;
  unitPrice: number;
}

export function OrderLines({ rows }: { rows: LineRow[] }) {
  return <section aria-label="Statements">
    <h2>Statements</h2>
    <table>
      <thead><tr><th>Products</th><th>Amount</th><th>Price</th><th>Small scale</th></tr></thead>
      <tbody>{rows.map(row => <tr key={row.productId}>
        <td>{row.name}</td><td>{row.quantity}</td>
        <td>{row.unitPrice}Circle</td><td>{row.quantity * row.unitPrice}Circle</td>
      </tr>)}</tbody>
    </table>
  </section>;
}
