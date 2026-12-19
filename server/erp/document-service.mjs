import { assertWarehouseAccess, canAccessWarehouse } from '../rbac.mjs';

const VALID_TYPES = ['INBOUND', 'OUTBOUND', 'TRANSFER'];

function apiErr(status, code, message) {
  const err = new Error(message);
  err.status = status;
  err.code = code;
  return err;
}

export class DocumentService {
  constructor(ledgerStore) {
    this.ledger = ledgerStore;
    this.documents = new Map();
    this.idempotencyResults = new Map();
    this._seq = 1;
  }

  createDocument(actor, input) {
    const type = String(input?.type || '').toUpperCase();
    if (!VALID_TYPES.includes(type)) {
      throw apiErr(400, 'INVALID_DOC_TYPE', `不支持的单据类型：${type}`);
    }
    const warehouseId = String(input?.warehouseId || '').trim();
    const targetWarehouseId = input?.targetWarehouseId ? String(input.targetWarehouseId).trim() : null;
    const sku = String(input?.sku || '').trim();
    const qty = Number(input?.qty);
    const unitCost = Number(input?.unitCost ?? 0);

    if (!warehouseId || !sku || !Number.isInteger(qty) || qty <= 0) {
      throw apiErr(400, 'INVALID_INPUT', 'warehouseId、sku 必填，且 qty 必须为正整数');
    }
    if (type === 'TRANSFER') {
      if (!targetWarehouseId || targetWarehouseId === warehouseId) {
        throw apiErr(400, 'INVALID_TRANSFER', '跨仓调拨必须指定不同的目标仓库 targetWarehouseId');
      }
    }

    assertWarehouseAccess(actor, warehouseId, 'write');
    if (targetWarehouseId) assertWarehouseAccess(actor, targetWarehouseId, 'write');

    const id = `DOC-${type.slice(0, 3)}-${String(this._seq++).padStart(4, '0')}`;
    const now = new Date().toISOString();
    const doc = {
      id,
      type,
      status: 'DRAFT',
      warehouseId,
      targetWarehouseId,
      sku,
      qty,
      unitCost: Number.isFinite(unitCost) && unitCost >= 0 ? Number(unitCost.toFixed(2)) : 0,
      note: String(input?.note || '').slice(0, 200),
      createdBy: actor.userId,
      createdAt: now,
      updatedAt: now,
      postedEntryIds: [],
      reversalEntryIds: [],
    };
    this.documents.set(id, doc);
    this.ledger.recordAudit(actor, 'DOCUMENT_CREATED', id, { type, warehouseId, targetWarehouseId, sku, qty });
    return { ...doc };
  }

  getDocument(actor, docId) {
    const doc = this.documents.get(docId);
    if (!doc) throw apiErr(404, 'DOC_NOT_FOUND', `单据不存在：${docId}`);
    assertWarehouseAccess(actor, doc.warehouseId, 'read');
    return { ...doc };
  }

  listDocuments(actor) {
    return Array.from(this.documents.values())
      .filter((doc) => canAccessWarehouse(actor, doc.warehouseId) || (doc.targetWarehouseId && canAccessWarehouse(actor, doc.targetWarehouseId)))
      .map((doc) => ({ ...doc }))
      .reverse();
  }

  submitDocument(actor, docId) {
    const doc = this.documents.get(docId);
    if (!doc) throw apiErr(404, 'DOC_NOT_FOUND', `单据不存在：${docId}`);
    assertWarehouseAccess(actor, doc.warehouseId, 'write');
    if (doc.targetWarehouseId) assertWarehouseAccess(actor, doc.targetWarehouseId, 'write');
    if (doc.status !== 'DRAFT') {
      throw apiErr(409, 'INVALID_STATE', `仅 DRAFT 状态单据允许提交，当前状态：${doc.status}`);
    }
    doc.status = 'SUBMITTED';
    doc.updatedAt = new Date().toISOString();
    this.ledger.recordAudit(actor, 'DOCUMENT_SUBMITTED', doc.id, { status: doc.status });
    return { ...doc };
  }

  postDocument(actor, docId, idempotencyKey = '') {
    const cleanKey = String(idempotencyKey || '').trim();
    if (cleanKey) {
      const cacheKey = `post:${docId}:${cleanKey}`;
      if (this.idempotencyResults.has(cacheKey)) {
        const cached = this.idempotencyResults.get(cacheKey);
        return { ...cached, idempotentReplay: true };
      }
    }

    const doc = this.documents.get(docId);
    if (!doc) throw apiErr(404, 'DOC_NOT_FOUND', `单据不存在：${docId}`);
    assertWarehouseAccess(actor, doc.warehouseId, 'write');
    if (doc.targetWarehouseId) assertWarehouseAccess(actor, doc.targetWarehouseId, 'write');
    if (doc.status !== 'SUBMITTED') {
      throw apiErr(409, 'INVALID_STATE', `仅 SUBMITTED 状态单据允许过账，当前状态：${doc.status}`);
    }

    const createdEntries = [];
    if (doc.type === 'INBOUND') {
      const expectedVersion = this.ledger.getBalance(doc.warehouseId, doc.sku).version;
      const res = this.ledger.applyMovement({
        docId: doc.id, docType: 'INBOUND', warehouseId: doc.warehouseId, sku: doc.sku,
        deltaQty: doc.qty, unitCost: doc.unitCost, actorId: actor.userId, expectedVersion,
        reason: doc.note || '采购入库过账',
      });
      createdEntries.push(res.entry);
    } else if (doc.type === 'OUTBOUND') {
      const expectedVersion = this.ledger.getBalance(doc.warehouseId, doc.sku).version;
      const res = this.ledger.applyMovement({
        docId: doc.id, docType: 'OUTBOUND', warehouseId: doc.warehouseId, sku: doc.sku,
        deltaQty: -doc.qty, unitCost: 0, actorId: actor.userId, expectedVersion,
        reason: doc.note || '销售出库过账',
      });
      createdEntries.push(res.entry);
    } else if (doc.type === 'TRANSFER') {
      const srcBal = this.ledger.getBalance(doc.warehouseId, doc.sku);
      const outRes = this.ledger.applyMovement({
        docId: doc.id, docType: 'TRANSFER_OUT', warehouseId: doc.warehouseId, sku: doc.sku,
        deltaQty: -doc.qty, unitCost: 0, actorId: actor.userId, expectedVersion: srcBal.version,
        reason: `调拨出库至 ${doc.targetWarehouseId}`,
      });
      try {
        const dstBal = this.ledger.getBalance(doc.targetWarehouseId, doc.sku);
        const inRes = this.ledger.applyMovement({
          docId: doc.id, docType: 'TRANSFER_IN', warehouseId: doc.targetWarehouseId, sku: doc.sku,
          deltaQty: doc.qty, unitCost: outRes.entry.unitCost, actorId: actor.userId, expectedVersion: dstBal.version,
          reason: `调拨入库自 ${doc.warehouseId}`,
        });
        createdEntries.push(outRes.entry, inRes.entry);
      } catch (err) {
        // Compensate source deduction if target fails
        this.ledger.applyMovement({
          docId: doc.id, docType: 'TRANSFER_ROLLBACK', warehouseId: doc.warehouseId, sku: doc.sku,
          deltaQty: doc.qty, unitCost: outRes.entry.unitCost, actorId: actor.userId,
          reason: '目标仓入库失败自动补偿',
        });
        throw err;
      }
    }

    doc.status = 'POSTED';
    doc.postedEntryIds = createdEntries.map((e) => e.entryId);
    doc.updatedAt = new Date().toISOString();
    this.ledger.recordAudit(actor, 'DOCUMENT_POSTED', doc.id, {
      entryIds: doc.postedEntryIds, idempotencyKey: cleanKey || null,
    });

    const result = { document: { ...doc }, entries: createdEntries, idempotentReplay: false };
    if (cleanKey) {
      this.idempotencyResults.set(`post:${docId}:${cleanKey}`, result);
    }
    return result;
  }

  reverseDocument(actor, docId, reason = '业务红冲冲销', idempotencyKey = '') {
    const cleanKey = String(idempotencyKey || '').trim();
    if (cleanKey) {
      const cacheKey = `reverse:${docId}:${cleanKey}`;
      if (this.idempotencyResults.has(cacheKey)) {
        const cached = this.idempotencyResults.get(cacheKey);
        return { ...cached, idempotentReplay: true };
      }
    }

    const doc = this.documents.get(docId);
    if (!doc) throw apiErr(404, 'DOC_NOT_FOUND', `单据不存在：${docId}`);
    assertWarehouseAccess(actor, doc.warehouseId, 'write');
    if (doc.targetWarehouseId) assertWarehouseAccess(actor, doc.targetWarehouseId, 'write');
    if (doc.status === 'REVERSED') {
      throw apiErr(409, 'ALREADY_REVERSED', `单据 ${docId} 已红冲，禁止重复冲销`);
    }
    if (doc.status !== 'POSTED') {
      throw apiErr(409, 'INVALID_STATE', `仅 POSTED 状态单据允许红冲，当前状态：${doc.status}`);
    }

    const origEntries = this.ledger.entries.filter((e) => doc.postedEntryIds.includes(e.entryId));
    const reversalEntries = [];
    // Reverse in reverse order so transfers restore cleanly
    for (const orig of origEntries.slice().reverse()) {
      const bal = this.ledger.getBalance(orig.warehouseId, orig.sku);
      const revRes = this.ledger.applyMovement({
        docId: doc.id,
        docType: 'REVERSAL',
        warehouseId: orig.warehouseId,
        sku: orig.sku,
        deltaQty: -orig.deltaQty,
        unitCost: orig.unitCost,
        actorId: actor.userId,
        expectedVersion: bal.version,
        reason: `红冲 ${orig.entryId}: ${reason}`,
      });
      reversalEntries.push(revRes.entry);
    }

    doc.status = 'REVERSED';
    doc.reversalEntryIds = reversalEntries.map((e) => e.entryId);
    doc.updatedAt = new Date().toISOString();
    this.ledger.recordAudit(actor, 'DOCUMENT_REVERSED', doc.id, {
      reason, reversalEntryIds: doc.reversalEntryIds,
    });

    const result = { document: { ...doc }, reversalEntries, idempotentReplay: false };
    if (cleanKey) {
      this.idempotencyResults.set(`reverse:${docId}:${cleanKey}`, result);
    }
    return result;
  }
}
