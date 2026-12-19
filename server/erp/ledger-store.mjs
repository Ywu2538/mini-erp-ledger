import crypto from 'node:crypto';
import { computeMovingAverageCost } from './costing.mjs';

export const DEFAULT_WAREHOUSES = [
  { id: 'WH-EAST', name: '华东总仓（上海）', region: '华东' },
  { id: 'WH-NORTH', name: '华北分仓（北京）', region: '华北' },
  { id: 'WH-SOUTH', name: '华南直发仓（深圳）', region: '华南' },
];

export const DEFAULT_SKUS = [
  { sku: 'SKU-CPU-01', name: 'AI 加速计算模组', unit: '台' },
  { sku: 'SKU-MEM-02', name: '工业级 ECC 内存 64G', unit: '条' },
  { sku: 'SKU-SSD-03', name: '企业级 NVMe 固态 4TB', unit: '块' },
];

function conflict(code, message) {
  const err = new Error(message);
  err.status = 409;
  err.code = code;
  return err;
}

export class StockLedgerStore {
  constructor(options = {}) {
    this.warehouses = DEFAULT_WAREHOUSES.map((w) => ({ ...w }));
    this.skus = DEFAULT_SKUS.map((s) => ({ ...s }));
    this.balances = new Map();
    this.entries = [];
    this.auditLogs = [];
    this._seq = 1;

    if (!options.seedEmpty) {
      this._seedInitialInventory();
    }
  }

  _key(warehouseId, sku) {
    return `${warehouseId}::${sku}`;
  }

  _seedInitialInventory() {
    this.applyMovement({
      docId: 'DOC-INIT-01', docType: 'INBOUND', warehouseId: 'WH-EAST', sku: 'SKU-CPU-01',
      deltaQty: 10, unitCost: 1200, actorId: 'system-seed', reason: '期初建账入库',
    });
    this.applyMovement({
      docId: 'DOC-INIT-02', docType: 'INBOUND', warehouseId: 'WH-EAST', sku: 'SKU-MEM-02',
      deltaQty: 40, unitCost: 360, actorId: 'system-seed', reason: '期初建账入库',
    });
    this.applyMovement({
      docId: 'DOC-INIT-03', docType: 'INBOUND', warehouseId: 'WH-NORTH', sku: 'SKU-CPU-01',
      deltaQty: 18, unitCost: 1240, actorId: 'system-seed', reason: '期初建账入库',
    });
    this.applyMovement({
      docId: 'DOC-INIT-04', docType: 'INBOUND', warehouseId: 'WH-SOUTH', sku: 'SKU-SSD-03',
      deltaQty: 25, unitCost: 780, actorId: 'system-seed', reason: '期初建账入库',
    });
  }

  getWarehouses() {
    return this.warehouses.map((w) => ({ ...w }));
  }

  getSkus() {
    return this.skus.map((s) => ({ ...s }));
  }

  getBalance(warehouseId, sku) {
    const key = this._key(warehouseId, sku);
    const existing = this.balances.get(key);
    if (!existing) {
      return { warehouseId, sku, qty: 0, avgCost: 0, version: 0 };
    }
    return { ...existing };
  }

  listBalances(allowedWarehouses = ['*']) {
    const allowAll = allowedWarehouses.includes('*');
    const out = [];
    for (const bal of this.balances.values()) {
      if (allowAll || allowedWarehouses.includes(bal.warehouseId)) {
        out.push({ ...bal });
      }
    }
    return out.sort((a, b) => `${a.warehouseId}:${a.sku}`.localeCompare(`${b.warehouseId}:${b.sku}`));
  }

  listLedger(allowedWarehouses = ['*']) {
    const allowAll = allowedWarehouses.includes('*');
    return this.entries
      .filter((e) => allowAll || allowedWarehouses.includes(e.warehouseId))
      .slice()
      .reverse();
  }

  recordAudit(actor, action, targetId, detail = {}) {
    const log = Object.freeze({
      id: `AUD-${String(this.auditLogs.length + 1).padStart(4, '0')}`,
      actorId: actor?.userId || 'system',
      actorRole: actor?.role || 'ADMIN',
      action,
      targetId,
      detail,
      createdAt: new Date().toISOString(),
    });
    this.auditLogs.push(log);
    return log;
  }

  listAuditLogs() {
    return this.auditLogs.slice().reverse();
  }

  /**
   * Atomically validates optimistic lock version & non-negative invariant,
   * updates balance snapshot, and appends an immutable Stock Ledger Entry.
   */
  applyMovement({ docId, docType, warehouseId, sku, deltaQty, unitCost = 0, actorId = 'system', expectedVersion, reason = '' }) {
    const key = this._key(warehouseId, sku);
    let bal = this.balances.get(key);
    if (!bal) {
      bal = { warehouseId, sku, qty: 0, avgCost: 0, version: 0 };
      this.balances.set(key, bal);
    }

    if (expectedVersion !== undefined && bal.version !== expectedVersion) {
      throw conflict(
        'VERSION_CONFLICT',
        `乐观锁版本冲突：${warehouseId}/${sku} 期望版本 v${expectedVersion}，当前版本 v${bal.version}`,
      );
    }

    const delta = Number(deltaQty);
    if (!Number.isInteger(delta) || delta === 0) {
      throw conflict('INVALID_DELTA', '库存变动数量必须为非零整数');
    }

    const nextQty = bal.qty + delta;
    if (nextQty < 0) {
      throw conflict(
        'INSUFFICIENT_STOCK',
        `库存不足拒绝出库：${warehouseId}/${sku} 当前余量 ${bal.qty}，请求变动 ${delta}`,
      );
    }

    const effectiveCost = delta > 0 ? Number(unitCost) || bal.avgCost : bal.avgCost;
    const nextAvgCost = computeMovingAverageCost(bal.qty, bal.avgCost, delta, effectiveCost);

    bal.qty = nextQty;
    bal.avgCost = nextAvgCost;
    bal.version += 1;

    const entry = Object.freeze({
      entryId: `SLE-${String(this._seq++).padStart(5, '0')}-${crypto.randomBytes(2).toString('hex')}`,
      docId,
      docType,
      warehouseId,
      sku,
      deltaQty: delta,
      unitCost: Number(effectiveCost.toFixed(2)),
      balanceAfter: bal.qty,
      avgCostAfter: bal.avgCost,
      actorId,
      reason,
      createdAt: new Date().toISOString(),
    });
    this.entries.push(entry);

    return { balance: { ...bal }, entry };
  }

  /**
   * Replays all append-only ledger entries from zero and asserts 100% parity with balance snapshots.
   */
  reconcileBalance() {
    const replayed = new Map();
    for (const e of this.entries) {
      const key = this._key(e.warehouseId, e.sku);
      replayed.set(key, (replayed.get(key) || 0) + e.deltaQty);
    }

    const allKeys = new Set([...this.balances.keys(), ...replayed.keys()]);
    const discrepancies = [];
    for (const key of allKeys) {
      const snapshotQty = this.balances.get(key)?.qty ?? 0;
      const ledgerQty = replayed.get(key) ?? 0;
      if (snapshotQty !== ledgerQty) {
        const [warehouseId, sku] = key.split('::');
        discrepancies.push({ warehouseId, sku, snapshotQty, ledgerQty, diff: snapshotQty - ledgerQty });
      }
    }

    return {
      ok: discrepancies.length === 0,
      checkedAccounts: allKeys.size,
      entryCount: this.entries.length,
      discrepancyCount: discrepancies.length,
      discrepancies,
      verifiedAt: new Date().toISOString(),
    };
  }
}
