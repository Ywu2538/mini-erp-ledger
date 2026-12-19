# 后端四层单向依赖分层架构设计

## 1. 四层职责与单向依赖

```text
HTTP 入口 & RBAC 鉴权层 (server/index.mjs + server/rbac.mjs)
        │  解析 x-user-id / x-role / x-warehouses / Idempotency-Key
        ▼
单据状态机与幂等编排层 (server/erp/document-service.mjs)
        │  校验 DRAFT->SUBMITTED->POSTED->REVERSED、跨仓调拨原子回滚、一键红冲
        ▼
不可变库存账本与成本计算层 (server/erp/ledger-store.mjs + server/erp/costing.mjs)
        │  移动加权均价纯函数、版本 CAS 乐观锁、非负检查、Append-Only 流水与复算对账
        ▼
持久化仓储与事务边界层 (PostgreSQL 17 / db/schema.sql)
```

## 2. 并发与事务一致性设计
- **乐观锁版本控制（CAS）**：`UPDATE stock_balances SET qty = qty + $delta, version = version + 1 WHERE warehouse_id = $1 AND sku = $2 AND version = $expected AND qty + $delta >= 0`。
- **幂等键唯一索引**：`idempotency_key` 唯一约束保证并发/重放请求直接命中缓存结果，绝不重复扣减库存。
- **跨仓调拨补偿保护**：先扣源仓、再增目标仓；若目标仓失败立即回滚源仓变动（数据库事务或内存原子补偿），防止“库存凭空消失”。
