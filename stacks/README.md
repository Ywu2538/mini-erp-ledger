# 多技术栈扩展约定 (`stacks/`)

本课程的默认黑盒实现位于 `server/`（Node 22+ 零依赖 ESM）与 `web/`（原生零框架安全前端），同时预留以下企业级多语言技术栈扩展目录与同名 HTTP/SQL 契约：

- `stacks/be-java/`：Java 21 + Spring Boot 3.5 + MyBatis-Plus / Spring Data JPA + PostgreSQL（对标芋道 ERP / 华夏 ERP，复用 `docs/openapi.yaml` 与 `db/schema.sql`）
- `stacks/be-go/`：Go 1.23 + Gin + pgx + SQLC
- `stacks/be-py/`：Python 3.12 + FastAPI + SQLAlchemy 2
- `stacks/fe-vue/`：Vue 3.5 + TypeScript + Element Plus / Tailwind（消费同一套 `/api/*` 契约）

所有技术栈只要满足 `docs/openapi.yaml` 契约与 `checks/verify.mjs` 对应的黑盒测试，即可通过对应的 `check-04a-ledger-<stack>` / `check-04b-workflow-<stack>` CI 门禁。
