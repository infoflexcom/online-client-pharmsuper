-- Quantities are signed deltas in the product's smallest tracked unit.
CREATE TABLE stock_movements (
    id             INTEGER PRIMARY KEY,
    product_id     INTEGER NOT NULL REFERENCES products(id),
    batch_id       INTEGER,
    movement_type  TEXT NOT NULL CHECK (movement_type IN ('OPENING', 'RECEIPT', 'SALE', 'RETURN', 'ADJUSTMENT')),
    quantity_delta INTEGER NOT NULL CHECK (quantity_delta <> 0
                    AND quantity_delta BETWEEN -9007199254740991 AND 9007199254740991),
    order_item_id  INTEGER REFERENCES order_items(id),
    return_item_id INTEGER REFERENCES return_items(id),
    created_by     INTEGER REFERENCES users(id),
    created_at     TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (product_id, batch_id) REFERENCES product_batches(product_id, id),
    CHECK (movement_type = 'ADJUSTMENT'
        OR (movement_type = 'SALE' AND quantity_delta < 0)
        OR (movement_type IN ('OPENING', 'RECEIPT', 'RETURN') AND quantity_delta > 0)),
    CHECK ((movement_type = 'SALE') = (order_item_id IS NOT NULL)),
    CHECK ((movement_type = 'RETURN') = (return_item_id IS NOT NULL))
) STRICT;

CREATE INDEX stock_movements_product ON stock_movements(product_id, batch_id, created_at);

CREATE TRIGGER stock_pharmacy_batch BEFORE INSERT ON stock_movements
WHEN NEW.batch_id IS NULL AND (SELECT kind FROM products WHERE id = NEW.product_id) = 'PHARM'
BEGIN
    SELECT RAISE(ABORT, 'BATCH_REQUIRED');
END;

-- A sale or restock must refer to the same goods as the original order line.
CREATE TRIGGER stock_source BEFORE INSERT ON stock_movements
WHEN NEW.movement_type IN ('SALE', 'RETURN') AND NOT EXISTS (
    SELECT 1 FROM order_items
    WHERE id = coalesce(NEW.order_item_id, (SELECT order_item_id FROM return_items WHERE id = NEW.return_item_id))
      AND product_id = NEW.product_id AND (batch_id IS NULL OR batch_id = NEW.batch_id)
)
BEGIN
    SELECT RAISE(ABORT, 'STOCK_SOURCE_MISMATCH');
END;

CREATE VIEW stock_on_hand AS
    SELECT product_id, batch_id, sum(quantity_delta) AS quantity
    FROM stock_movements GROUP BY product_id, batch_id;

-- Record an action and reference, not request bodies, credentials or row dumps.
CREATE TABLE audit_logs (
    id          INTEGER PRIMARY KEY,
    user_id     INTEGER REFERENCES users(id),
    device_id   INTEGER REFERENCES registered_devices(id),
    action      TEXT NOT NULL CHECK (trim(action) <> ''),
    entity_type TEXT NOT NULL CHECK (trim(entity_type) <> ''),
    entity_id   TEXT,
    created_at  TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
) STRICT;

CREATE INDEX audit_logs_user_time ON audit_logs(user_id, created_at);
CREATE INDEX audit_logs_entity ON audit_logs(entity_type, entity_id);

-- Corrections are new entries, not edits of the original event.
CREATE TRIGGER stock_no_update BEFORE UPDATE ON stock_movements
BEGIN SELECT RAISE(ABORT, 'STOCK_APPEND_ONLY'); END;
CREATE TRIGGER stock_no_delete BEFORE DELETE ON stock_movements
BEGIN SELECT RAISE(ABORT, 'STOCK_APPEND_ONLY'); END;
CREATE TRIGGER audit_no_update BEFORE UPDATE ON audit_logs
BEGIN SELECT RAISE(ABORT, 'AUDIT_APPEND_ONLY'); END;
CREATE TRIGGER audit_no_delete BEFORE DELETE ON audit_logs
BEGIN SELECT RAISE(ABORT, 'AUDIT_APPEND_ONLY'); END;
