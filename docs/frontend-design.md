# 前端进销存工作台交互原型设计

## 1. 三栏暗色企业工作台布局

| 区域 | 职责 | 滚动与视口约束 |
| :--- | :--- | :--- |
| **顶部状态栏** | 身份切换（ADMIN / 华东仓管员 / 审计员）、账实一键对账徽章（0 差异绿标） | `flex-shrink: 0` 固定不滚动 |
| **左栏（仓库与实时库存）** | 仓库筛选 + SKU 库存余额卡片（显示数量、`avgCost` 移动均价、版本号 `vN`） | `min-height: 0; overflow-y: auto` 独立滚动 |
| **中栏（单据审批与不可变流水）** | 上部新建单据表单与待办单据队列（提交/过账/一键红冲），下部 Append-Only 库存流水账表 | `min-height: 0; overflow-y: auto` 独立滚动 |
| **右栏（并发压测与审计日志）** | 「30 并发抢扣防超卖压测」实时看板（成功/拒单/剩余库存计数）+ 不可变操作审计时间轴 | `min-height: 0; overflow-y: auto` 独立滚动 |

## 2. 视口防溢出原则
- 根容器采用 `height: 100dvh; overflow: hidden; display: grid; grid-template-rows: auto minmax(0, 1fr)`，避免整页无限拉长或按钮被截断。
- 中央区域使用 `grid-template-columns: 280px minmax(0, 1fr) 320px`，小屏（`< 1024px`）自动回退单列流式排版。
