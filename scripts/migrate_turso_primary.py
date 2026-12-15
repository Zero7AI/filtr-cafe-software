import json
import sys
import urllib.error
import urllib.request

sys.stdout.reconfigure(encoding="utf-8")

TURSO_URL = "https://filtr-backup-db-filtr-coffee.aws-ap-south-1.turso.io/v2/pipeline"
TURSO_TOKEN = "eyJhbGciOiJFZERTQSIsInR5cCI6IkpXVCJ9.eyJhIjoicnciLCJpYXQiOjE3OTQ5MDc0NzMsImlkIjoiMDFhMWU4ZDEtZDIwMS03NDY2LTgyZTEtZjlhZGJjOTljYzkzIiwia2lkIjoidFdRNTFoaFNrcGJpN19CMms4bWlQWklGVGV3bE1fTGt2VVl0UldVQWhpcyIsInJpZCI6ImZkMTgwNmQzLTJlMGYtNDNlNS1hODg4LWZmNjk4YjUzZjMzYSJ9.9Gxe_yTP8gOYtWOZ2QyPh_T6XIluOAJbfN8S0LF7ludxFGyKVqsOmVBhMswXbGoKb7nx_joW7zbxlygq-7RQAQ"


def to_arg(val):
    if val is None:
        return {"type": "null"}
    if isinstance(val, bool):
        return {"type": "integer", "value": "1" if val else "0"}
    if isinstance(val, int):
        return {"type": "integer", "value": str(val)}
    if isinstance(val, float):
        return {"type": "float", "value": val}
    return {"type": "text", "value": str(val)}


def execute_batch(stmts):
    requests = [
        {
            "type": "execute",
            "stmt": {
                "sql": sql,
                "args": [to_arg(a) for a in (args or [])],
            },
        }
        for sql, args in stmts
    ]
    requests.append({"type": "close"})
    payload = json.dumps({"requests": requests}).encode("utf-8")
    req = urllib.request.Request(
        TURSO_URL,
        data=payload,
        headers={
            "Authorization": f"Bearer {TURSO_TOKEN}",
            "Content-Type": "application/json",
        },
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=30) as resp:
        data = json.loads(resp.read().decode("utf-8"))
    results = []
    for idx, res in enumerate(data.get("results", [])):
        if res.get("type") == "error":
            raise RuntimeError(f"Turso SQL error on stmt #{idx}: {res.get('error')}")
        if res.get("type") == "ok" and "result" in res.get("response", {}):
            r = res["response"]["result"]
            cols = [c["name"] for c in r.get("cols", [])]
            rows = [
                {cols[i]: cell.get("value") for i, cell in enumerate(row)}
                for row in r.get("rows", [])
            ]
            results.append(rows)
    return results


def main():
    print("1. Creating read-saving indexes & auxiliary tables in Turso (zero-deletion)...")
    ddl_stmts = [
        ("CREATE INDEX IF NOT EXISTS idx_orders_timestamp ON orders(timestamp DESC)", None),
        ("CREATE INDEX IF NOT EXISTS idx_order_items_order_id ON order_items(order_id)", None),
        ("CREATE INDEX IF NOT EXISTS idx_inventory_orders_timestamp ON inventory_orders(timestamp DESC)", None),
        ("CREATE INDEX IF NOT EXISTS idx_inventory_order_items_order_id ON inventory_order_items(order_id)", None),
        ("CREATE INDEX IF NOT EXISTS idx_inventory_usage_menu_id ON inventory_usage(menu_item_id)", None),
        ("CREATE INDEX IF NOT EXISTS idx_sync_metadata_updated_at ON sync_metadata(updated_at DESC)", None),
        (
            "CREATE TABLE IF NOT EXISTS order_sequences ("
            "date_part TEXT PRIMARY KEY, "
            "last_seq INTEGER NOT NULL DEFAULT 1000"
            ")",
            None,
        ),
        (
            "CREATE TABLE IF NOT EXISTS story_photos ("
            "file_name TEXT PRIMARY KEY, "
            "content_type TEXT DEFAULT 'image/jpeg', "
            "data_base64 TEXT NOT NULL, "
            "updated_at TEXT"
            ")",
            None,
        ),
    ]
    execute_batch(ddl_stmts)
    print("   Indexes & tables ready.")

    print("2. Soft-disabling 6 legacy duplicate menu_items (preserving all rows & history)...")
    execute_batch(
        [
            ("UPDATE menu_items SET is_available = 0 WHERE id IN (17, 18, 23, 24, 31, 32)", None),
        ]
    )

    print("3. Seeding order_sequences from existing orders and sync_metadata['order_sequence']...")
    rows = execute_batch(
        [
            ("SELECT order_id FROM orders WHERE order_id LIKE 'FLT-%-%'", None),
            ("SELECT value FROM sync_metadata WHERE key = 'order_sequence' LIMIT 1", None),
        ]
    )
    max_by_date = {}
    for row in rows[0]:
        oid = row.get("order_id") or ""
        parts = oid.split("-")
        if len(parts) == 3 and len(parts[1]) == 8 and parts[1].isdigit() and parts[2].isdigit():
            date_part = parts[1]
            seq = int(parts[2])
            if seq > max_by_date.get(date_part, 1000):
                max_by_date[date_part] = seq

    if rows[1]:
        raw_seq_json = rows[1][0].get("value") or ""
        try:
            seq_map = json.loads(raw_seq_json)
            if isinstance(seq_map, dict):
                for k, v in seq_map.items():
                    if isinstance(k, str) and len(k) == 8 and k.isdigit():
                        seq = int(v)
                        if seq > max_by_date.get(k, 1000):
                            max_by_date[k] = seq
        except Exception as e:
            print(f"   Warning parsing order_sequence metadata: {e}")

    seed_stmts = [
        (
            "INSERT INTO order_sequences (date_part, last_seq) VALUES (?, ?) "
            "ON CONFLICT(date_part) DO UPDATE SET last_seq = MAX(last_seq, excluded.last_seq)",
            [date_part, seq],
        )
        for date_part, seq in sorted(max_by_date.items())
    ]
    if seed_stmts:
        for i in range(0, len(seed_stmts), 100):
            execute_batch(seed_stmts[i : i + 100])
    print(f"   Seeded {len(seed_stmts)} date sequences.")

    print("4. Verifying Turso state...")
    verify = execute_batch(
        [
            ("SELECT name FROM sqlite_master WHERE type='index' AND name LIKE 'idx_%' ORDER BY name", None),
            ("SELECT COUNT(*) as total, SUM(CASE WHEN is_available = 1 THEN 1 ELSE 0 END) as avail FROM menu_items", None),
            ("SELECT COUNT(*) as cnt FROM orders", None),
            ("SELECT COUNT(*) as cnt FROM order_sequences", None),
        ]
    )
    indexes = [r["name"] for r in verify[0]]
    menu_stats = verify[1][0]
    orders_cnt = verify[2][0]["cnt"]
    seq_cnt = verify[3][0]["cnt"]
    print(f"   Indexes ({len(indexes)}): {indexes}")
    print(f"   menu_items: total={menu_stats['total']}, available={menu_stats['avail']}")
    print(f"   orders: {orders_cnt}")
    print(f"   order_sequences: {seq_cnt}")
    print("[SUCCESS] Turso primary migration prep complete with ZERO data deletion.")


if __name__ == "__main__":
    main()
