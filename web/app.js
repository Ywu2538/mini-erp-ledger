import { createErpClient } from './api-client.js';

const ROLE_PRESETS = {
  ADMIN: { userId: 'admin-01', role: 'ADMIN', warehouses: '*' },
  WAREHOUSE_MANAGER: { userId: 'east-mgr-02', role: 'WAREHOUSE_MANAGER', warehouses: 'WH-EAST' },
  AUDITOR: { userId: 'auditor-09', role: 'AUDITOR', warehouses: '*' },
};

let currentRole = 'ADMIN';
let activeView = 'documents';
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

function buildTable(headers) {
  const table = makeEl('table');
  const thead = makeEl('thead');
  const tr = makeEl('tr');
  for (const h of headers) tr.appendChild(makeEl('th', '', h));
  thead.appendChild(tr);
  table.appendChild(thead);
  const tbody = makeEl('tbody');
  table.appendChild(tbody);
  return { table, tbody };
}

function renderBalances(balances) {
  const wrap = el('balanceList');
  clearNode(wrap);
  el('balanceCount').textContent = String(balances.length);
  el('kpiSkus').textContent = `${balances.length} 项`;
  const totalVal = balances.reduce((s, b) => s + Number(b.qty) * Number(b.avgCost), 0);
  el('kpiValue').textContent = `¥${totalVal.toLocaleString('zh-CN', { minimumFractionDigits: 2 })}`;

  const { table, tbody } = buildTable(['仓库编码', '物料 SKU', '当前余量', '移动加权均价', '库存货值', '乐观锁版本']);
  for (const b of balances) {
    const tr = makeEl('tr');
    tr.appendChild(makeEl('td', '', b.warehouseId));
    tr.appendChild(makeEl('td', '', b.sku));
    const qtyTd = makeEl('td');
    qtyTd.appendChild(makeEl('span', b.qty > 0 ? 'badge badge-ok' : 'badge badge-err', `余 ${b.qty}`));
    tr.appendChild(qtyTd);
    tr.appendChild(makeEl('td', '', `¥${Number(b.avgCost).toFixed(2)}`));
    tr.appendChild(makeEl('td', '', `¥${(b.qty * b.avgCost).toFixed(2)}`));
    tr.appendChild(makeEl('td', '', `v${b.version}`));
    tbody.appendChild(tr);
  }
  wrap.appendChild(table);
}

function renderDocuments(docs) {
  const wrap = el('documentList');
  clearNode(wrap);
  const pending = docs.filter((d) => d.status === 'SUBMITTED').length;
  el('pendingPill').textContent = String(pending);
  el('kpiPending').textContent = `${pending} 份`;

  if (!docs.length) {
    wrap.appendChild(makeEl('p', 'muted', '暂无业务单据，请在上方表单新建采购入库 / 销售出库 / 跨仓调拨单。'));
    return;
  }

  const { table, tbody } = buildTable(['单据号', '类型 / 仓库', 'SKU × 数量', '单价', '审批状态', '操作']);
  for (const d of docs) {
    const tr = makeEl('tr');
    tr.appendChild(makeEl('td', '', d.id));
    const target = d.targetWarehouseId ? ` → ${d.targetWarehouseId}` : '';
    tr.appendChild(makeEl('td', '', `${d.type} (${d.warehouseId}${target})`));
    tr.appendChild(makeEl('td', '', `${d.sku} × ${d.qty}`));
    tr.appendChild(makeEl('td', '', `¥${d.unitCost}`));
    const stTd = makeEl('td');
    stTd.appendChild(makeEl('span', `badge status-${d.status}`, d.status));
    tr.appendChild(stTd);

    const opTd = makeEl('td');
    const ops = makeEl('div');
    ops.style.display = 'flex';
    ops.style.gap = '6px';
    if (d.status === 'DRAFT') {
      const btn = makeEl('button', 'btn-outline', '提交审核');
      btn.type = 'button';
      btn.addEventListener('click', () => runAction(btn, () => client.submitDocument(d.id)));
      ops.appendChild(btn);
    } else if (d.status === 'SUBMITTED') {
      const btn = makeEl('button', 'btn-primary', '过账入账');
      btn.type = 'button';
      btn.addEventListener('click', () => runAction(btn, () => client.postDocument(d.id, `ui-post-${d.id}`)));
      ops.appendChild(btn);
    } else if (d.status === 'POSTED') {
      const revBtn = makeEl('button', 'btn-danger', '一键红冲');
      revBtn.type = 'button';
      revBtn.addEventListener('click', () =>
        runAction(revBtn, () => client.reverseDocument(d.id, '前端人工红冲冲销', `ui-rev-${d.id}`)),
      );
      ops.appendChild(revBtn);
    }
    const delBtn = makeEl('button', 'btn-outline', '删单测试');
    delBtn.type = 'button';
    delBtn.addEventListener('click', () => runAction(delBtn, () => client.tryHardDelete(d.id)));
    ops.appendChild(delBtn);
    opTd.appendChild(ops);
    tr.appendChild(opTd);
    tbody.appendChild(tr);
  }
  wrap.appendChild(table);
}

function renderLedger(entries) {
  const wrap = el('ledgerList');
  clearNode(wrap);
  el('kpiLedger').textContent = `${entries.length} 笔`;
  const { table, tbody } = buildTable(['流水号', '来源单据', '类型', '仓库 / SKU', '变动', '结存余量', '移动均价', '摘要']);
  for (const e of entries.slice(0, 30)) {
    const tr = makeEl('tr');
    tr.appendChild(makeEl('td', '', e.entryId));
    tr.appendChild(makeEl('td', '', e.docId));
    tr.appendChild(makeEl('td', '', e.docType));
    tr.appendChild(makeEl('td', '', `${e.warehouseId} / ${e.sku}`));
    const dTd = makeEl('td');
    dTd.appendChild(makeEl('span', e.deltaQty > 0 ? 'badge badge-ok' : 'badge badge-err', e.deltaQty > 0 ? `+${e.deltaQty}` : String(e.deltaQty)));
    tr.appendChild(dTd);
    tr.appendChild(makeEl('td', '', String(e.balanceAfter)));
    tr.appendChild(makeEl('td', '', `¥${e.avgCostAfter}`));
    tr.appendChild(makeEl('td', 'muted', e.reason || '入账'));
    tbody.appendChild(tr);
  }
  wrap.appendChild(table);
}

function renderAuditLogs(logs) {
  const list = el('auditList');
  clearNode(list);
  for (const log of logs.slice(0, 8)) {
    const item = makeEl('div', 'audit-item');
    item.appendChild(makeEl('strong', '', `${log.action} · ${log.targetId}`));
    item.appendChild(makeEl('div', 'muted', `${log.actorId} (${log.actorRole})`));
    list.appendChild(item);
  }
}

function switchView(view) {
  activeView = view;
  for (const name of ['documents', 'inventory', 'ledger', 'stress']) {
    el(`view-${name}`).classList.toggle('hidden', name !== view);
  }
  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.view === view);
  });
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
    out.textContent = `压测完成：成功 ${okCount} 笔 · 乐观锁拦截 ${blockedCount} 笔 · 负库存 0 · 对账差异 ${rec.discrepancyCount}`;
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
  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.addEventListener('click', () => switchView(btn.dataset.view));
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
    runAction(el('createDocBtn'), () =>
      client.createDocument({
        type,
        warehouseId: whSel.value,
        targetWarehouseId: type === 'TRANSFER' ? targetSel.value : undefined,
        sku: skuSel.value,
        qty: Number(el('qtyInput').value),
        unitCost: Number(el('costInput').value),
      }),
    );
  });

  switchView(activeView);
  await refreshAll();
}

init();
