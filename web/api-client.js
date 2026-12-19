export function createErpClient(getActor) {
  async function request(url, { method = 'GET', body, idempotencyKey } = {}) {
    const actor = getActor();
    const headers = {
      'content-type': 'application/json',
      'x-user-id': actor.userId,
      'x-role': actor.role,
      'x-warehouses': actor.warehouses,
    };
    if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;

    const res = await fetch(url, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data.error || `HTTP ${res.status}`);
      err.status = res.status;
      err.code = data.code || 'HTTP_ERROR';
      throw err;
    }
    return data;
  }

  return {
    getWarehouses: () => request('/api/warehouses'),
    getInventory: () => request('/api/inventory'),
    getLedger: () => request('/api/ledger'),
    getDocuments: () => request('/api/documents'),
    getAuditLogs: () => request('/api/audit-logs'),
    reconcile: () => request('/api/reconcile'),
    createDocument: (payload) => request('/api/documents', { method: 'POST', body: payload }),
    submitDocument: (id) => request(`/api/documents/${encodeURIComponent(id)}/submit`, { method: 'POST' }),
    postDocument: (id, key) =>
      request(`/api/documents/${encodeURIComponent(id)}/post`, { method: 'POST', idempotencyKey: key || `post-${id}` }),
    reverseDocument: (id, reason, key) =>
      request(`/api/documents/${encodeURIComponent(id)}/reverse`, {
        method: 'POST',
        body: { reason },
        idempotencyKey: key || `rev-${id}`,
      }),
    tryHardDelete: (id) => request(`/api/documents/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  };
}
