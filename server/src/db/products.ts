import type { DatabaseSync } from 'node:sqlite';
import type { PriceType, Product, ProductInput } from '../../../shared/src/contracts.js';
import { AppError } from '../errors.js';
import { readSettings } from './settings.js';

function parameters(db: DatabaseSync, product: ProductInput) {
  const { edition } = readSettings(db);
  if (edition !== 'PHARM_MART' && edition !== product.kind) throw new AppError('WRONG_EDITION');
  return {
    sku: product.sku.trim(),
    kind: product.kind,
    name: product.name.trim(),
    category: product.category.trim(),
    unit: product.unit.trim(),
    barcode: product.barcode?.trim() ?? null,
    weightG: product.weightG ?? null,
    volumeMl: product.volumeMl ?? null,
    drugCategory: product.drugCategory ?? null,
    dosageForm: product.dosageForm ?? null,
    prescriptionOnly: product.prescriptionOnly ? 1 : 0,
  };
}

export function createProduct(db: DatabaseSync, input: ProductInput): number {
  const result = db.prepare(`
    INSERT INTO products (sku, kind, name, category, unit, barcode, weight_g, volume_ml,
                          drug_category, dosage_form, prescription_only)
    VALUES (:sku, :kind, :name, :category, :unit, :barcode, :weightG, :volumeMl,
            :drugCategory, :dosageForm, :prescriptionOnly)
  `).run(parameters(db, input));
  return Number(result.lastInsertRowid);
}

type ProductRow = Omit<Product, 'isActive' | 'prescriptionOnly'> & {
  isActive: number;
  prescriptionOnly: number;
};

export function getProduct(db: DatabaseSync, id: number): Product | undefined {
  const row = db.prepare(`
    SELECT id, sku, kind, name, category, unit, barcode, weight_g AS weightG,
           volume_ml AS volumeMl, drug_category AS drugCategory, dosage_form AS dosageForm,
           prescription_only AS prescriptionOnly, is_active AS isActive
    FROM products WHERE id = ?
  `).get(id) as ProductRow | undefined;
  if (!row) return undefined;
  return { ...row, prescriptionOnly: row.prescriptionOnly === 1, isActive: row.isActive === 1 };
}

export function updateProduct(db: DatabaseSync, id: number, input: ProductInput): boolean {
  // Do not reclassify stock already attached to a pharmacy or mart record.
  const result = db.prepare(`
    UPDATE products SET sku = :sku, name = :name, category = :category, unit = :unit,
      barcode = :barcode, weight_g = :weightG, volume_ml = :volumeMl, drug_category = :drugCategory,
      dosage_form = :dosageForm, prescription_only = :prescriptionOnly
    WHERE id = :id AND kind = :kind
  `).run({ id, ...parameters(db, input) });
  return result.changes === 1;
}

export function deleteProduct(db: DatabaseSync, id: number): boolean {
  // Foreign keys protect anything already referenced by batches, movements or sales.
  return db.prepare('DELETE FROM products WHERE id = ?').run(id).changes === 1;
}

export function setPrice(db: DatabaseSync, id: number, type: PriceType, minor: number): void {
  if (!Number.isSafeInteger(minor) || minor < 0) throw new AppError('INVALID_PRICE');
  db.prepare(`
    INSERT INTO price_lists (product_id, price_type, unit_price_minor) VALUES (?, ?, ?)
    ON CONFLICT (product_id, price_type) DO UPDATE SET
      unit_price_minor = excluded.unit_price_minor, updated_at = CURRENT_TIMESTAMP
  `).run(id, type, BigInt(minor));
}
