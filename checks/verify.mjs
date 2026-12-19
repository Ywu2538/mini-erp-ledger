#!/usr/bin/env node
/**
 * SuperUnknown Course Pipeline #3 — Black-Box Verifier (mini-erp-ledger)
 * Zero external dependencies · Node 22+ ESM · Deterministic Red->Green checks.
 * DO NOT MODIFY THIS FILE — verified against checks/manifest.json SHA-256 in CI.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const MANIFEST_PATH = path.join(ROOT, 'checks', 'manifest.json');
const SELF_PATH = path.join(ROOT, 'checks', 'verify.mjs');

function readText(rel) {
  const full = path.join(ROOT, rel);
  if (!fs.existsSync(full)) return null;
  return fs.readFileSync(full, 'utf8');
}

function stripComments(src) {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
}

function fail(mod, step, file, reason) {
  const err = new Error(reason);
  err.suMeta = { mod, step, file, reason };
  throw err;
}

function assertFileHas(mod, step, rel, patterns, minLen = 40) {
  const txt = readText(rel);
  if (!txt || txt.trim().length < minLen) {
    fail(mod, step, rel, `缺少文件或内容过短（需 >= ${minLen} 字符）：${rel}`);
  }
  for (const [desc, re] of patterns) {
    if (!re.test(txt)) {
      fail(mod, step, rel, `${rel} 缺少必要内容：${desc}`);
    }
  }
  return txt;
}

function emitFailure(err, mod, stack = 'ts') {
  const meta = err?.suMeta ?? { mod, step: 0, file: 'README.md', reason: err?.message || String(err) };
  const cleanReason = String(meta.reason).replace(/\r?\n/g, ' ').slice(0, 320);
  console.error(`::error file=${meta.file},title=SU_FAIL|${meta.mod}|step=${meta.step}|${stack}::${cleanReason}`);
  console.error(`❌ [${meta.mod}] Step ${meta.step || '?'} FAILED (${meta.file}): ${cleanReason}`);
  if (process.env.GITHUB_STEP_SUMMARY) {
    try {
      fs.appendFileSync(
        process.env.GITHUB_STEP_SUMMARY,
        `### ❌ ${meta.mod} (Step ${meta.step || '?'})\n- **File**: \`${meta.file}\`\n- **Reason**: ${cleanReason}\n\n`,
      );
    } catch { /* ignore */ }
  }
}

function checkIntegrity() {
  if (!fs.existsSync(MANIFEST_PATH)) {
    throw new Error('Missing checks/manifest.json');
  }
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
  const actual = crypto.createHash('sha256').update(fs.readFileSync(SELF_PATH)).digest('hex');
  if (manifest.verifySha256 !== actual) {
    throw new Error(`Integrity mismatch: expected ${manifest.verifySha256}, actual ${actual}`);
  }
  console.log(`✅ Integrity verified (${actual.slice(0, 12)}…)`);
}

async function importFresh(rel) {
  const full = path.join(ROOT, rel);
  if (!fs.existsSync(full)) return null;
  return import(`${pathToFileURL(full).href}?t=${Date.now()}-${Math.random()}`);
}

async function withServer(fn) {
  const mod = await importFresh('server/index.mjs');
  if (!mod || typeof mod.createApp !== 'function') {
    throw new Error('server/index.mjs 必须导出 createApp()');
  }
  const srv = mod.createApp();
  await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve));
  const { port } = srv.address();
  const base = `http://127.0.0.1:${port}`;
  try {
    return await fn(base);
  } finally {
    srv.closeAllConnections?.();
    await new Promise((resolve) => srv.close(resolve));
  }
}

async function reqJson(base, urlPath, opts = {}) {
  const res = await fetch(`${base}${urlPath}`, {
    ...opts,
    signal: AbortSignal.timeout(5000),
    headers: { 'content-type': 'application/json', ...(opts.headers || {}) },
  });
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch { data = text; }
  return { status: res.status, data };
}

const MODULES = {
  'erp-prd': [
    async () => {
      assertFileHas('erp-prd', 1, 'docs/prd.md', [
        ['多仓与 SKU 实体定义', /(WH-EAST|仓库|warehouse)/i],
        ['RBAC 仓库级数据权限矩阵', /(ADMIN|WAREHOUSE_MANAGER|AUDITOR|数据权限|RBAC)/i],
      ], 120);
    },
    async () => {
      assertFileHas('erp-prd', 2, 'docs/prd.md', [
        ['单据四态状态机', /DRAFT[\s\S]{0,60}SUBMITTED[\s\S]{0,60}POSTED[\s\S]{0,60}REVERSED/i],
        ['禁止物理删单与红冲准则', /(禁止物理删|红冲|REVERSED|405)/i],
      ], 220);
    },
    async () => {
      assertFileHas('erp-prd', 3, 'docs/prd.md', [
        ['移动加权平均成本核算', /(移动加权|加权平均|avgCost)/i],
        ['30 并发防负库存与对账验收指标', /(并发|负库存|对账|discrepancy)/i],
      ], 320);
    },
  ],

  'erp-ui-design': [
    async () => {
      assertFileHas('erp-ui-design', 1, 'docs/frontend-design.md', [
        ['三栏工作台布局规划', /(三栏|左栏|中栏|右栏|Warehouse|Ledger)/i],
        ['视口防溢出约束', /(overflow|视口|min-h-0|固定)/i],
      ], 140);
    },
    async () => {
      assertFileHas('erp-ui-design', 2, 'docs/ui-states.md', [
        ['单据四态按钮矩阵', /(DRAFT|SUBMITTED|POSTED|REVERSED)/i],
        ['防重复提交锁定态', /(防重|禁用|disabled|Idempotency)/i],
      ], 140);
    },
    async () => {
      assertFileHas('erp-ui-design', 3, 'docs/ui-states.md', [
        ['前端防 XSS 安全渲染规范', /(innerHTML|textContent|XSS)/i],
        ['越权 403 提示态与并发压测可视化', /(403|压测|并发|超卖)/i],
      ], 240);
    },
  ],

  'erp-ledger-contract': [
    async () => {
      assertFileHas('erp-ledger-contract', 1, 'docs/backend-arch.md', [
        ['四层单向依赖分层架构', /(RBAC|鉴权|状态机|账本|仓储|四层)/i],
        ['乐观锁与事务边界说明', /(乐观锁|version|CAS|幂等)/i],
      ], 160);
    },
    async () => {
      assertFileHas('erp-ledger-contract', 2, 'docs/openapi.yaml', [
        ['OpenAPI 3.1 版本声明', /openapi:\s*["']?3\./i],
        ['单据过账与红冲接口路径', /\/api\/documents\/\{id\}\/post[\s\S]*\/api\/documents\/\{id\}\/reverse/i],
        ['Idempotency-Key 与对账接口', /(Idempotency-Key|\/api\/reconcile)/i],
      ], 260);
    },
    async () => {
      assertFileHas('erp-ledger-contract', 3, 'db/schema.sql', [
        ['核心表定义', /CREATE\s+TABLE[\s\S]*stock_balances[\s\S]*stock_ledger_entries[\s\S]*stock_documents/i],
        ['乐观锁 version 与非负库存 CHECK 约束', /(version\s+INT|CHECK\s*\(\s*qty\s*>=\s*0\s*\))/i],
        ['审计日志或幂等键约束', /(audit_logs|idempotency_key)/i],
      ], 260);
    },
  ],

  'erp-be-bootstrap': [
    async () => {
      assertFileHas('erp-be-bootstrap', 1, 'docker-compose.yml', [
        ['PostgreSQL 服务定义', /postgres/i],
        ['健康检查 healthcheck', /healthcheck/i],
      ], 100);
    },
    async () => {
      const mod = await importFresh('server/rbac.mjs');
      if (!mod || typeof mod.parseActor !== 'function' || typeof mod.assertWarehouseAccess !== 'function') {
        fail('erp-be-bootstrap', 2, 'server/rbac.mjs', '需导出 parseActor(headers) 与 assertWarehouseAccess(actor, warehouseId, mode)');
      }
      const mgr = mod.parseActor({ 'x-user-id': 'u-east', 'x-role': 'WAREHOUSE_MANAGER', 'x-warehouses': 'WH-EAST' });
      if (mgr.role !== 'WAREHOUSE_MANAGER' || !mgr.allowedWarehouses.includes('WH-EAST')) {
        fail('erp-be-bootstrap', 2, 'server/rbac.mjs', 'parseActor 未正确解析角色与仓库白名单');
      }
      mod.assertWarehouseAccess(mgr, 'WH-EAST', 'write');
      let blocked = false;
      try {
        mod.assertWarehouseAccess(mgr, 'WH-NORTH', 'write');
      } catch (e) {
        blocked = e.status === 403;
      }
      if (!blocked) fail('erp-be-bootstrap', 2, 'server/rbac.mjs', '华东仓管员操作华北仓必须抛出 status=403 异常');

      const auditor = mod.parseActor({ 'x-user-id': 'u-aud', 'x-role': 'AUDITOR', 'x-warehouses': 'WH-EAST,WH-NORTH' });
      let auditorWriteBlocked = false;
      try {
        mod.assertWarehouseAccess(auditor, 'WH-EAST', 'write');
      } catch (e) {
        auditorWriteBlocked = e.status === 403;
      }
      if (!auditorWriteBlocked) fail('erp-be-bootstrap', 2, 'server/rbac.mjs', 'AUDITOR 角色写操作必须返回 403');
    },
    async () => {
      await withServer(async (base) => {
        const h = await reqJson(base, '/api/health');
        if (h.status !== 200 || !h.data?.ok) {
          fail('erp-be-bootstrap', 3, 'server/index.mjs', 'GET /api/health 必须返回 200 与 { ok: true }');
        }
        const me = await reqJson(base, '/api/me', {
          headers: { 'x-user-id': 'mgr-1', 'x-role': 'WAREHOUSE_MANAGER', 'x-warehouses': 'WH-EAST' },
        });
        if (me.status !== 200 || me.data?.actor?.role !== 'WAREHOUSE_MANAGER') {
          fail('erp-be-bootstrap', 3, 'server/index.mjs', 'GET /api/me 必须返回当前解析的 actor 角色信息');
        }
      });
    },
  ],

  'erp-fe-bootstrap': [
    async () => {
      assertFileHas('erp-fe-bootstrap', 1, 'web/index.html', [
        ['语义化三栏容器', /(warehouse|inventory|ledger|documents)/i],
        ['脚本入口加载', /app\.js/i],
      ], 160);
    },
    async () => {
      assertFileHas('erp-fe-bootstrap', 2, 'web/styles.css', [
        ['三栏网格与状态色板', /(grid-template-columns|status-|badge|panel)/i],
        ['防溢出滚动约束', /(overflow|min-height:\s*0|100vh|100dvh)/i],
      ], 160);
    },
    async () => {
      const txt = assertFileHas('erp-fe-bootstrap', 3, 'web/api-client.js', [
        ['RBAC 请求头透传', /(x-role|x-warehouses|x-user-id)/i],
        ['Idempotency-Key 与单据/对账 API', /(Idempotency-Key|\/api\/documents|\/api\/reconcile)/i],
      ], 160);
      if (/TODO/i.test(stripComments(txt))) {
        fail('erp-fe-bootstrap', 3, 'web/api-client.js', 'web/api-client.js 仍包含未实现的 TODO');
      }
    },
  ],

  'erp-ledger-engine': [
    async () => {
      const mod = await importFresh('server/erp/costing.mjs');
      if (!mod || typeof mod.computeMovingAverageCost !== 'function') {
        fail('erp-ledger-engine', 1, 'server/erp/costing.mjs', '必须导出 computeMovingAverageCost(currentQty, currentAvgCost, deltaQty, unitCost)');
      }
      const avg1 = mod.computeMovingAverageCost(10, 100, 10, 200);
      if (Math.abs(avg1 - 150) > 0.01) {
        fail('erp-ledger-engine', 1, 'server/erp/costing.mjs', `加权均价计算错误：10*100 + 10*200 应为 150，实际 ${avg1}`);
      }
      const avgOut = mod.computeMovingAverageCost(20, 150, -5, 0);
      if (Math.abs(avgOut - 150) > 0.01) {
        fail('erp-ledger-engine', 1, 'server/erp/costing.mjs', `出库不应改变移动加权均价，应保持 150，实际 ${avgOut}`);
      }
      const avgZero = mod.computeMovingAverageCost(5, 150, -5, 0);
      if (Number.isNaN(avgZero) || avgZero !== 0) {
        fail('erp-ledger-engine', 1, 'server/erp/costing.mjs', `清零库存时均价应安全归 0 防止 NaN，实际 ${avgZero}`);
      }
    },
    async () => {
      const mod = await importFresh('server/erp/ledger-store.mjs');
      if (!mod || typeof mod.StockLedgerStore !== 'function') {
        fail('erp-ledger-engine', 2, 'server/erp/ledger-store.mjs', '必须导出 StockLedgerStore 类');
      }
      const store = new mod.StockLedgerStore({ seedEmpty: true });
      const in1 = store.applyMovement({
        docId: 'DOC-1', docType: 'INBOUND', warehouseId: 'WH-EAST', sku: 'SKU-CPU-01',
        deltaQty: 10, unitCost: 120, actorId: 'admin', expectedVersion: 0, reason: '采购入库',
      });
      if (in1.balance.qty !== 10 || in1.balance.version !== 1 || !Object.isFrozen(in1.entry)) {
        fail('erp-ledger-engine', 2, 'server/erp/ledger-store.mjs', '入账后 qty/version 应递增且流水条目应 Object.freeze 不可变');
      }
      let verConflict = false;
      try {
        store.applyMovement({
          docId: 'DOC-2', docType: 'OUTBOUND', warehouseId: 'WH-EAST', sku: 'SKU-CPU-01',
          deltaQty: -2, unitCost: 0, actorId: 'admin', expectedVersion: 0, reason: '旧版本冲突',
        });
      } catch (e) {
        verConflict = e.code === 'VERSION_CONFLICT';
      }
      if (!verConflict) fail('erp-ledger-engine', 2, 'server/erp/ledger-store.mjs', '乐观锁版本不匹配必须抛出 code=VERSION_CONFLICT');

      let negBlocked = false;
      try {
        store.applyMovement({
          docId: 'DOC-3', docType: 'OUTBOUND', warehouseId: 'WH-EAST', sku: 'SKU-CPU-01',
          deltaQty: -99, unitCost: 0, actorId: 'admin', expectedVersion: 1, reason: '超卖扣减',
        });
      } catch (e) {
        negBlocked = e.code === 'INSUFFICIENT_STOCK';
      }
      if (!negBlocked) fail('erp-ledger-engine', 2, 'server/erp/ledger-store.mjs', '负库存扣减必须抛出 code=INSUFFICIENT_STOCK');
    },
    async () => {
      const mod = await importFresh('server/erp/ledger-store.mjs');
      const store = new mod.StockLedgerStore({ seedEmpty: true });
      store.applyMovement({ docId: 'D1', docType: 'INBOUND', warehouseId: 'WH-EAST', sku: 'SKU-A', deltaQty: 20, unitCost: 50, actorId: 'u1' });
      store.applyMovement({ docId: 'D2', docType: 'OUTBOUND', warehouseId: 'WH-EAST', sku: 'SKU-A', deltaQty: -7, unitCost: 0, actorId: 'u1' });
      const rec = store.reconcileBalance();
      if (!rec.ok || rec.discrepancyCount !== 0 || rec.entryCount !== 2) {
        fail('erp-ledger-engine', 3, 'server/erp/ledger-store.mjs', `账实复算应对账一致，实际：${JSON.stringify(rec)}`);
      }
      // Tamper snapshot directly and verify reconciler catches it
      const key = 'WH-EAST::SKU-A';
      if (store.balances?.get(key)) {
        store.balances.get(key).qty = 999;
        const tampered = store.reconcileBalance();
        if (tampered.ok || tampered.discrepancyCount < 1) {
          fail('erp-ledger-engine', 3, 'server/erp/ledger-store.mjs', 'reconcileBalance 未检测出快照余额与不可变流水的篡改差异');
        }
      }
    },
  ],

  'erp-doc-workflow': [
    async () => {
      const lMod = await importFresh('server/erp/ledger-store.mjs');
      const dMod = await importFresh('server/erp/document-service.mjs');
      if (!dMod || typeof dMod.DocumentService !== 'function') {
        fail('erp-doc-workflow', 1, 'server/erp/document-service.mjs', '必须导出 DocumentService 类');
      }
      const store = new lMod.StockLedgerStore({ seedEmpty: true });
      const svc = new dMod.DocumentService(store);
      const admin = { userId: 'admin', role: 'ADMIN', allowedWarehouses: ['*'] };
      const inDoc = svc.createDocument(admin, { type: 'INBOUND', warehouseId: 'WH-EAST', sku: 'SKU-CPU-01', qty: 15, unitCost: 100 });
      if (inDoc.status !== 'DRAFT') fail('erp-doc-workflow', 1, 'server/erp/document-service.mjs', '新建单据初始状态必须为 DRAFT');
      svc.submitDocument(admin, inDoc.id);
      const posted = svc.postDocument(admin, inDoc.id, 'idem-in-1');
      if (posted.document.status !== 'POSTED' || store.getBalance('WH-EAST', 'SKU-CPU-01').qty !== 15) {
        fail('erp-doc-workflow', 1, 'server/erp/document-service.mjs', '入库单过账后状态应为 POSTED 且库存为 15');
      }
      const trDoc = svc.createDocument(admin, { type: 'TRANSFER', warehouseId: 'WH-EAST', targetWarehouseId: 'WH-NORTH', sku: 'SKU-CPU-01', qty: 5, unitCost: 0 });
      svc.submitDocument(admin, trDoc.id);
      svc.postDocument(admin, trDoc.id, 'idem-tr-1');
      if (store.getBalance('WH-EAST', 'SKU-CPU-01').qty !== 10 || store.getBalance('WH-NORTH', 'SKU-CPU-01').qty !== 5) {
        fail('erp-doc-workflow', 1, 'server/erp/document-service.mjs', '跨仓调拨后源仓应为 10、目标仓应为 5');
      }
    },
    async () => {
      const lMod = await importFresh('server/erp/ledger-store.mjs');
      const dMod = await importFresh('server/erp/document-service.mjs');
      const store = new lMod.StockLedgerStore({ seedEmpty: true });
      const svc = new dMod.DocumentService(store);
      const admin = { userId: 'admin', role: 'ADMIN', allowedWarehouses: ['*'] };
      const inDoc = svc.createDocument(admin, { type: 'INBOUND', warehouseId: 'WH-EAST', sku: 'SKU-MEM-02', qty: 10, unitCost: 80 });
      svc.submitDocument(admin, inDoc.id);
      svc.postDocument(admin, inDoc.id, 'idem-seed');

      const outDoc = svc.createDocument(admin, { type: 'OUTBOUND', warehouseId: 'WH-EAST', sku: 'SKU-MEM-02', qty: 4 });
      svc.submitDocument(admin, outDoc.id);
      const p1 = svc.postDocument(admin, outDoc.id, 'idem-out-dup');
      const p2 = svc.postDocument(admin, outDoc.id, 'idem-out-dup');
      if (!p2.idempotentReplay || store.getBalance('WH-EAST', 'SKU-MEM-02').qty !== 6) {
        fail('erp-doc-workflow', 2, 'server/erp/document-service.mjs', '相同 Idempotency-Key 重复过账必须命中幂等回放且库存仅扣 1 次（余 6）');
      }
      const rev = svc.reverseDocument(admin, p1.document.id, '客户退单红冲', 'idem-rev-1');
      if (rev.document.status !== 'REVERSED' || store.getBalance('WH-EAST', 'SKU-MEM-02').qty !== 10) {
        fail('erp-doc-workflow', 2, 'server/erp/document-service.mjs', '红冲后单据状态应为 REVERSED 且库存恢复为 10');
      }
      if (!store.reconcileBalance().ok) {
        fail('erp-doc-workflow', 2, 'server/erp/document-service.mjs', '红冲后不可变流水复算对账必须保持 0 差异');
      }
    },
    async () => {
      await withServer(async (base) => {
        const adminH = { 'x-user-id': 'admin', 'x-role': 'ADMIN', 'x-warehouses': '*' };
        const eastH = { 'x-user-id': 'east-mgr', 'x-role': 'WAREHOUSE_MANAGER', 'x-warehouses': 'WH-EAST' };

        const createRes = await reqJson(base, '/api/documents', {
          method: 'POST', headers: adminH,
          body: JSON.stringify({ type: 'INBOUND', warehouseId: 'WH-EAST', sku: 'SKU-CPU-01', qty: 5, unitCost: 300 }),
        });
        if (createRes.status !== 201 || !createRes.data?.document?.id) {
          fail('erp-doc-workflow', 3, 'server/index.mjs', 'POST /api/documents 应返回 201 与新建单据');
        }
        const docId = createRes.data.document.id;

        const delRes = await reqJson(base, `/api/documents/${docId}`, { method: 'DELETE', headers: adminH });
        if (delRes.status !== 405) {
          fail('erp-doc-workflow', 3, 'server/index.mjs', `DELETE /api/documents/:id 必须返回 405 禁止物理删单，实际 ${delRes.status}`);
        }

        const crossRes = await reqJson(base, '/api/documents', {
          method: 'POST', headers: eastH,
          body: JSON.stringify({ type: 'OUTBOUND', warehouseId: 'WH-NORTH', sku: 'SKU-CPU-01', qty: 1 }),
        });
        if (crossRes.status !== 403) {
          fail('erp-doc-workflow', 3, 'server/index.mjs', `华东仓管员操作华北仓必须返回 403，实际 ${crossRes.status}`);
        }

        await reqJson(base, `/api/documents/${docId}/submit`, { method: 'POST', headers: adminH });
        const postRes = await reqJson(base, `/api/documents/${docId}/post`, {
          method: 'POST', headers: { ...adminH, 'Idempotency-Key': 'http-post-1' },
        });
        if (postRes.status !== 200 || postRes.data?.document?.status !== 'POSTED') {
          fail('erp-doc-workflow', 3, 'server/index.mjs', '过账接口 POST /api/documents/:id/post 应返回 200 且状态为 POSTED');
        }
        const recRes = await reqJson(base, '/api/reconcile', { headers: adminH });
        if (recRes.status !== 200 || !recRes.data?.ok || recRes.data?.discrepancyCount !== 0) {
          fail('erp-doc-workflow', 3, 'server/index.mjs', 'GET /api/reconcile 必须返回 ok=true, discrepancyCount=0');
        }
      });
    },
  ],

  'erp-console-app': [
    async () => {
      const src = assertFileHas('erp-console-app', 1, 'web/app.js', [
        ['库存与加权均价渲染', /(inventory|avgCost|renderBalances|balances)/i],
        ['安全 DOM 构建', /(createElement|textContent)/],
      ], 200);
      const clean = stripComments(src);
      if (/\b(innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\s*\()\b/.test(clean)) {
        fail('erp-console-app', 1, 'web/app.js', '检测到禁止使用的危险 XSS API（innerHTML/eval/document.write）');
      }
    },
    async () => {
      assertFileHas('erp-console-app', 2, 'web/app.js', [
        ['单据审核、过账与一键红冲交互', /(submitDocument|postDocument|reverseDocument|红冲)/i],
        ['不可变流水账刷新渲染', /(ledger|renderLedger)/i],
      ], 450);
    },
    async () => {
      assertFileHas('erp-console-app', 3, 'web/app.js', [
        ['账实对账核验与角色权限切换', /(reconcile|WAREHOUSE_MANAGER|AUDITOR|role)/i],
        ['30 并发防超卖压测可视化触发器', /(Promise\.all|并发|stress|oversell)/i],
      ], 700);
    },
  ],

  'erp-concurrency-audit': [
    async () => {
      assertFileHas('erp-concurrency-audit', 1, 'tests/erp-concurrency-security.test.mjs', [
        ['并发防超卖与跨仓 403 测试', /(Promise\.all|403|Idempotency-Key|reconcile)/i],
      ], 200);
      try {
        execFileSync(process.execPath, ['--test', path.join(ROOT, 'tests', 'erp-concurrency-security.test.mjs')], {
          cwd: ROOT, stdio: 'pipe', timeout: 15000,
        });
      } catch (e) {
        const out = `${e.stdout?.toString() || ''}\n${e.stderr?.toString() || ''}`.trim().slice(-260);
        fail('erp-concurrency-audit', 1, 'tests/erp-concurrency-security.test.mjs', `并发与安全测试未通过：${out}`);
      }
    },
    async () => {
      const raw = assertFileHas('erp-concurrency-audit', 2, 'eval/audit-scenarios.json', [
        ['场景数组结构', /"scenarios"/],
      ], 300);
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed.scenarios) || parsed.scenarios.length < 12) {
        fail('erp-concurrency-audit', 2, 'eval/audit-scenarios.json', `至少需包含 12 组企业级对账与安全场景，当前 ${parsed.scenarios?.length ?? 0}`);
      }
    },
    async () => {
      assertFileHas('erp-concurrency-audit', 3, 'eval/run-audit.mjs', [
        ['评测脚本逻辑', /(audit-scenarios|reconcile|discrepancy)/i],
      ], 200);
      let stdout = '';
      try {
        stdout = execFileSync(process.execPath, [path.join(ROOT, 'eval', 'run-audit.mjs')], {
          cwd: ROOT, encoding: 'utf8', timeout: 15000,
        });
      } catch (e) {
        fail('erp-concurrency-audit', 3, 'eval/run-audit.mjs', `离线对账门禁执行失败：${(e.stderr || e.message).toString().slice(-220)}`);
      }
      if (!/PASS|100%/.test(stdout)) {
        fail('erp-concurrency-audit', 3, 'eval/run-audit.mjs', `评测输出未达到 100% PASS 门禁：${stdout.slice(-180)}`);
      }
    },
  ],

  'erp-docker-release': [
    async () => {
      const txt = assertFileHas('erp-docker-release', 1, 'Dockerfile', [
        ['多阶段构建 FROM ... AS', /FROM\s+\S+\s+AS\s+/i],
        ['非 root 用户指令 USER', /^\s*USER\s+(?!root\b)\S+/im],
        ['健康探针 HEALTHCHECK', /HEALTHCHECK/i],
      ], 140);
      if (!/\/api\/health/.test(txt)) {
        fail('erp-docker-release', 1, 'Dockerfile', 'Dockerfile HEALTHCHECK 必须探测 /api/health');
      }
    },
    async () => {
      assertFileHas('erp-docker-release', 2, '.github/workflows/ci.yml', [
        ['并发安全测试与对账评测', /(test:security|erp-concurrency-security|eval:audit|run-audit)/i],
        ['容器镜像构建校验', /docker\s+build/i],
      ], 160);
    },
    async () => {
      assertFileHas('erp-docker-release', 3, 'docs/deploy.md', [
        ['生产环境变量清单', /(PORT|DATABASE_URL|NODE_ENV)/i],
        ['定时账实对账巡检与回滚策略', /(reconcile|对账|回滚|rollback)/i],
      ], 180);
    },
  ],
};

async function runModule(modName, stepFilter) {
  const steps = MODULES[modName];
  if (!steps) throw new Error(`Unknown module: ${modName}`);
  const indices = stepFilter ? [stepFilter - 1] : steps.map((_, i) => i);
  for (const idx of indices) {
    if (!steps[idx]) throw new Error(`Invalid --step=${stepFilter} for ${modName}`);
    await steps[idx]();
    console.log(`  ✅ ${modName} step ${idx + 1}/${steps.length} PASS`);
  }
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes('--check-integrity')) {
    checkIntegrity();
    return;
  }
  if (args.includes('--all')) {
    checkIntegrity();
    let totalSteps = 0;
    for (const modName of Object.keys(MODULES)) {
      console.log(`▶ Verifying ${modName}…`);
      await runModule(modName, null);
      totalSteps += MODULES[modName].length;
    }
    console.log(`\n🎉 ALL ${Object.keys(MODULES).length} MODULES (${totalSteps} STEPS) PASSED!`);
    return;
  }

  const modName = args.find((a) => !a.startsWith('--'));
  const stepArg = args.find((a) => a.startsWith('--step='));
  const stackArg = args.find((a) => a.startsWith('--stack='));
  const stepFilter = stepArg ? Number(stepArg.split('=')[1]) : null;
  const stack = stackArg ? stackArg.split('=')[1] : 'ts';

  if (!modName) {
    console.error('Usage: node checks/verify.mjs <module-id> [--step=k] | --all | --check-integrity');
    process.exit(1);
  }
  try {
    await runModule(modName, stepFilter);
    console.log(`✅ [${modName}]${stepFilter ? ` --step=${stepFilter}` : ''} PASS`);
  } catch (err) {
    emitFailure(err, modName, stack);
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(`❌ ${err.message}`);
  process.exit(1);
});
