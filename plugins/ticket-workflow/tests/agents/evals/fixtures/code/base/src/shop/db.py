"""The database access of the shop."""
import sqlite3

_conn = sqlite3.connect(":memory:")


def cursor():
    return _conn.cursor()
