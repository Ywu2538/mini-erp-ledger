import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseActor } from './rbac.mjs';
import { StockLedgerStore } from './erp/ledger-store.mjs';
import { DocumentService } from './erp/document-service.mjs';

const WEB_DIR = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', 'web');
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
};

function sendJson(res, status, payload) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(payload));
}

async function readBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  if (!chunks.length) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    const err = new Error('请求体必须为合法 JSON');
    err.status = 400;
    err.code = 'INVALID_JSON';
    throw err;
  }
}

export function createApp({ ledgerStore, docService } = {}) {
  const ledger = ledgerStore ?? new StockLedgerStore();
  const docs = docService ?? new DocumentService(ledger);

  return http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url || '/', 'http://127.0.0.1');
      const pathname = url.pathname;
      const method = req.method || 'GET';
      const actor = parseActor(req.headers);

      if (pathname === '/api/health' && method === 'GET') {
        return sendJson(res, 200, { ok: true, service: 'mini-erp-ledger', version: '1.0.0' });
      }
      if (pathname === '/api/me' && method === 'GET') {
        return sendJson(res, 200, { actor });
      }
      if (pathname === '/api/warehouses' && method === 'GET') {
        return sendJson(res, 200, { warehouses: ledger.getWarehouses(), skus: ledger.getSkus() });
      }
      if (pathname === '/api/inventory' && method === 'GET') {
        return sendJson(res, 200, { balances: ledger.listBalances(actor.allowedWarehouses) });
      }
      if (pathname === '/api/ledger' && method === 'GET') {
        return sendJson(res, 200, { entries: ledger.listLedger(actor.allowedWarehouses) });
      }
      if (pathname === '/api/audit-logs' && method === 'GET') {
        return sendJson(res, 200, { logs: ledger.listAuditLogs() });
      }
      if (pathname === '/api/reconcile' && method === 'GET') {
        return sendJson(res, 200, ledger.reconcileBalance());
      }
      if (pathname === '/api/documents' && method === 'GET') {
        return sendJson(res, 200, { documents: docs.listDocuments(actor) });
      }
      if (pathname === '/api/documents' && method === 'POST') {
        const body = await readBody(req);
        const document = docs.createDocument(actor, body);
        return sendJson(res, 201, { document });
      }

      const docMatch = pathname.match(/^\/api\/documents\/([^/]+)(?:\/(submit|post|reverse))?$/);
      if (docMatch) {
        const docId = decodeURIComponent(docMatch[1]);
        const action = docMatch[2];
        if (!action && method === 'DELETE') {
          return sendJson(res, 405, {
            code: 'HARD_DELETE_FORBIDDEN',
            error: '企业 ERP 审计红线：严禁物理删除业务单据，请调用 POST /api/documents/:id/reverse 红冲冲销。',
          });
        }
        if (!action && method === 'GET') {
          return sendJson(res, 200, { document: docs.getDocument(actor, docId) });
        }
        if (action === 'submit' && method === 'POST') {
          return sendJson(res, 200, { document: docs.submitDocument(actor, docId) });
        }
        if (action === 'post' && method === 'POST') {
          const idemKey = String(req.headers['idempotency-key'] || '');
          return sendJson(res, 200, docs.postDocument(actor, docId, idemKey));
        }
        if (action === 'reverse' && method === 'POST') {
          const body = await readBody(req);
          const idemKey = String(req.headers['idempotency-key'] || '');
          return sendJson(res, 200, docs.reverseDocument(actor, docId, body?.reason || '业务红冲冲销', idemKey));
        }
      }

      if (pathname.startsWith('/api/')) {
        return sendJson(res, 404, { code: 'NOT_FOUND', error: `未找到接口：${method} ${pathname}` });
      }

      // Static frontend hosting
      const rel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
      const fullPath = path.resolve(WEB_DIR, rel);
      if (!fullPath.startsWith(WEB_DIR) || !fs.existsSync(fullPath) || fs.statSync(fullPath).isDirectory()) {
        res.writeHead(404);
        res.end('Not Found');
        return;
      }
      const ext = path.extname(fullPath);
      res.writeHead(200, { 'content-type': MIME[ext] || 'application/octet-stream' });
      fs.createReadStream(fullPath).pipe(res);
    } catch (err) {
      sendJson(res, err.status || 500, {
        code: err.code || 'INTERNAL_ERROR',
        error: err.message || '服务端异常',
      });
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT || 3000);
  const server = createApp();
  server.listen(port, '127.0.0.1', () => {
    console.log(`🚀 MiniERP Ledger listening on http://127.0.0.1:${port}`);
  });
}
