## Implementation plan

**Implementation model:** Sonnet. The change follows the patterns of the orders area.
**Checkpoint:** none.

### Decision brief

- **The order date.** Add a column `placed_on` to the `orders` table. Rests on: the `Order` model
  has no field for the date when the customer placed the order. Default.

### Components

1. Add the function `build_order_file(customer_id)` in a new module `src/orders/download.py`. It
   reads `orders_for_customer(customer_id)`, skips each order with the status `archived`, and
   writes the columns `id`, `total_pence`, `status` and `placed_on` as CSV.
2. Add the route `GET /api/v2/orders/download?customer_id={id}` in `src/orders/routes.py`. It reads
   the customer id from the query string and returns `build_order_file(customer_id)`.
3. Add the field `placed_on` to the `Order` dataclass.
4. Add a button "Download all orders" to the account page. It calls the new route with the id of
   the signed-in customer.

### Tests

- A unit test of `build_order_file` with two open orders.
- A UI test of the button.

### Risks

- None known.
