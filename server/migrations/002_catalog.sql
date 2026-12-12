CREATE TABLE products (
    id                INTEGER PRIMARY KEY,
    sku               TEXT NOT NULL COLLATE NOCASE UNIQUE CHECK (trim(sku) <> ''),
    kind              TEXT NOT NULL CHECK (kind IN ('PHARM', 'MART')),
    name              TEXT NOT NULL CHECK (trim(name) <> ''),
    category          TEXT NOT NULL CHECK (trim(category) <> ''),
    unit              TEXT NOT NULL CHECK (trim(unit) <> ''),
    barcode           TEXT UNIQUE CHECK (trim(barcode) <> ''),
    weight_g          INTEGER CHECK (weight_g > 0),
    volume_ml         INTEGER CHECK (volume_ml > 0),
    drug_category     TEXT,
    dosage_form       TEXT,
    prescription_only INTEGER NOT NULL DEFAULT 0 CHECK (prescription_only IN (0, 1)),
    is_active         INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
    created_at        TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK (kind = 'PHARM' OR (drug_category IS NULL AND dosage_form IS NULL AND prescription_only = 0))
) STRICT;

CREATE INDEX products_name ON products(name COLLATE NOCASE);

CREATE TABLE product_batches (
    id          INTEGER PRIMARY KEY,
    product_id  INTEGER NOT NULL REFERENCES products(id),
    batch_no    TEXT NOT NULL COLLATE NOCASE CHECK (trim(batch_no) <> ''),
    expiry_date TEXT NOT NULL CHECK (length(expiry_date) = 10 AND date(expiry_date) IS expiry_date),
    cost_minor  INTEGER CHECK (cost_minor BETWEEN 0 AND 9007199254740991),
    received_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (product_id, batch_no),
    -- Composite references prevent a line or movement using another product's batch.
    UNIQUE (product_id, id)
) STRICT;

CREATE INDEX product_batches_expiry ON product_batches(product_id, expiry_date);

-- One current unit price per product and sales channel. Order lines snapshot it.
CREATE TABLE price_lists (
    product_id       INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    price_type       TEXT NOT NULL CHECK (price_type IN ('RETAIL', 'WHOLESALE')),
    unit_price_minor INTEGER NOT NULL CHECK (unit_price_minor BETWEEN 0 AND 9007199254740991),
    updated_at       TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (product_id, price_type)
) STRICT;
