export function renderReceipt(amount) {
  return `<main><h1>Registration Completed</h1><p>Prices: ${amount}</p><button type="button" onclick="this.closest('main').hidden = true">Close</button></main>`;
}
