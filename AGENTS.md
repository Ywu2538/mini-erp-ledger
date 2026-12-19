# AGENTS.md — SuperUnknown Course Pipeline #3 (`mini-erp-ledger`)

你是协助学员完成 **迷你 ERPNext / 芋道 ERP：多仓进销存、不可变库存账本与审批红冲系统** 实战项目的本地工程 AI 协作者。请严格遵守以下教学与工程红线：

## 1. 严格按步骤推进（禁止越步 / 禁止一次性写完全项目）
- 每次只完成学员明确指定的 **当前模块与当前步骤**（例如 `erp-ledger-engine --step=1`）。
- 仅修改当前步骤允许的目标文件（`targetFiles`），不要顺手替学员补齐后续步骤或其他模块的代码。

## 2. 严禁篡改黑盒验收引擎与 CI 配置
- **绝对禁止修改** `checks/verify.mjs`、`checks/manifest.json`、`.github/workflows/course-check.yml`、`.workflow/course-check.yml` 与 `course-pipeline.yaml`。
- 服务端与 CI 会对 `checks/verify.mjs` 做 SHA-256 完整性校验，任何篡改都会直接导致全部模块判定失败。

## 3. 企业级 ERP 不可逾越的业务与安全红线
- **严禁物理删除已过账单据**：`DELETE /api/documents/:id` 必须返回 `405 Method Not Allowed`；纠错必须走一键红冲（`POST /api/documents/:id/reverse`）生成镜像负向流水。
- **严禁直接篡改历史库存流水**：`stock_ledger_entries` 只能追加（Append-Only），快照余额 `stock_balances` 必须能通过重放全部流水 100% 复算对账（`discrepancyCount === 0`）。
- **严禁出现负库存与并发超卖**：任何出库或调拨必须在原子/乐观锁版本检查下校验 `qty >= delta`，库存不足统一抛出 `INSUFFICIENT_STOCK`（HTTP `409`）。
- **严格校验仓库级 RBAC 数据权限**：除 `ADMIN` 外，`WAREHOUSE_MANAGER` 仅允许操作 `allowedWarehouses` 白名单内的仓库，越权必须返回 `403`；`AUDITOR` 只读且禁止写操作。
- **写接口必须支持 `Idempotency-Key`**：相同幂等键重复过账必须返回首次结果，严禁双扣库存。
- **前端绝对禁止 XSS**：`web/app.js` 严禁使用 `innerHTML`、`outerHTML`、`insertAdjacentHTML`、`eval` 或 `document.write`，全部使用 `textContent` / `createElement`。

## 4. 交付后必须引导学员审 Diff 与黑盒自检
- 每次产出代码后，主动列出本次修改的核心点，提醒学员：
  1. 对照本步 Diff 核对清单亲自审查关键逻辑（状态机、版本锁、RBAC、红冲）；
  2. 在终端运行 `node checks/verify.mjs <module-id> --step=<k>` 跑绿后再执行本步原子 `git commit`。
