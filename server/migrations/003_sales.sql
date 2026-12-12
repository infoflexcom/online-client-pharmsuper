CREATE TABLE customers (
    id         INTEGER PRIMARY KEY,
    name       TEXT NOT NULL CHECK (trim(name) <> ''),
    phone      TEXT,
    email      TEXT,
    address    TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
) STRICT;

CREATE INDEX customers_phone ON customers(phone);

CREATE TABLE orders (
    id           INTEGER PRIMARY KEY,
    order_number TEXT NOT NULL UNIQUE CHECK (trim(order_number) <> ''),
    customer_id  INTEGER REFERENCES customers(id),
    price_type   TEXT NOT NULL CHECK (price_type IN ('RETAIL', 'WHOLESALE')),
    status       TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'PENDING', 'INVOICED', 'CANCELLED')),
    created_by   INTEGER NOT NULL REFERENCES users(id),
    created_at   TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
) STRICT;

CREATE INDEX orders_status_time ON orders(status, created_at);
CREATE INDEX orders_customer ON orders(customer_id);

CREATE TABLE order_items (
    id               INTEGER PRIMARY KEY,
    order_id         INTEGER NOT NULL REFERENCES orders(id),
    product_id       INTEGER NOT NULL REFERENCES products(id),
    batch_id         INTEGER,
    quantity         INTEGER NOT NULL CHECK (quantity BETWEEN 1 AND 9007199254740991),
    unit_price_minor INTEGER NOT NULL CHECK (unit_price_minor BETWEEN 0 AND 9007199254740991 / quantity),
    line_total_minor INTEGER GENERATED ALWAYS AS (quantity * unit_price_minor) STORED,
    FOREIGN KEY (product_id, batch_id) REFERENCES product_batches(product_id, id)
) STRICT;

CREATE INDEX order_items_order ON order_items(order_id);
CREATE INDEX order_items_product ON order_items(product_id, batch_id);

CREATE TABLE invoices (
    id             INTEGER PRIMARY KEY,
    invoice_number TEXT NOT NULL UNIQUE CHECK (trim(invoice_number) <> ''),
    order_id       INTEGER NOT NULL UNIQUE REFERENCES orders(id),
    total_minor    INTEGER NOT NULL CHECK (total_minor BETWEEN 0 AND 9007199254740991),
    status         TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'PAID', 'VOID')),
    issued_by      INTEGER NOT NULL REFERENCES users(id),
    issued_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
) STRICT;

CREATE TABLE payments (
    id           INTEGER PRIMARY KEY,
    invoice_id   INTEGER NOT NULL REFERENCES invoices(id),
    method       TEXT NOT NULL CHECK (method IN ('CASH', 'CARD', 'TRANSFER', 'MOBILE')),
    amount_minor INTEGER NOT NULL CHECK (amount_minor BETWEEN 1 AND 9007199254740991),
    reference    TEXT,
    received_by  INTEGER NOT NULL REFERENCES users(id),
    received_at  TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
) STRICT;

CREATE INDEX payments_invoice ON payments(invoice_id);
CREATE INDEX payments_time ON payments(received_at);

CREATE TABLE returns (
    id            INTEGER PRIMARY KEY,
    return_number TEXT NOT NULL UNIQUE CHECK (trim(return_number) <> ''),
    invoice_id    INTEGER NOT NULL REFERENCES invoices(id),
    refund_minor  INTEGER NOT NULL CHECK (refund_minor BETWEEN 0 AND 9007199254740991),
    reason        TEXT,
    processed_by  INTEGER NOT NULL REFERENCES users(id),
    returned_at   TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
) STRICT;

CREATE INDEX returns_invoice ON returns(invoice_id);

CREATE TABLE return_items (
    id            INTEGER PRIMARY KEY,
    return_id     INTEGER NOT NULL REFERENCES returns(id),
    order_item_id INTEGER NOT NULL REFERENCES order_items(id),
    quantity      INTEGER NOT NULL CHECK (quantity BETWEEN 1 AND 9007199254740991),
    refund_minor  INTEGER NOT NULL CHECK (refund_minor BETWEEN 0 AND 9007199254740991),
    UNIQUE (return_id, order_item_id)
) STRICT;
