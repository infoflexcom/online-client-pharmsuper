ALTER TABLE store_settings ADD COLUMN address TEXT NOT NULL DEFAULT '' CHECK (length(address) <= 240);
ALTER TABLE store_settings ADD COLUMN phone TEXT NOT NULL DEFAULT '' CHECK (length(phone) <= 40);
ALTER TABLE store_settings ADD COLUMN tax_number TEXT NOT NULL DEFAULT '' CHECK (length(tax_number) <= 80);
ALTER TABLE store_settings ADD COLUMN receipt_footer TEXT NOT NULL DEFAULT '' CHECK (length(receipt_footer) <= 240);
ALTER TABLE store_settings ADD COLUMN tax_rate_bps INTEGER NOT NULL DEFAULT 0 CHECK (tax_rate_bps BETWEEN 0 AND 10000);
ALTER TABLE invoices ADD COLUMN tax_minor INTEGER NOT NULL DEFAULT 0 CHECK (tax_minor BETWEEN 0 AND 9007199254740991);
ALTER TABLE invoices ADD COLUMN receipt_store_name TEXT NOT NULL DEFAULT '';
ALTER TABLE invoices ADD COLUMN receipt_address TEXT NOT NULL DEFAULT '';
ALTER TABLE invoices ADD COLUMN receipt_phone TEXT NOT NULL DEFAULT '';
ALTER TABLE invoices ADD COLUMN receipt_tax_number TEXT NOT NULL DEFAULT '';
ALTER TABLE invoices ADD COLUMN receipt_footer TEXT NOT NULL DEFAULT '';
ALTER TABLE invoices ADD COLUMN receipt_currency_code TEXT NOT NULL DEFAULT 'NGN';
ALTER TABLE invoices ADD COLUMN receipt_minor_digits INTEGER NOT NULL DEFAULT 2 CHECK (receipt_minor_digits BETWEEN 0 AND 4);
ALTER TABLE invoices ADD COLUMN receipt_tax_rate_bps INTEGER NOT NULL DEFAULT 0 CHECK (receipt_tax_rate_bps BETWEEN 0 AND 10000);
UPDATE invoices SET
  receipt_store_name=(SELECT store_name FROM store_settings WHERE id=1),
  receipt_address=(SELECT address FROM store_settings WHERE id=1),
  receipt_phone=(SELECT phone FROM store_settings WHERE id=1),
  receipt_tax_number=(SELECT tax_number FROM store_settings WHERE id=1),
  receipt_footer=(SELECT receipt_footer FROM store_settings WHERE id=1),
  receipt_currency_code=(SELECT currency_code FROM store_settings WHERE id=1),
  receipt_minor_digits=(SELECT minor_digits FROM store_settings WHERE id=1),
  receipt_tax_rate_bps=(SELECT tax_rate_bps FROM store_settings WHERE id=1);
