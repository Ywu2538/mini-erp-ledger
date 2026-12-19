# MiniERP Ledger 生产部署、定时对账与回滚手册

## 1. 生产环境变量清单
- `NODE_ENV=production`
- `PORT=3000`
- `DATABASE_URL=postgresql://erp:<strong-password>@postgres:5432/mini_erp`

## 2. 每日定时账实对账巡检（Reconciliation Cron）
- 每日凌晨 02:00 通过定时任务调用 `GET /api/reconcile`，断言 `ok === true && discrepancyCount === 0`；若出现任何非零差异，立即触发值班告警并冻结异常仓库自动过账，严禁手工直接 `UPDATE stock_balances`。

## 3. 零停机发布与回滚策略（Rollback）
- 发布前按版本打 Tag（如 `mini-erp-ledger:v1.2.0`），切换流量前先探测 `GET /api/health` 返回 `200`。
- 若上线后 5 分钟内错误率异常，直接将镜像回滚至上一稳定版本 Tag（`docker compose up -d --no-deps erp-api`），因为库存流水采用 Append-Only 向前兼容 Schema，无需破坏性降级数据表。
