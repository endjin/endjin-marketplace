"""The HTTP routes of the orders area."""
from .export import export_orders_csv
from .web import route, current_user, forbidden


@route("GET", "/api/orders/export")
def get_export(request):
    user = current_user(request)
    if user is None:
        return forbidden()
    return export_orders_csv(user.customer_id)
