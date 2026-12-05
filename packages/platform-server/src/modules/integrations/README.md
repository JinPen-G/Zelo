# 公共第三方服务接入

本模块维护租户共享的第三方配置、服务端凭据、配置修订和连接测试，并提供原短信发送／回执、对象存储签名／HTTP及SMTP/IMAP运输。业务结算、支付执行、通知 outbox、文件 ACL 和原业务事实由实际宿主供给。

## 可选连接器与 Webhook

`@rental-os/core-contracts/connectors` 的 `ConnectorDeclarationSchema` 固定适配身份、版本、原配置权威、协议、操作、结果和 unknown 政策。`@rental-os/platform-server/connectors` 的 `createPlatformConnectors` 只接宿主静态声明；通过 `PlatformConnectorsModule` 暴露 `/api/platform/connectors`，由原当前管理会话两次复权。它复用原第三方目录的字段、配置修订和脱敏摘要，不另存凭据。`last_check_passed` 仅表示该配置上次真实检查成功。

首例 `SMTP_CONNECTOR` 复用 `TenantEmailRuntimeService`、原邀请/通知台账与 `/api/platform/dispatch`；保存和连接检查仍使用上文 `/platform/integrations/email/smtp`。新适配须先在原提供方合同登记字段、在受信宿主装配真实运输及原结果参加者，再给出静态声明。发现不提供任意 send/SQL/HTTP 执行器。文件调用继续原文件 ACL、冻结字节及上传结果；支付继续 `PaymentProviderTransport` 和固定商业/所属 Core 的原金额、幂等及回调账，不能从通用连接器重算或另记资金。

连接错误分为 `configuration_missing`、`runtime_unavailable`、`access_denied`、`rate_limited`、`connection_failed` 和 `result_unknown`。原连接测试保留30秒 CAS 占用；Webhook 接收另用原持久 IP 桶，每分钟120次。运输失败不回显凭据或供应商正文；SMTP DATA 提交后失应答保持 `delivery_uncertain`，Webhook 提交后未知保持 `unknown`，都只核原结果。

公共 selected 宿主明确设置 `connectors` 才挂载目录，并给原唯一邮箱实例注入默认严格的静态网络政策。独占验收或明确的内网部署可通过 `createSmtpNetworkPolicyModule({isolatedEndpoints:[{host,port,addresses,certificateAuthority}]})` 提供最多8个精确端点。连接只用本次核定 IP，证书必须匹配原 Host，STARTTLS/TLS 始终验证；租户输入、CA 文件路径或环境变量不能扩大该政策。普通旧装配不改变原行为。SMTP 标准宿主验证须使用任务独占账号，不能启用转发到真实邮箱。

`@rental-os/platform-server/external-webhooks` 暴露 `createPlatformWebhooks`、`PlatformWebhooksModule`、`withWebhookGuard`/`withWebhookHttpAccess` 和同源 OpenAPI。公共 selected 装配的 `webhooks` 依赖同一个 `serviceIdentities`；默认不启外发 worker。`WebhookConnector` 的 `project`、`accept`、`readOriginalResult` 只消费原事务、当前服务租约和原动作键。连接器 ID/版本及方向由宿主静态登记，HTTP 不能加载代码。

管理入口 `/api/platform/webhooks` 使用原租户 `system:integration:manage`。创建保存明确服务范围、订阅版本和目标；每次配置发布生成新不可变目标版并关闭，须显式启用。出站只冻结原事件引用；租户锁、原事件事实确认、同键去重、规则实例及 Webhook 交接同一事务，失败整体回滚。迟到/断序/不支持版本留 `manual`，不按正常事件派发。旧积压不得投向新地址。

管理读取`GET /api/platform/webhooks/deliveries/:id`与`/receipts/:id`按原UUID直接定位，沿列表相同的当前完整集成管理权、事务及tenant条件；不存在或其他租户记录统一404，撤权继续拒绝。详情和列表共用正式摘要投影，不返回加密报文、密钥、业务结果引用或当前连接的替代版本，也不调用网络／推进业务。相关列表和详情响应schema沿`@rental-os/platform-contracts/external-webhooks`的管理合同生成；业务原结果仍只由原reconcile／process入口和服务对象权威核定。

原平台权威确认的经营事实可在租户冻结后交接：Webhook仍在同一原事务保存当时已启用订阅、事件和不可变目标版引用，没有订阅则不创建投递；不因此回滚已确认事实，也不读业务字段或发送网络。重复事件沿原handoff判重，不补投新订阅，任一交接错误仍使原事务整体回滚。Core事件继续要求active。实际推进/派发、接收、服务身份、对象字段、权益和目标版均保留当前授权；恢复租户后也不能把旧积压投向新版本或重派unknown。

`outbound.append` 接收正式 `AutomationEventEnvelope` 联合：原Core wire不变，平台事件按 `format:"zelo-platform-event-1"` / `source` 分支，不把平台内部索引当Core。`project` 必须调用该来源的当前字段权威；只选中字段进入原字节签名。经营事件的显式只读出站适配是 `createCommerceEventWebhookConnector(commerce.events)`，与同一个 `commerce.events.serviceIdentityAuthority()` 配对，原7种事件和4字段来自经营正式登记。它不接收入站付款或订阅写入。公共 selected 宿主可静态选择：

```ts
serviceIdentities: {
  inject: [PLATFORM_COMMERCE],
  useFactory: (commerce) => ({ cores: [], operations: [], platform: [commerce.events.serviceIdentityAuthority()] })
},
webhooks: {
  inject: [PLATFORM_COMMERCE],
  useFactory: (commerce) => [createCommerceEventWebhookConnector(commerce.events)]
}
```

`PLATFORM_COMMERCE` 来自 `@rental-os/platform-server/commerce`，适配工厂来自 `@rental-os/platform-server/external-webhooks`。静态选择不等于已有服务配额、负责人读权或连接许可；管理者仍须创建明确服务范围、保存目标并启用。Core连接器沿原 `eventTarget/project` 读取其自身权威，不能借平台来源取得Core动作权。

### 从正式业务事件启用出站

先核宿主的固定源码、完整标准包及部署锁，再从 `GET /api/platform/service-identities/catalog` 和 `GET /api/platform/webhooks` 取得本次实际目录。普通双Core协作入口只提供参加者，并不自动挂服务路由或开启外发；宿主还须显式装配本节的同一运行器、Guard、经营占用和诊断接点。接手时保留三仓完整提交、标准包摘要、公共及各Core迁移账，不能以准备器的 `prepared:true` 作为安装完成依据。

已登记的 Rental/CRM 只读出站按以下对象选择范围；不把事件正文中的引用当作服务对象编号：

| 连接器 / 事件 | 服务范围 `objects.ids` | 可选字段 |
| --- | --- | --- |
| `rental.completion@1` / `rental:order.settled v1` | 当前获权的 Rental 订单编号 | `orderId`、`completedAt` |
| `crm.service-recorded@1` / `crm:service.recorded v1` | 当前获权的已有 CRM Customer 编号 | `collaborationId`、`activityId`、`customerRevision` |

两Core的参加者由独立源码提供，当前目录未出现对应条目时不能靠手填名称启用。CRM 的 `activityId` 是本次服务记录引用，范围仍绑定客户；双方当前成员、原订单和客户读权由原参加者核验。连接应在业务提交前保存并启用；后建订阅不会补投已交接事件，重放原业务成功收据也不会补建投递。

1. 当前租户集成管理者沿原服务身份入口创建有限期限、明确负责人和字段/对象范围的身份。保存失败先核原结果；身份更新/轮换仍用当前 `revision`。Webhook连接直接复用该身份，不把一次性服务token写进目标URL或Webhook配置。
2. 按 [同源请求合同](../../../../core-contracts/src/external-webhooks.ts)保存连接。下面的 `serviceId` 来自实际身份结果，`receiverUrl` 是已核定接收方的完整HTTPS地址；正文不含密钥。创建返回的一次性签名密钥通过接收方的受控秘密入口交付。

   ```ts
   import { WebhookConnectionDefinitionSchema } from "@rental-os/core-contracts/external-webhooks";

   const definition = WebhookConnectionDefinitionSchema.parse({
     name: "CRM服务记录通知", serviceId, connectorId: "crm.service-recorded", connectorVersion: 1,
     direction: "outbound", target: receiverUrl, sourceConnectionId: null, sourceVersion: null,
     subscriptions: [{ coreId: "crm", type: "service.recorded", version: 1,
       fields: ["collaborationId", "activityId", "customerRevision"] }],
     maxAttempts: 3, backoffSeconds: 30, lifetimeSeconds: 86400
   }); // 原管理客户端 POST /api/platform/webhooks；不在启动时自动提交。
   ```

3. 接收方保存签名配置并具备持久去重/原结果查询后，沿 `POST /api/platform/webhooks/:id/enabled` 提交最新 `{revision, enabled:true}`。修改目标或字段会产生新版本并关闭连接，旧积压不会采用新地址。签名密钥轮换沿 `/rotate`；最多一把旧钥、过渡不超过600秒。
4. 正常执行原业务和协作。Rental完成事件触发CRM原服务记录与跟进，CRM的 `service.recorded` 表示服务记录已经提交，**不表示后续Task已成功**；Task状态仍读原协作步骤。由原受权入口 `POST /api/platform/webhooks/advance` 传 `{limit:1}` 有界推进，运输等待不在原业务事务中。
5. 从 `/deliveries` 同时观察 `state` 与 `business`：`accepted/pending` 只证明接收方已持久接收。失应答或业务待核时调用 `/deliveries/:id/reconcile`，正文为 `{}`，只向原目标GET原身份；未查到保持unknown，不能换键再发。先前成功步骤及原动作键继续保留。

接收方实现应直接复用下节原字节签名与 [WebhookReceiptSchema](../../../../core-contracts/src/external-webhooks.ts)，POST回执与GET核对返回同一个 `receiptId/originalKey`，原 `deliveryId/eventId` 不变；业务完成及 `resultReference` 只来自自身原收据。外部接收成功不会更改CRM跟进结果。诊断用同根Recorder关联这次原事件；跨Rental与CRM的因果关系沿原事件/协作引用读取，不强造一个相同事件ID。

接收入口 `/api/integrations/webhooks/:id` 要求宿主 `rawBody:true`；POST 签名覆盖原始字节，GET 使用相同原身份签名空正文，只查原回执。头字段为 `x-zelo-key-id/timestamp/delivery-id/event-id/connection-id/target-version/signature`，算法见 [同源签名](webhook-signature.ts)：HMAC-SHA256 覆盖格式、上述身份和原文，允许时差300秒，重复/多值或格式不符拒绝。密钥只创建/轮换时展示一次；接收方用 `:id/import-key` 保存发送方一次性密钥，最多保留一把旧钥、过渡不超过600秒。不要把密钥放 URL、配置摘要、日志或归档。

`receive` 只持久化加密报文和稳定动作键，返回 `acceptance:accepted, business:pending`。显式 `receipts/:id/process` 才调用原动作；派发标记先持久提交，再进入原动作事务，失应答后只执行 `readOriginalResult`。`deliveries/:id/reconcile` 只向原目标查询，不重投。2xx 本身不能证明业务成功；只有匹配原投递、事件、回执和动作键的正式结果可改变业务投影。真正撤销服务/对象/结果读权仍拒绝恢复读取。

并发核对以持锁后已保存的原结果为准；迟到的 pending/unknown 不覆盖已知终态或清空结束时间，返回值也沿用已保存结果。同一原回执出现矛盾终态、接收结论或结果引用变化时保持原事实并返回冲突，须人工核对，不能按响应时间选一个结果或重新派发。

出站默认仅公开 HTTPS443，每次 DNS 全量校验、连接固定核定 IP、禁止重定向和跨源凭据。受控 HTTP 例外仅通过宿主静态 `isolatedEndpoints` 指定最多8个精确 origin/IP。每轮最多20条、每租户至多100连接/2000未完成投递；只有明确未提交的运输失败可按原键有限指数退避，最多5次。领取过期只是结果未知，不是可重试证据。

恢复备份须含服务身份/凭据、连接/不可变版本、投递/接收账、原事件与业务收据及 SecretBox 密钥版本。入站报文加密保存；列表不返回正文或业务结果字段。未完成、unknown、manual 和尚需读结果的 accepted 不按 TTL 删除；原事件通过同事务保留接点保留。明确终态保存90天后有界清理，释放后原事件才可按自身规则清理。恢复时关闭 worker/外发，先核原结果；不能只恢复投递表后补发或更换原动作键。

公共数据 `0.1.14` 第19迁移提供 `webhook_connections/connection_versions/deliveries/receipts`；同租户连接/版本/事件投递唯一，入站事件与投递ID分别唯一，动作原键唯一。出站外键指向原 `automation_events`，并通过 `eventRetention` 在原删除批次前主动保留，未完成结果不靠FK报错保护。入站外部事件不伪装成本地已提交事件。恢复空目标先停外发和处理，保留 `sending/unknown`、原目标版、摘要、派发时间与动作键；重启不会把它们变回queued。

选择Webhook的公共宿主将 `WEBHOOK_DIAGNOSTIC_OPERATIONS` 加入原05 Recorder并注入同一实例。`external.webhook.delivery/receipt` 只在原结果落账后观察固定状态和耗时，通过同租户原事件ID的HMAC与 `automation.event.handoff` 关联；不记录URL、正文、密钥或原业务标识。`delivery:succeeded` 仅表示传输取得持久接收回执，业务状态仍读原回执，accepted/pending不会被诊断改成业务完成。独立宿主须把原 `PlatformHostDiagnostics.runtime/recorderToken` 注入 `createPlatformWebhooks({diagnostics})`，不得另建Recorder；采样默认关闭，读取沿原维护/对象授权。

| 阅读入口 | 职责 |
| --- | --- |
| [租户 HTTP](tenant-integration.controller.ts)、[政策](integration-http-policy.ts)、[OpenAPI](integration-openapi.ts) | 原目录、保存和测试路径，共用当前租户的 `system:integration:manage` |
| [配置服务](tenant-integration.service.ts)、[窄存储](integration-store.ts) | 原配置行锁、同毫秒修订防重、默认平台切换、测试 CAS 与字段存在性观察 |
| [凭据保管](../../common/secret-box.ts)、[出站校验](../../common/outbound-url.ts) | 原 AES-GCM v1/v2 信封、历史密钥与稳定指纹，原 HTTPS／DNS／重定向限制 |
| [提供方运输](../../common/provider-http.ts)、[固定连接](../../common/pinned-http.ts) | DNS只解析一次，连接固定核定IP并验证原Host/TLS；截止时间覆盖完整响应，拒绝重定向和超限正文 |
| [连接测试](tenant-integration.connectivity.service.ts)、[支付探针](integration-probe.ts) | 先核配置与修订，再原子占用 30 秒窗口，供应商错误按原安全投影返回 |
| [短信运行](tenant-integration.runtime.service.ts)、[投递结果](../../common/notification-delivery.ts) | 阿里云／腾讯云的原发送、确定性 nonce 与原回执查询，unknown 保留原操作 |
| [邮箱运行](tenant-email.runtime.service.ts)、[SMTP](smtp-transport.ts)、[IMAP](imap-reader.ts)、[安全邮件解析](inbound-mail-codec.ts) | `/integration-email`、`/integration-smtp`、`/integration-imap`、`/integration-inbound-mail`共用原加密连接、投递结果、只读收信和文本投影 |
| [对象存储](object-storage.provider.service.ts)、[OSS V4](aliyun-oss-v4.ts) | 原 OSS／COS／S3 签名与受控 HTTP，连接测试使用随机对象 HEAD |
| [支付运输](payment-provider-transport.ts)、[Stripe验签](stripe-signature.ts)、[回调限流](payment-webhook-rate-limit.ts) | 原RSA/HMAC签名、精确微信验签材料、受控请求、供应商错误分类和只读连接探针，业务资金及回调归属由实际Core裁定 |
| [微信运输](wechat-mini-program.adapter.ts) | `/integration-wechat` 共用原 code/session、手机号一次性凭证、AppID token 缓存与错误类；不保存客户身份，业务调用者核渠道与水印 |
| [公共后台](../../../../platform-admin/src/features/integrations/README.md)、[请求工厂](../../../../platform-admin/src/features/integrations/client.ts) | 默认 Web 登记目录、保存与连接测试，原页面转接同一组件，请求使用宿主唯一认证客户端 |
| [Rental 参加者](https://github.com/JinPen-G/Zelo/blob/46db0945dee92ac916f7265e95948943fc8b641d/apps/api/src/modules/integrations/rental-integration-business.participant.ts) | 在原配置事务核租赁结算、支付／退款、短信队列及文件／上传依赖 |
| [公共 schema](../../../../../apps/platform-api/prisma/schema.prisma)、[数据计划](../../../../../apps/platform-api/src/platform-data.ts) | 独立公共链的配置和适配日志表，迁移摘要与实际应用账分别核验 |

## 装配与生命周期

`PlatformServerModule.register` 从同一个数据库提供认证、管理、订阅、配置和日志。`TENANT_INTEGRATION_APPLICATION` 与 `TENANT_INTEGRATION_CONNECTIVITY` 指向原应用服务的同一实例，原 Rental Controller 也消费这两个接点。

宿主通过 `integrationBusiness` 或 `integrationBusinessProvider` 提供结算与依赖核验。停用及更换商户／存储位置均在原配置行锁内读取未完成与历史事实。参加者收到该宿主同一事务，读取范围由所属业务维护。缺参加者的停用或身份更换返回 503。

默认无 Core 宿主从与主装配相同的受控空目录核验业务依赖，并读取公共文件及通知台账，再裁定配置停用。支付启用需要实际结算币种依据。已有支付配置仍留在目录供核对，支付测试需要宿主的 `integrationPaymentProbe`。运行观察的 `integrationRuntimeProviders` 由受控装配声明实际适配，公共默认包含短信、文件和SMTP邮箱。

公共邮箱运行时与连接探针共用一个实例。测试只验证SMTP加密连接和登录，启用收信时再验证IMAP只读连接，不投递或修改邮件。`receiveEnabled`开启后必须提供完整IMAP配置，已存凭据在保存时沿原合并规则保留。通知发送方继续负责当前授权、原消息和投递台账；提交后结果不明保留原操作，不换键重发。

停用邮箱或改变服务器/发件身份时，在原配置事务内核同租户、同提供方的`NotificationSendLog`；`queued`和`delivery_uncertain`拒绝该变更。密码轮换保持原身份规则。查询失败向上返回，空Core目录不能证明没有待核邮件。原邀请、寄件中心和客服同步仍由各自应用服务裁定。

IMAP 使用 `EXAMINE` 和 `BODY.PEEK`。超过 1 MB 的邮件只读取最多 64 KiB 的指定信封头，MIME 解析异常沿同一安全信封解析保留提示。结果携带原 UID、UIDVALIDITY、异常原因和源大小，结果文本为原邮箱处理提示，附件元数据为空，后续邮件继续读取。验证码短信异常将结构化 `deliveryStatus` 保存到原适配日志，结果未知保留 `delivery_uncertain` 和原请求键。

原 Rental 兼容服务保留业务币种的历史回退、进行中支付／退款、待投递／unknown 通知及文件／上传保护。原文件运行服务继承公共存储接点，继续持有业务归属、ACL、字节冻结、上传完成和删除恢复。原支付运行服务提供自己的连接探针及原资金执行者。

目录位于 `GET /api/platform/integrations`，保存位于 `PUT /api/platform/integrations/:capability/:provider`，测试位于同一路径的 `/test` POST。当前租户来自 Guard 与 ALS。公开响应只包含非秘密设置、秘密字段配置标记和原测试结果。

目录查询只读取 `TENANT_INTEGRATION_PROVIDERS` 正式登记的能力／提供方组合，再沿原币种与历史配置规则投影。共表保存的 SaaS 私有包来源 `core-package/github` 不属于租户集成目录，须经独立的当前 SaaS 包管理入口读取脱敏状态。

保存先校验目录字段、原凭据及供应商地址，在原事务锁配置、核修订和依赖，然后更新唯一配置与默认选择。空白凭据的保留由原客户端转换与服务端合并共同完成。保存会清除原测试结果。

测试区分 `configuration` 和 `live`。占用、探针和结果均关联原配置内容与修订，迟到结果继续拒绝。短信探针查询模板，存储探针 HEAD 随机对象，支付探针由原宿主读取供应商接口。新业务默认要求当前配置通过 live 测试，原事实恢复可沿原调用使用 `requireLiveTest: false`，并保留业务权限和配置关联。

配置缺项、配置校验失败及探针成功／失败都须通过同一原结果CAS后才能返回相应结论。CAS不匹配返回`ok:false`和“未采用旧测试结果”，不把旧缺项或供应商错误当成当前配置故障。探针结果只记录一次；落账异常返回503“无法确认连接检查结果”，保留原检查占用，不再次写入失败结论或重跑探针。调用方沿原目录读取`lastTestStatus/lastTestMode/lastTestAt/lastTestError`核对；`not_tested/live`只表示尚无已确认结果，不证明探针失败或尚未执行。此修复沿原响应字段、30秒占用及配置修订，不新增测试账。

测试账通过窄存储的 `updateTestConfiguration` 核对租户、配置 ID、修订时间、启用与默认标志、设置、凭据密文和秘密字段。`integrationTestWhere` 将 JSON `null` 映射为当前宿主生成客户端的 `Prisma.JsonNull`，其余条件按原值传递。[公共数据库](../../../../../apps/platform-api/src/database.ts)与[Rental 兼容入口](https://github.com/JinPen-G/Zelo/blob/46db0945dee92ac916f7265e95948943fc8b641d/apps/api/src/modules/integrations/tenant-integration.service.ts)分别使用自身客户端，空对象与空数组仍按原值比较。

凭据使用原 `INTEGRATION_ENCRYPTION_KEY`、密钥 ID／历史环及稳定指纹设置。公共宿主只消费进程配置，密钥由部署人员维护。历史信封、存储前缀和 nonce 前缀沿原格式。

## 支付运输

`PaymentProviderTransport`提供原支付宝查询/关闭、微信签名请求与响应验证、Stripe live REST请求和连接探针。它的实例由所选宿主或业务应用持有，配置来自同一公共集成服务。业务创建请求携带所属Core已经裁定的金额、币种和原操作编号。

微信按精确的证书序列号或公钥ID选择材料，校验原始请求/响应和时间戳。Stripe回调复用原HMAC、v1签名及时间容差。请求保留HTTPS/出站地址校验、重定向限制、超时和响应读取清理。

支付宝创建、查询、关闭及两种退款操作统一经过 `alipayRequest`，对同步响应的原始JSON节点验RSA2签名，拒绝重复顶层字段、错误节点及原交易/退款号不匹配。请求时间显式使用北京时间。微信查单核原商户、应用、订单、币种和金额；只有可信的订单不存在代码才能返回未支付，普通404、无效正文和验签失败保持unknown。Stripe拒绝重复时间戳、畸形签名和无效时间容差，HMAC覆盖原始字节。

退款直接消费者继续持有原额度和资金账。[Rental适配](../../../../rental-core/src/mysql-payment-runtime.ts)按支付宝查询的单笔 `refund_amount` 核本次退款，不能与申请响应的累计 `refund_fee` 混用；微信退款核原交易、退款号、精确金额和币种后才接收状态。查询失败不释放原退款占用。协议依据：[支付宝退款查询](https://opendocs.alipay.com/open/02ekft.md)、[退款流程](https://opendocs.alipay.com/open/01dcc0.md)、[微信单笔退款查询](https://pay.weixin.qq.com/doc/v3/merchant/4012810601)。

微信 V3 通知的 `resource.ciphertext` 是密文与末尾16字节 GCM 标签一起 Base64 编码；解包沿这个原格式，AAD可缺省或为空。付款和退款仍先对原始报文验签，再由业务 Core 核金额、原操作和当前事实。[微信官方解密说明](https://pay.wechatpay.cn/doc/v3/merchant/4012071382)

`PaymentProviderUnknownError`、`PaymentProviderDefinitiveError`和HTTP错误保持原类别，由业务应用保存原结果和占用。Rental支付运行与对账文件应用维护原订单金额、退款额度、当前权限、配置锁、资金事务及回调台账。原回调候选缓存由Rental运行实例持有。

## 短信结果与运输边界

短信一次只接受一个号码。腾讯云发送、模板探针和回执查询均使用2021-01-11接口，TC3日期保留UTC的`yyyy-MM-dd`；回执查询使用`BeginTime/EndTime/SmsSdkAppId`，按原号码与流水号核对。发送必须取得明确成功代码与原回执，缺字段、矛盾或未知错误保持 `delivery_uncertain`；日志不保存模板变量值或供应商原始错误正文。依据：[签名](https://cloud.tencent.com/document/api/382/52072)、[模板探针](https://cloud.tencent.com/document/api/382/52067)、[回执查询](https://cloud.tencent.com/document/api/382/55976)。

阿里云 `SignatureNonce` 是防重放字段，不是短信业务幂等保障；腾讯云自定义关联头也不提供去重。业务必须保留原outbox和派发占用，失应答后只核原回执，不能换键或切换提供方自动重发。[阿里云SendSms约束](https://help.aliyun.com/zh/sms/developer-reference/api-dysmsapi-2017-05-25-sendsms)

支付和短信响应最多256KiB，文件对象响应最多20MiB；超时覆盖DNS到正文结束，默认沿原部署的HTTPS和公网政策，私有对象存储例外只能由部署配置提供。共享的Webhook运输继续保留原静态origin/IP例外和1MiB上限，不受该环境开关放宽。

## 验证入口

复用原 [安全检查](../../../../../tests/integrations-security.test.cjs)、[内存租户隔离](https://github.com/JinPen-G/Zelo-rental-core/blob/f4d27fce7d53fa21b1d3fc94ade7d5eab44f1445/workspace/tests/integrations-memory-scope.test.cjs)、[连接与修订](../../../../../tests/tenant-integration-connectivity.test.cjs) 和 [默认选择／历史依赖](../../../../../tests/tenant-integration-default.test.cjs)。公共短信与 OSS 使用 `npm run test:sms-notification` 和 `npm run test:oss-v4`；混合历史命令给出固定历史检出提示，Rental 用例从独立组合执行。执行前沿 [项目验证规则](../../../../../AGENTS.md#修改验证与交付) 核环境与写入范围。

支付复用原[unknown](https://github.com/JinPen-G/Zelo-rental-core/blob/f4d27fce7d53fa21b1d3fc94ade7d5eab44f1445/workspace/tests/payment-provider-unknown.test.cjs)、[付款回调](https://github.com/JinPen-G/Zelo-rental-core/blob/f4d27fce7d53fa21b1d3fc94ade7d5eab44f1445/workspace/tests/payment-callback-integrity.test.cjs)、[退款回调](https://github.com/JinPen-G/Zelo-rental-core/blob/f4d27fce7d53fa21b1d3fc94ade7d5eab44f1445/workspace/tests/payment-refund-webhook.test.cjs)、[退款终态与过期](https://github.com/JinPen-G/Zelo-rental-core/blob/f4d27fce7d53fa21b1d3fc94ade7d5eab44f1445/workspace/tests/payment-refund-terminal.test.cjs)、[恢复](https://github.com/JinPen-G/Zelo-rental-core/blob/f4d27fce7d53fa21b1d3fc94ade7d5eab44f1445/workspace/tests/payment-recovery-review.test.cjs)、[主动对账](https://github.com/JinPen-G/Zelo-rental-core/blob/f4d27fce7d53fa21b1d3fc94ade7d5eab44f1445/workspace/tests/payment-reconciliation.test.cjs)、[文件对账](https://github.com/JinPen-G/Zelo-rental-core/blob/f4d27fce7d53fa21b1d3fc94ade7d5eab44f1445/workspace/tests/payment-reconciliation-file.test.cjs)、[Stripe工具](../../../../../tests/stripe-payment.test.cjs)和[匿名回调权限](https://github.com/JinPen-G/Zelo-rental-core/blob/f4d27fce7d53fa21b1d3fc94ade7d5eab44f1445/workspace/tests/payment-webhook-guard.test.cjs)。

离线 fixture 验证配置、授权、探针请求和恢复边界。真实 HTTP、供应商、数据库并发、迁移与浏览器证据按各宿主实际环境核验。
