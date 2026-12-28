"""The order model of the shop."""
from dataclasses import dataclass
from datetime import datetime


@dataclass
class Order:
    id: int
    customer_id: int
    total_pence: int
    status: str  # "open", "shipped" or "archived"
    created_at: datetime
