export const ROLES = ['ADMIN', 'WAREHOUSE_MANAGER', 'AUDITOR'];

function httpError(status, code, message) {
  const err = new Error(message);
  err.status = status;
  err.code = code;
  return err;
}

export function parseActor(headers = {}) {
  const norm = {};
  for (const [k, v] of Object.entries(headers || {})) {
    norm[k.toLowerCase()] = Array.isArray(v) ? v[0] : v;
  }
  const userId = String(norm['x-user-id'] || 'admin-01').trim() || 'admin-01';
  const rawRole = String(norm['x-role'] || 'ADMIN').trim().toUpperCase();
  const role = ROLES.includes(rawRole) ? rawRole : 'AUDITOR';
  const rawWh = String(norm['x-warehouses'] || (role === 'ADMIN' ? '*' : '')).trim();
  const allowedWarehouses =
    role === 'ADMIN' || rawWh === '*'
      ? ['*']
      : rawWh
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);

  return { userId, role, allowedWarehouses };
}

export function canAccessWarehouse(actor, warehouseId) {
  if (!actor) return false;
  if (actor.role === 'ADMIN' || actor.allowedWarehouses.includes('*')) return true;
  return actor.allowedWarehouses.includes(warehouseId);
}

export function assertWarehouseAccess(actor, warehouseId, mode = 'read') {
  if (!actor) throw httpError(401, 'UNAUTHORIZED', '缺少操作人身份上下文');
  if (mode === 'write' && actor.role === 'AUDITOR') {
    throw httpError(403, 'FORBIDDEN_ROLE', `审计员 (${actor.userId}) 仅拥有只读权限，禁止执行写操作`);
  }
  if (!canAccessWarehouse(actor, warehouseId)) {
    throw httpError(
      403,
      'FORBIDDEN_WAREHOUSE',
      `越权拦截：用户 ${actor.userId} (${actor.role}) 无权访问仓库 ${warehouseId}`,
    );
  }
}
