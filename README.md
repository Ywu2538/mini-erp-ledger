# MiniERP Ledger — 多仓进销存、不可变库存账本与审批红冲系统

> SuperUnknown 项目实战第 3 门课独立模板仓 · 对标 **ERPNext (42k+★)** · **芋道 ERP (41k+★)** · **华夏 ERP**

## 核心工程能力（拒绝玩具 CRUD）
1. **不可变单据状态机与红冲审计**：采购入库（`INBOUND`）、销售出库（`OUTBOUND`）、跨仓调拨（`TRANSFER`）严格遵循 `DRAFT → SUBMITTED → POSTED → REVERSED`，严禁物理删单（`DELETE` 返回 `405`），纠错必须一键红冲并落审计日志。
2. **Stock Ledger 不可变库存流水账 + 移动加权成本**：仅追加写流水，快照余额带乐观锁版本号且可通过全量流水 100% 复算对账（`discrepancyCount === 0`）。
3. **高并发防超卖与幂等防重**：30 并发抢扣 10 件库存严格 10 成功 / 20 拒单 / 余额恒为 `0`；支持 `Idempotency-Key` 防止网络重试双扣。
4. **RBAC + 仓库级数据权限隔离**：`ADMIN` / `WAREHOUSE_MANAGER` / `AUDITOR` 三角色，华东仓管员越权访问华北仓返回 `403`。

## 快速开始
```bash
# 1. 查看本地黑盒验收完整性
node checks/verify.mjs --check-integrity

# 2. 按课程工作台引导逐步自检（例如模块 1 第 1 步）
node checks/verify.mjs erp-prd --step=1

# 3. 完成后启动本地全栈 ERP 服务（默认 http://127.0.0.1:3000）
npm start
```

## 分支说明
- `main`：干净的学员起点骨架（所有 10 个模块初始自检均为 RED）。
- `solution`：官方完整参考实现（通过 10/10 模块、30/30 步骤黑盒验证与 30 并发压测，运行 `npm start` 即可在浏览器体验完整 ERP 控制台）。
