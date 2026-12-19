# 单据状态机与前端安全交互规范

## 1. 单据四态操作按钮矩阵

| 当前状态 | 状态色板 | 允许主动作 | 禁止动作 |
| :--- | :--- | :--- | :--- |
| `DRAFT`（草稿） | 蓝灰 | 提交审核 (`SUBMIT`) | 禁止直接过账、禁止物理删除 |
| `SUBMITTED`（待过账） | 琥珀黄 | 审核过账 (`POST`，自动携带 `Idempotency-Key`) | 禁止红冲 |
| `POSTED`（已过账） | 翡翠绿 | 一键红冲 (`REVERSE`) | 禁止再次过账、禁止物理删除（尝试 DELETE 提示 405） |
| `REVERSED`（已红冲） | 玫瑰红 | 仅查看镜像冲销流水与审计记录 | 禁止重复红冲（防重按钮 `disabled`） |

## 2. 防重复提交与锁态设计
- 单据提交、过账、红冲按钮在请求进行中立即置为 `disabled` 并展示加载态，同时由 API Client 附加确定性 `Idempotency-Key`，确保双击或弱网重试不会重复扣减库存。

## 3. 前端防 XSS 与异常态规范
- **严禁使用 `innerHTML`、`outerHTML`、`insertAdjacentHTML`、`eval` 与 `document.write`**，所有单据号、SKU、红冲原因与审计日志全部通过 `document.createElement` + `textContent` 安全渲染。
- **越权 `403` 提示态**：当切换为「华东仓管员 (`WH-EAST`)」并尝试操作华北仓单据时，顶部弹出醒目红框提示 `403 FORBIDDEN_WAREHOUSE`。
- **30 并发防超卖可视化**：右栏压测卡一键并发发出 30 个同 SKU 出库单，实时展示「成功 10 / 乐观锁拦截 20 / 余额 0 / 对账 0 差异」结果条。
