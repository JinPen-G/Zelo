# 自部署分层诊断

正式只读合同从 `@rental-os/platform-contracts/diagnostics` 导出；受控宿主从 `@rental-os/platform-server/diagnostics` 接入。[字段与同源 schema](../../../platform-contracts/src/diagnostics.ts) · [读取权威](application.ts) · [有界采样](recorder.ts) · [HTTP/文档](http.ts)

`GET /api/platform/diagnostics?limit=100` 沿原 operator 会话，要求当前 SaaS 身份及 `system:params:manage`（保留原 `*` 语义）。应用读取在原数据库事务锁定会话、账号与角色，返回前再次复权。普通租户的同名角色码不开放平台诊断；详细出口不匿名。原 `/api/health` 仍仅表达进程存活。

每次响应独立列出 liveness、readiness、dependencies、installation、authorization、business。各层有自己的观察时间和固定缺项原因；未观察时是 `not_checked / null`，依赖缺失时可以是 `unknown`。安装文件、迁移账、实际运行锁、当前权限和业务可用分别核定，不能相互代替。源码版本、提交、所选锁摘要不冒充实际运行组合；缺可靠来源返回 null。

维护者可以用 `node scripts/ops/platform-doctor-observe.cjs` 单独读取，或原 doctor 的 `--diagnostics` 合并查看。两者使用进程配置 `PLATFORM_DOCTOR_API_URL` 与 `PLATFORM_DOCTOR_ACCESS_TOKEN`，只接受 HTTPS 或回环 HTTP、拒绝重定向、不读取 `.env`、不自动登录。退出码 0 表示所读各层无缺项，1 表示已知拒绝/缺项，2 表示仍有未知/未检查；不能把退出码用于自动执行修复。

## 原对象消费者

selected宿主通过 `PlatformHostContribution.diagnosticOperations` 贡献有限静态操作码；`modules(platform, diagnostics)` 的第二参数为正式 `PlatformHostDiagnostics`。消费模块 `imports: [platform, diagnostics.runtime]`，通过 `/diagnostics` 导出的 `PLATFORM_DIAGNOSTIC_RECORDER`（等于 `diagnostics.recorderToken`）注入宿主同一实例。只使用旧 `modules(platform)` 的贡献继续兼容；不在AI/event模块另建Recorder、通过HTTP登记或修改全局目录。runtime由同一个selected根创建并共享，数据库attach、请求拦截器和原生命周期不重复挂载。

独立宿主从同一出口调用 `createPlatformDiagnosticsRuntime<Dependencies>(options): PlatformHostDiagnostics`。每个应用根只调用一次，再把返回的runtime交给所有消费模块；不能每个模块各建一份。`options`显式接收已有`imports`、静态`operations`、`policy`、可选`correlationKey`、可选`attach: { inject, useFactory(recorder, ...dependencies) }`及`observeRequests`。默认不装请求观察；选择true时复用原请求拦截器。工厂不读取环境、不新建数据库、不接管宿主生命周期，也不开放SaaS维护HTTP；对象消费者仍沿自己的原ACL。公共宿主的详细安装/状态读取与维护HTTP保留在公共宿主，独立工单等宿主无需导入该私有实现。

06/02或业务拥有者使用 `readAuthorizedObjectDiagnostics(recorder, authority, limit)`。`authority.withAccess` 必须在原请求/对象读权威内运行，供给当前 ACL 允许的 `DiagnosticReference[]` 及 `revalidate()`；引用来自服务端已读对象。函数不接受客户端提供的脱敏 ID 作为权限，只投影这批原对象，返回前复权。父关联不在本次允许集合时隐藏；不会返回平台状态、全局丢弃数或其他租户信息。记录已删除、ACL被撤销或保留期届满时，原读取权威须拒绝/缺省，不以历史可见性继续授权。

```ts
const snapshot = await readAuthorizedObjectDiagnostics(recorder, {
  withAccess: read => originalObjectAuthority.withRead(async lease => read({
    references: [{ kind: "ai_task", tenantId: lease.tenantId, id: lease.originalTaskId }],
    revalidate: () => lease.revalidate()
  }))
});
```

这只是接点说明，`originalObjectAuthority` 必须是该消费者的实际权威。观察不启动任务，不重连外部 Provider，不形成第二套状态/用量/迁移账。`unknown` 仍查原操作/收据，不能自动换 ID 重发。

## 采样与生效

性能采样默认关闭。需要定位时由维护者显式设置 `PLATFORM_DIAGNOSTICS_ENABLED=true` 后重启，观察完成再关闭；原分层状态一直可用。关闭时原查询 middleware 在构造操作码、读取ALS和生成UUID之前直接调用原next；请求拦截器也直接放行，不创建采样上下文。关闭采样不关闭原日志/操作账或原权限检查。

公共维护读取的 `db.transaction.acquireAndBegin` 单独测量从原事务请求到原回调取得连接的耗时（包括池等待与 BEGIN）；`db.transaction` 测量同一次事务的完整耗时。它不是纯连接池等待计数。查询、事务及此获取阶段分别标 kind；没有接入的业务事务或独立池不会被补造为零耗时。

`PlatformDiagnosticRecorder` 由宿主静态创建一次，登记有限操作码。请求只保存政策操作码，不保留 URL 值、headers 或 body；查询仅由原调用包装给出 model/action 或静态查询名称，SQL与参数不进入采样。连接等待须由实际获取连接的原端口单独测量；查询总耗时包含等待，不能把它冒称纯 SQL 执行或反推连接等待。事务只包装同一次原事务，不增加重试。job/event/AI 状态由所属原台账只读投影，数量明确 exact/lower_bound/not_observed。

公共数据库使用 `measureQuery(operation, reference, execute)`：`reference()`只在慢查询、错误或随机入样时产生同租户关联引用，快速未入样查询不会提前生成UUID/HMAC。它是同一Recorder的查询叶观察，不为每条查询建立额外异步上下文；采样引用读取失败仍保留原返回值或原异常。其他对象的`measure`、`observe`与受权读取合同不变。

| 配置 | 默认 | 允许范围 |
| --- | --- | --- |
| enabled | false | true/false；false不采样，分层状态仍可读 |
| sampleRate | 0.1 | 0～1；慢请求/错误仍保留在容量内 |
| maxEntries | 1000 | 16～10000 |
| retentionMs | 900000 | 1000～86400000 |
| slowRequestMs / slowQueryMs / slowTransactionMs | 1000 / 200 / 1000 | 各1～60000 |
| queueLagMs | 60000 | 1～86400000 |

配置在宿主启动时校验并固定，修改须重启；响应列当前生效值。无独立采样后台线程、外部监控/上传或无限磁盘日志。环形缓冲满后覆盖最旧条目；读取清除过期条目，进程退出全部释放。`coverage` 是本进程有限样本，截断/丢弃明确显示，不代表全部请求或任务数量。

公共维护响应的可选`runtimeSettings`只含当前宿主启动时交给原Client的数值配置：`connection_limit`、`pool_timeout`、`connect_timeout`，没有连接身份或URL。缺显式值时返回null/`driver_default_not_observed`，不能猜测引擎按CPU设置的默认池大小；整个配置解析无可靠依据时为`unavailable`。该投影接受正整数连接数、非负整数秒（最多2147483647），不改变驱动原范围；超出投影范围不打印原值。超时0表示没有该超时限制，排错时不要用0或无限加时掩盖等待。

公共诊断读取复用原RepeatableRead事务，明确maxWait为2000ms、总timeout为45000ms；原独立安装观察仍30秒，不随诊断调整。原默认公共作业只有显式手动运行，单批最多10条逐个处理，无常驻worker；selected宿主的worker配置由其所有者另给证据，本响应保持未知。连接池/超时和采样配置都在启动时确定，修改后重启并复读本字段；旧宿主没有此字段时也保持未观察。独立宿主工厂不会替宿主读取环境或造此配置。

关联值为 `d1_` 加 HMAC-SHA256，绑定租户、类别和原 ID。宿主可注入独立保管的32字节随机关联密钥；不提供时使用仅本进程随机密钥，重启后不能与旧关联对上。密钥不随诊断导出，关联值不是 Token 或授权依据。公开合同拒绝多余字段、任意错误消息和原业务正文；仍须只从静态操作码与上述受控来源采集。

原操作的返回值与异常保持，采样保存失败不替换原结果。`durationMs` 是观察包装的实际总耗时，不能证明已提交、已回滚或安全重试。恢复与外部派发继续沿原所有者处理。
