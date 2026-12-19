import fs from 'node:fs';
import path from 'node:path';
import { computeMovingAverageCost } from '../server/erp/costing.mjs';
import { StockLedgerStore } from '../server/erp/ledger-store.mjs';
import { DocumentService } from '../server/erp/document-service.mjs';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const { scenarios } = JSON.parse(fs.readFileSync(path.join(ROOT, 'eval', 'audit-scenarios.json'), 'utf8'));

const ADMIN = { userId: 'eval-admin', role: 'ADMIN', allowedWarehouses: ['*'] };
const EAST = { userId: 'eval-east', role: 'WAREHOUSE_MANAGER', allowedWarehouses: ['WH-EAST'] };
const AUDITOR = { userId: 'eval-aud', role: 'AUDITOR', allowedWarehouses: ['*'] };

let passed = 0;
let discrepancies = 0;

for (const sc of scenarios) {
  let ok = false;
  if (sc.kind === 'costing') {
    const actual = computeMovingAverageCost(sc.currentQty, sc.currentAvg, sc.delta, sc.unitCost);
    ok = Math.abs(actual - sc.expectedAvg) < 0.01;
  } else {
    const store = new StockLedgerStore({ seedEmpty: true });
    const svc = new DocumentService(store);
    if (sc.action === 'inbound_post') {
      const d = svc.createDocument(ADMIN, { type: 'INBOUND', warehouseId: 'WH-EAST', sku: 'SKU-1', qty: 20, unitCost: 50 });
      svc.submitDocument(ADMIN, d.id);
      svc.postDocument(ADMIN, d.id, 'ev-1');
      const rec = store.reconcileBalance();
      discrepancies += rec.discrepancyCount;
      ok = store.getBalance('WH-EAST', 'SKU-1').qty === 20 && rec.ok;
    } else if (sc.action === 'outbound_reverse') {
      const i = svc.createDocument(ADMIN, { type: 'INBOUND', warehouseId: 'WH-EAST', sku: 'SKU-1', qty: 10, unitCost: 90 });
      svc.submitDocument(ADMIN, i.id); svc.postDocument(ADMIN, i.id);
      const o = svc.createDocument(ADMIN, { type: 'OUTBOUND', warehouseId: 'WH-EAST', sku: 'SKU-1', qty: 6 });
      svc.submitDocument(ADMIN, o.id); svc.postDocument(ADMIN, o.id);
      svc.reverseDocument(ADMIN, o.id, '退单红冲');
      const rec = store.reconcileBalance();
      discrepancies += rec.discrepancyCount;
      ok = store.getBalance('WH-EAST', 'SKU-1').qty === 10 && rec.ok;
    } else if (sc.action === 'transfer_conserve') {
      const i = svc.createDocument(ADMIN, { type: 'INBOUND', warehouseId: 'WH-EAST', sku: 'SKU-1', qty: 30, unitCost: 40 });
      svc.submitDocument(ADMIN, i.id); svc.postDocument(ADMIN, i.id);
      const t = svc.createDocument(ADMIN, { type: 'TRANSFER', warehouseId: 'WH-EAST', targetWarehouseId: 'WH-NORTH', sku: 'SKU-1', qty: 12 });
      svc.submitDocument(ADMIN, t.id); svc.postDocument(ADMIN, t.id);
      const rec = store.reconcileBalance();
      discrepancies += rec.discrepancyCount;
      ok = store.getBalance('WH-EAST', 'SKU-1').qty + store.getBalance('WH-NORTH', 'SKU-1').qty === 30 && rec.ok;
    } else if (sc.action === 'double_reverse_block') {
      const i = svc.createDocument(ADMIN, { type: 'INBOUND', warehouseId: 'WH-EAST', sku: 'SKU-1', qty: 5, unitCost: 10 });
      svc.submitDocument(ADMIN, i.id); svc.postDocument(ADMIN, i.id);
      svc.reverseDocument(ADMIN, i.id, 'r1');
      try { svc.reverseDocument(ADMIN, i.id, 'r2'); } catch (e) { ok = e.code === 'ALREADY_REVERSED'; }
    } else if (sc.action === 'idempotent_post') {
      const i = svc.createDocument(ADMIN, { type: 'INBOUND', warehouseId: 'WH-EAST', sku: 'SKU-1', qty: 10, unitCost: 10 });
      svc.submitDocument(ADMIN, i.id); svc.postDocument(ADMIN, i.id);
      const o = svc.createDocument(ADMIN, { type: 'OUTBOUND', warehouseId: 'WH-EAST', sku: 'SKU-1', qty: 3 });
      svc.submitDocument(ADMIN, o.id);
      svc.postDocument(ADMIN, o.id, 'dup-k');
      const r2 = svc.postDocument(ADMIN, o.id, 'dup-k');
      ok = r2.idempotentReplay === true && store.getBalance('WH-EAST', 'SKU-1').qty === 7;
    } else if (sc.action === 'version_conflict') {
      store.applyMovement({ docId: 'D1', docType: 'INBOUND', warehouseId: 'WH-EAST', sku: 'SKU-1', deltaQty: 5, unitCost: 10 });
      try {
        store.applyMovement({ docId: 'D2', docType: 'OUTBOUND', warehouseId: 'WH-EAST', sku: 'SKU-1', deltaQty: -1, expectedVersion: 0 });
      } catch (e) { ok = e.code === 'VERSION_CONFLICT'; }
    } else if (sc.action === 'rbac_cross_warehouse') {
      try {
        svc.createDocument(EAST, { type: 'OUTBOUND', warehouseId: 'WH-NORTH', sku: 'SKU-1', qty: 1 });
      } catch (e) { ok = e.status === 403; }
    } else if (sc.action === 'rbac_auditor_readonly') {
      try {
        svc.createDocument(AUDITOR, { type: 'INBOUND', warehouseId: 'WH-EAST', sku: 'SKU-1', qty: 1, unitCost: 10 });
      } catch (e) { ok = e.status === 403; }
    }
  }
  if (ok) passed += 1;
  else console.error(`❌ Scenario failed: ${sc.id} ${sc.name}`);
}

const rate = Math.round((passed / scenarios.length) * 100);
console.log(`Audit Eval: ${passed}/${scenarios.length} (${rate}%) · Discrepancies: ${discrepancies}`);
if (passed !== scenarios.length || discrepancies !== 0) {
  process.exit(1);
}
console.log('✅ ERP Financial Audit & Security Gate PASS (100%)');
