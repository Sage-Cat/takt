import { useState } from 'react';
import type { FormEvent } from 'react';
import type { Product } from '../types';

export interface LineRow {
  productId: string;
  name: string;
  quantity: number;
  unitPrice: number;
}

interface OrderLinesProps {
  rows: LineRow[];
  products: Product[];
  disabled: boolean;
  inputError: string | null;
  onAdd: (productId: string, quantity: string) => void;
  onChangeQuantity: (productId: string, quantity: string) => void;
  onRemove: (productId: string) => void;
}

export function OrderLines({
  rows,
  products,
  disabled,
  inputError,
  onAdd,
  onChangeQuantity,
  onRemove,
}: OrderLinesProps) {
  const [productId, setProductId] = useState('');
  const [quantity, setQuantity] = useState('1');

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    onAdd(productId, quantity);
  }

  return <section aria-label="Statements">
    <h2>Statements</h2>
    <table>
      <thead><tr><th>Products</th><th>Amount</th><th>Price</th><th>Small scale</th><th>Operation</th></tr></thead>
      <tbody>{rows.map(row => <tr key={row.productId}>
        <td>{row.name}</td>
        <td><input
          type="number"
          min="1"
          step="1"
          value={row.quantity}
          disabled={disabled}
          aria-label={`${row.name}Quantity`}
          onChange={event => onChangeQuantity(row.productId, event.target.value)}
        /></td>
        <td>{row.unitPrice}Circle</td><td>{row.quantity * row.unitPrice}Circle</td>
        <td><button
          type="button"
          disabled={disabled}
          onClick={() => onRemove(row.productId)}
        >{row.name}Delete</button></td>
      </tr>)}</tbody>
    </table>
    <form aria-label="Add clarity" onSubmit={handleSubmit}>
      <label htmlFor="add-product">Products to be added</label>
      <select
        id="add-product"
        value={productId}
        disabled={disabled}
        onChange={event => setProductId(event.target.value)}
      >
        <option value="">Unselected</option>
        {products.map(product => <option key={product.id} value={product.id}>{product.name}</option>)}
      </select>
      <label htmlFor="add-quantity">Quantity to be added</label>
      <input
        id="add-quantity"
        type="number"
        min="1"
        step="1"
        value={quantity}
        disabled={disabled}
        onChange={event => setQuantity(event.target.value)}
      />
      <button type="submit" disabled={disabled}>Add clarity</button>
    </form>
    {inputError && <p role="alert">{inputError}</p>}
  </section>;
}
