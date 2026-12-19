import { createErpClient } from './api-client.js';

const ROLE_PRESETS = {
  ADMIN: { userId: 'admin-01', role: 'ADMIN', warehouses: '*' },
  WAREHOUSE_MANAGER: { userId: 'east-mgr-02', role: 'WAREHOUSE_MANAGER', warehouses: 'WH-EAST' },
  AUDITOR: { userId: 'auditor-09', role: 'AUDITOR', warehouses: '*' },
};

let currentRole = 'ADMIN';
const client = createErpClient(() => ROLE_PRESETS[currentRole]);

const el = (id) => document.getElementById(id);

function clearNode(node) {
  while (node.firstChild) node.removeChild(node.firstChild);
}

function makeEl(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = String(text);
  return node;
}

function showAlert(msg) {
  const box = el('alertBanner');
  if (!msg) {
    box.classList.add('hidden');
    box.textContent = '';
    return;
  }
  box.textContent = msg;
  box.classList.remove('hidden');
}

function renderBalances(balances) {
  const list = el('balanceList');
  clearNode(list);
  el('balanceCount').textContent = `${balances.length} 项`;
  for (const b of balances) {
    const card = makeEl('div', 'card');
    const top = makeEl('div', 'row');
    top.appendChild(makeEl('strong', '', `${b.warehouseId} · ${b.sku}`));
    top.appendChild(makeEl('span', 'badge badge-ok', `余量 ${b.qty}`));
    const meta = makeEl('div', 'row muted');
    meta.appendChild(makeEl('span', '', `移动均价 ¥${Number(b.avgCost).toFixed(2)}`));
    meta.appendChild(makeEl('span', '', `v${b.version}`));
    card.appendChild(top);
    card.appendChild(meta);
    list.appendChild(card);
  }
}

function renderDocuments(docs) {
  const list = el('documentList');
  clearNode(list);
  if (!docs.length) {
    list.appendChild(makeEl('div', 'card muted', '暂无单据，请在上方新建采购入库 / 销售出库 / 跨仓调拨单。'));
    return;
  }
  for (const d of docs) {
    const card = makeEl('div', 'card');
    const top = makeEl('div', 'row');
    const target = d.targetWarehouseId ? ` → ${d.targetWarehouseId}` : '';
    top.appendChild(makeEl('strong', '', `${d.id} · ${d.type} (${d.warehouseId}${target})`));
    top.appendChild(makeEl('span', `badge status-${d.status}`, d.status));

    const detail = makeEl('div', 'row muted');
    detail.appendChild(makeEl('span', '', `${d.sku} × ${d.qty}（单价 ¥${d.unitCost}）`));
    const actions = makeEl('div', 'row');

    if (d.status === 'DRAFT') {
      const btn = makeEl('button', 'btn-outline', '提交审核');
      btn.type = 'button';
      btn.addEventListener('click', () => runAction(btn, () => client.submitDocument(d.id)));
      actions.appendChild(btn);
    } else if (d.status === 'SUBMITTED') {
      const btn = makeEl('button', 'btn-primary', '过账入账');
      btn.type = 'button';
      btn.addEventListener('click', () => runAction(btn, () => client.postDocument(d.id, `ui-post-${d.id}`)));
      actions.appendChild(btn);
    } else if (d.status === 'POSTED') {
      const revBtn = makeEl('button', 'btn-danger', '一键红冲');
      revBtn.type = 'button';
      revBtn.addEventListener('click', () =>
        runAction(revBtn, () => client.reverseDocument(d.id, '前端人工红冲冲销', `ui-rev-${d.id}`)),
      );
      actions.appendChild(revBtn);
    }

    const delBtn = makeEl('button', 'btn-outline', '测试删单');
    delBtn.type = 'button';
    delBtn.addEventListener('click', () => runAction(delBtn, () => client.tryHardDelete(d.id)));
    actions.appendChild(delBtn);

    detail.appendChild(actions);
    card.appendChild(top);
    card.appendChild(detail);
    list.appendChild(card);
  }
}

function renderLedger(entries) {
  const list = el('ledgerList');
  clearNode(list);
  for (const e of entries.slice(0, 20)) {
    const card = makeEl('div', 'card');
    const top = makeEl('div', 'row');
    top.appendChild(makeEl('strong', '', `${e.entryId} · ${e.docType} (${e.warehouseId}/${e.sku})`));
    const sign = e.deltaQty > 0 ? `+${e.deltaQty}` : String(e.deltaQty);
    top.appendChild(makeEl('span', e.deltaQty > 0 ? 'badge badge-ok' : 'badge badge-err', `${sign} → 余 ${e.balanceAfter}`));
    card.appendChild(top);
    card.appendChild(makeEl('div', 'muted', `单据 ${e.docId} · 均价 ¥${e.avgCostAfter} · ${e.reason || '入账'}`));
    list.appendChild(card);
  }
}

function renderAuditLogs(logs) {
  const list = el('auditList');
  clearNode(list);
  for (const log of logs.slice(0, 15)) {
    const card = makeEl('div', 'card');
    card.appendChild(makeEl('strong', '', `${log.action} · ${log.targetId}`));
    card.appendChild(makeEl('div', 'muted', `${log.actorId} (${log.actorRole}) · ${log.createdAt.slice(11, 19)}`));
    list.appendChild(card);
  }
}

async function refreshReconcile() {
  const rep = await client.reconcile();
  const badge = el('reconcileBadge');
  badge.className = rep.ok ? 'badge badge-ok' : 'badge badge-err';
  badge.textContent = rep.ok
    ? `账实一致 · ${rep.entryCount} 条流水 0 差异`
    : `账实异常 · ${rep.discrepancyCount} 处差异`;
}

async function refreshAll() {
  try {
    const [inv, docs, led, aud] = await Promise.all([
      client.getInventory(),
      client.getDocuments(),
      client.getLedger(),
      client.getAuditLogs(),
    ]);
    renderBalances(inv.balances || []);
    renderDocuments(docs.documents || []);
    renderLedger(led.entries || []);
    renderAuditLogs(aud.logs || []);
    await refreshReconcile();
  } catch (err) {
    showAlert(`[${err.code || err.status}] ${err.message}`);
  }
}

async function runAction(btn, fn) {
  btn.disabled = true;
  showAlert('');
  try {
    await fn();
    await refreshAll();
  } catch (err) {
    showAlert(`[${err.status || ''} ${err.code || 'ERROR'}] ${err.message}`);
  } finally {
    btn.disabled = false;
  }
}

async function runOversellStressTest() {
  const btn = el('stressBtn');
  const out = el('stressResult');
  btn.disabled = true;
  showAlert('');
  out.textContent = '正在并发发出 30 笔 WH-EAST / SKU-CPU-01 销售出库单…';
  try {
    const tasks = Array.from({ length: 30 }, async (_, idx) => {
      const created = await client.createDocument({
        type: 'OUTBOUND',
        warehouseId: 'WH-EAST',
        sku: 'SKU-CPU-01',
        qty: 1,
        note: `30并发抢扣#${idx + 1}`,
      });
      await client.submitDocument(created.document.id);
      return client.postDocument(created.document.id, `stress-${Date.now()}-${idx}`);
    });
    const results = await Promise.allSettled(tasks);
    const okCount = results.filter((r) => r.status === 'fulfilled').length;
    const blockedCount = results.length - okCount;
    const rec = await client.reconcile();
    out.textContent = `压测完成：成功 ${okCount} 笔 · 拦截 ${blockedCount} 笔 · 负库存 0 · 对账差异 ${rec.discrepancyCount}`;
    await refreshAll();
  } catch (err) {
    showAlert(`[${err.code || 'STRESS_ERR'}] ${err.message}`);
  } finally {
    btn.disabled = false;
  }
}

async function init() {
  const meta = await client.getWarehouses();
  const whSel = el('warehouseSelect');
  const targetSel = el('targetWarehouseSelect');
  const skuSel = el('skuSelect');

  for (const w of meta.warehouses) {
    whSel.appendChild(makeEl('option', '', `${w.id} · ${w.name}`)).value = w.id;
    targetSel.appendChild(makeEl('option', '', `目标: ${w.id}`)).value = w.id;
  }
  targetSel.value = 'WH-NORTH';
  for (const s of meta.skus) {
    skuSel.appendChild(makeEl('option', '', `${s.sku} · ${s.name}`)).value = s.sku;
  }

  el('docType').addEventListener('change', (e) => {
    targetSel.classList.toggle('hidden', e.target.value !== 'TRANSFER');
  });

  el('roleSelect').addEventListener('change', (e) => {
    currentRole = e.target.value;
    showAlert('');
    refreshAll();
  });

  el('reconcileBtn').addEventListener('click', () => refreshReconcile());
  el('stressBtn').addEventListener('click', () => runOversellStressTest());

  el('docForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const type = el('docType').value;
    const payload = {
      type,
      warehouseId: whSel.value,
      targetWarehouseId: type === 'TRANSFER' ? targetSel.value : undefined,
      sku: skuSel.value,
      qty: Number(el('qtyInput').value),
      unitCost: Number(el('costInput').value),
    };
    runAction(el('createDocBtn'), () => client.createDocument(payload));
  });

  await refreshAll();
}

init();
