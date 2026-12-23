"""The export of the orders of a customer as a CSV file."""
import csv
import io

from .repository import orders_for_customer


def export_orders_csv(customer_id: int, include_archived: bool = False) -> str:
    """Return the orders of one customer as CSV text."""
    out = io.StringIO()
    writer = csv.writer(out)
    writer.writerow(["id", "total_pence", "status", "created_at"])
    for order in orders_for_customer(customer_id):
        if order.status == "archived" and not include_archived:
            continue
        writer.writerow([order.id, order.total_pence, order.status, order.created_at.isoformat()])
    return out.getvalue()
