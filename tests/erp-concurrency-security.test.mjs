import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../server/index.mjs';
import { StockLedgerStore } from '../server/erp/ledger-store.mjs';
import { DocumentService } from '../server/erp/document-service.mjs';

async function withServer(fn) {
  const ledger = new StockLedgerStore();
  const docs = new DocumentService(ledger);
  const srv = createApp({ ledgerStore: ledger, docService: docs });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  try {
    return await fn(base, ledger);
  } finally {
    srv.closeAllConnections?.();
    await new Promise((r) => srv.close(r));
  }
}

async function req(base, p, opts = {}) {
  const res = await fetch(`${base}${p}`, {
    ...opts,
    signal: AbortSignal.timeout(5000),
    headers: { 'content-type': 'application/json', ...(opts.headers || {}) },
  });
  return { status: res.status, data: await res.json() };
}

const ADMIN = { 'x-user-id': 'admin-test', 'x-role': 'ADMIN', 'x-warehouses': '*' };
const EAST_MGR = { 'x-user-id': 'east-mgr', 'x-role': 'WAREHOUSE_MANAGER', 'x-warehouses': 'WH-EAST' };
const AUDITOR = { 'x-user-id': 'auditor-1', 'x-role': 'AUDITOR', 'x-warehouses': '*' };

test('30 concurrent outbound posts against stock=10 allow strictly 10 and block 20 with zero discrepancy', async () => {
  await withServer(async (base, ledger) => {
    assert.equal(ledger.getBalance('WH-EAST', 'SKU-CPU-01').qty, 10);

    // Pre-create & submit 30 outbound documents of qty=1 each
    const docIds = [];
    for (let i = 0; i < 30; i += 1) {
      const c = await req(base, '/api/documents', {
        method: 'POST', headers: ADMIN,
        body: JSON.stringify({ type: 'OUTBOUND', warehouseId: 'WH-EAST', sku: 'SKU-CPU-01', qty: 1 }),
      });
      await req(base, `/api/documents/${c.data.document.id}/submit`, { method: 'POST', headers: ADMIN });
      docIds.push(c.data.document.id);
    }

    // Fire all 30 posts concurrently
    const results = await Promise.all(
      docIds.map((id, i) =>
        req(base, `/api/documents/${id}/post`, {
          method: 'POST', headers: { ...ADMIN, 'Idempotency-Key': `conc-${i}` },
        }),
      ),
    );

    const ok = results.filter((r) => r.status === 200);
    const rejected = results.filter((r) => r.status === 409 && r.data.code === 'INSUFFICIENT_STOCK');
    assert.equal(ok.length, 10);
    assert.equal(rejected.length, 20);
    assert.equal(ledger.getBalance('WH-EAST', 'SKU-CPU-01').qty, 0);

    const rec = await req(base, '/api/reconcile', { headers: ADMIN });
    assert.equal(rec.data.ok, true);
    assert.equal(rec.data.discrepancyCount, 0);
  });
});

test('Idempotency-Key replay deducts stock strictly once, DELETE returns 405, and RBAC blocks cross-warehouse access with 403', async () => {
  await withServer(async (base, ledger) => {
    const startQty = ledger.getBalance('WH-EAST', 'SKU-MEM-02').qty;
    const c = await req(base, '/api/documents', {
      method: 'POST', headers: EAST_MGR,
      body: JSON.stringify({ type: 'OUTBOUND', warehouseId: 'WH-EAST', sku: 'SKU-MEM-02', qty: 5 }),
    });
    assert.equal(c.status, 201);
    const id = c.data.document.id;
    await req(base, `/api/documents/${id}/submit`, { method: 'POST', headers: EAST_MGR });

    const p1 = await req(base, `/api/documents/${id}/post`, {
      method: 'POST', headers: { ...EAST_MGR, 'Idempotency-Key': 'same-key-99' },
    });
    const p2 = await req(base, `/api/documents/${id}/post`, {
      method: 'POST', headers: { ...EAST_MGR, 'Idempotency-Key': 'same-key-99' },
    });
    assert.equal(p1.status, 200);
    assert.equal(p2.status, 200);
    assert.equal(p2.data.idempotentReplay, true);
    assert.equal(ledger.getBalance('WH-EAST', 'SKU-MEM-02').qty, startQty - 5);

    // Hard delete forbidden
    const del = await req(base, `/api/documents/${id}`, { method: 'DELETE', headers: ADMIN });
    assert.equal(del.status, 405);

    // Cross-warehouse blocked
    const cross = await req(base, '/api/documents', {
      method: 'POST', headers: EAST_MGR,
      body: JSON.stringify({ type: 'OUTBOUND', warehouseId: 'WH-NORTH', sku: 'SKU-CPU-01', qty: 1 }),
    });
    assert.equal(cross.status, 403);

    // Auditor write blocked
    const audWrite = await req(base, '/api/documents', {
      method: 'POST', headers: AUDITOR,
      body: JSON.stringify({ type: 'INBOUND', warehouseId: 'WH-EAST', sku: 'SKU-CPU-01', qty: 1, unitCost: 100 }),
    });
    assert.equal(audWrite.status, 403);
  });
});
