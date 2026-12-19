# MiniERP Ledger — 产品需求规格说明书 (PRD)

## 1. 核心业务实体与多仓 RBAC 数据权限矩阵

### 1.1 核心实体
- **仓库（Warehouse）**：`WH-EAST`（华东总仓）、`WH-NORTH`（华北分仓）、`WH-SOUTH`（华南直发仓）
- **物料（SKU）**：`SKU-CPU-01`（AI 加速模组）、`SKU-MEM-02`（工业 ECC 内存）、`SKU-SSD-03`（企业级 NVMe 固态）
- **库存快照（Stock Balance）**：按 `(warehouseId, sku)` 唯一标识，持有当前数量 `qty`、移动加权均价 `avgCost`、乐观锁版本号 `version`
- **不可变库存流水（Stock Ledger Entry）**：Append-Only 不可变流水，记录每笔变动前后余额与单据来源
- **业务单据（Stock Document）**：采购入库 `INBOUND`、销售出库 `OUTBOUND`、跨仓调拨 `TRANSFER`

### 1.2 RBAC 角色与仓库级数据权限矩阵
| 角色 | 仓库范围 (`allowedWarehouses`) | 允许操作 | 越权响应 |
| :--- | :--- | :--- | :--- |
| `ADMIN` | `*`（全仓） | 建单、提交、过账、红冲、跨仓调拨、对账 | - |
| `WAREHOUSE_MANAGER` | 白名单（如 `WH-EAST`） | 仅限本人负责仓库的读写、过账与红冲 | 操作非白名单仓库返回 `403 FORBIDDEN_WAREHOUSE` |
| `AUDITOR` | 指定或全仓只读 | 查库存、查流水、查审计日志、执行对账 | 任何写操作返回 `403 FORBIDDEN_ROLE` |

## 2. 不可变单据状态机与红冲会计准则

```text
DRAFT ──(submit)──▶ SUBMITTED ──(post)──▶ POSTED ──(reverse)──▶ REVERSED
```

- **严格禁止物理删单**：任何已创建业务单据调用 `DELETE /api/documents/:id` 一律返回 `405 HARD_DELETE_FORBIDDEN`。
- **纠错必须红冲（Reversal）**：已过账（`POSTED`）单据若录入有误或客户退单，必须调用 `POST /api/documents/:id/reverse`，生成数量符号完全相反的镜像 `REVERSAL` 流水并将单据状态置为 `REVERSED`，同步写入不可变 `audit_logs`。
- **幂等过账**：过账与红冲均强制支持 `Idempotency-Key`，网络超时重试返回原结果，杜绝双扣库存。

## 3. 移动加权成本核算与量化验收指标

- **移动加权平均成本（Moving Weighted Average）**：
  - 入库重算：`avgCost_new = (qty_old * avgCost_old + qty_in * unitCost) / (qty_old + qty_in)`（保留 2 位小数）
  - 出库沿用当前 `avgCost`；库存清零时均价安全归 `0`，杜绝 `NaN`
- **量化验收门禁**：
  1. **高并发防超卖**：库存为 `10` 时发起 `30` 并发同时抢扣 `1` 件，必须严格 `10` 成功、`20` 拒单（`409 INSUFFICIENT_STOCK`）、最终余额恒为 `0`，**负库存率 = 0%**。
  2. **账实 100% 一致**：任意时刻执行 `/api/reconcile` 重放全部不可变流水，与快照余额差异数 `discrepancyCount === 0`。
  3. **跨仓越权拦截率 = 100%**，**物理删单拦截率 = 100%**。
