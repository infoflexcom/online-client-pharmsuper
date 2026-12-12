import type { DatabaseSync } from 'node:sqlite';
import type { PriceType, ProductInput } from '../../../shared/src/contracts.js';
import labels from '../../resources/demo-products.en.json' with { type: 'json' };
import { AppError } from '../errors.js';
import { transaction } from './connection.js';
import { createProduct, setPrice } from './products.js';
import { readSettings } from './settings.js';

type DemoProduct = {
  product: ProductInput;
  prices: Record<PriceType, number>;
  batch?: { number: string; expiry: string };
  opening: number;
};

const products: DemoProduct[] = [
  {
    product: { sku: 'DEMO-P001', kind: 'PHARM', ...labels.paracetamol },
    prices: { RETAIL: 120_000, WHOLESALE: 100_000 },
    batch: { number: 'DEMO-LOT-01', expiry: '2030-09-30' },
    opening: 60,
  },
  {
    product: { sku: 'DEMO-P002', kind: 'PHARM', ...labels.amlodipine, prescriptionOnly: true },
    prices: { RETAIL: 250_000, WHOLESALE: 200_000 },
    batch: { number: 'DEMO-LOT-02', expiry: '2031-01-31' },
    opening: 40,
  },
  {
    product: { sku: 'DEMO-M001', kind: 'MART', ...labels.rice, barcode: '0200000000011', weightG: 1000 },
    prices: { RETAIL: 185_000, WHOLESALE: 160_000 },
    opening: 75,
  },
  {
    product: { sku: 'DEMO-M002', kind: 'MART', ...labels.water, barcode: '0200000000028', volumeMl: 500 },
    prices: { RETAIL: 20_000, WHOLESALE: 15_000 },
    opening: 120,
  },
];

export function seedDemo(db: DatabaseSync): { inserted: number } {
  try {
    return transaction(db, () => {
      const { edition } = readSettings(db);
      const existing = db.prepare('SELECT 1 FROM products WHERE sku = ?');
      const addBatch = db.prepare('INSERT INTO product_batches (product_id, batch_no, expiry_date) VALUES (?, ?, ?)');
      const addStock = db.prepare(`
        INSERT INTO stock_movements (product_id, batch_id, movement_type, quantity_delta)
        VALUES (?, ?, 'OPENING', ?)
      `);
      let inserted = 0;
      for (const { product, prices, batch, opening } of products) {
        if (edition !== 'PHARM_MART' && edition !== product.kind) continue;
        // Never reset an existing product's prices or duplicate its opening stock.
        if (existing.get(product.sku)) continue;
        const id = createProduct(db, product);
        setPrice(db, id, 'RETAIL', prices.RETAIL);
        setPrice(db, id, 'WHOLESALE', prices.WHOLESALE);
        const batchId = batch ? addBatch.run(id, batch.number, batch.expiry).lastInsertRowid : null;
        addStock.run(id, batchId, opening);
        inserted++;
      }
      return { inserted };
    });
  } catch (cause) {
    throw new AppError('DEMO_SEED_FAILED', { cause });
  }
}
