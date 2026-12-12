ALTER TABLE products ADD COLUMN reorder_level INTEGER NOT NULL DEFAULT 0 CHECK (reorder_level >= 0);
ALTER TABLE orders ADD COLUMN client_key TEXT;
CREATE UNIQUE INDEX orders_client_key ON orders(client_key) WHERE client_key IS NOT NULL;
ALTER TABLE orders ADD COLUMN discount_minor INTEGER NOT NULL DEFAULT 0 CHECK (discount_minor BETWEEN 0 AND 9007199254740991);
ALTER TABLE invoices ADD COLUMN subtotal_minor INTEGER NOT NULL DEFAULT 0 CHECK (subtotal_minor BETWEEN 0 AND 9007199254740991);
ALTER TABLE invoices ADD COLUMN discount_minor INTEGER NOT NULL DEFAULT 0 CHECK (discount_minor BETWEEN 0 AND 9007199254740991);
ALTER TABLE returns ADD COLUMN reason_code TEXT NOT NULL DEFAULT 'OTHER' CHECK (reason_code IN ('DAMAGED','EXPIRED','WRONG_ITEM','CUSTOMER_CHANGE','OTHER'));
ALTER TABLE returns ADD COLUMN refund_method TEXT NOT NULL DEFAULT 'CASH' CHECK (refund_method IN ('CASH','CARD','TRANSFER','MOBILE'));
ALTER TABLE return_items ADD COLUMN restock INTEGER NOT NULL DEFAULT 1 CHECK (restock IN (0,1));
ALTER TABLE return_items ADD COLUMN batch_id INTEGER REFERENCES product_batches(id);

CREATE TABLE suppliers (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL CHECK (trim(name) <> ''),
  phone TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
) STRICT;
CREATE TABLE purchases (
  id INTEGER PRIMARY KEY,
  purchase_number TEXT NOT NULL UNIQUE,
  supplier_id INTEGER REFERENCES suppliers(id),
  received_by INTEGER NOT NULL REFERENCES users(id),
  received_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  note TEXT
) STRICT;
CREATE TABLE purchase_items (
  id INTEGER PRIMARY KEY,
  purchase_id INTEGER NOT NULL REFERENCES purchases(id),
  product_id INTEGER NOT NULL REFERENCES products(id),
  batch_id INTEGER REFERENCES product_batches(id),
  quantity INTEGER NOT NULL CHECK (quantity BETWEEN 1 AND 9007199254740991),
  unit_cost_minor INTEGER NOT NULL CHECK (unit_cost_minor BETWEEN 0 AND 9007199254740991),
  line_total_minor INTEGER GENERATED ALWAYS AS (quantity * unit_cost_minor) STORED,
  FOREIGN KEY (product_id, batch_id) REFERENCES product_batches(product_id, id)
) STRICT;
CREATE INDEX purchases_time ON purchases(received_at);
CREATE INDEX purchase_items_purchase ON purchase_items(purchase_id);
ALTER TABLE stock_movements ADD COLUMN purchase_item_id INTEGER REFERENCES purchase_items(id);
CREATE INDEX products_reorder ON products(is_active, reorder_level);

CREATE TRIGGER purchase_source BEFORE INSERT ON stock_movements
WHEN NEW.movement_type = 'RECEIPT' AND NOT EXISTS (
  SELECT 1 FROM purchase_items WHERE id = NEW.purchase_item_id AND product_id = NEW.product_id
    AND (batch_id IS NULL OR batch_id = NEW.batch_id)
)
BEGIN SELECT RAISE(ABORT, 'PURCHASE_SOURCE_MISMATCH'); END;
CREATE TABLE order_requests (
  order_id INTEGER PRIMARY KEY REFERENCES orders(id),
  request_hash TEXT NOT NULL CHECK (length(request_hash)=64)
) STRICT;
