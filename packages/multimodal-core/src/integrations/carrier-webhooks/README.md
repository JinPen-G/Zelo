# 承运商标准 Webhook

本目录在平台唯一业务账本下提供原 `commission.issued/v1` 的服务身份读取参加者和出站专用静态连接器。原委托、合同、计划与源操作收据仍由所属领域保存；公共 Webhook 负责签名、目标版本、持久投递、原回执及配额。此目录不执行委托、建立队列、启动 worker 或发送网络请求。

[createCarrierWebhooks](index.ts) → [真实主体与原源字段](source.ts) → [公共静态连接器](connector.ts)。输入的 [CarrierWebhookOptions](ports.ts) 只接原公共当前账号读取和宿主同 Native `joinIn`。返回 connector 与 composeAuthority；根将 composeAuthority(parent) 的结果作为唯一 multimodal 服务权威登记，并把 connector 交同一公共 createPlatformWebhooks 实例。按事件名和版本分流，父权威其他操作、同名其他版本及原方法保留；同名版本、重复操作或超出公共上限拒绝，不注册第二份 Core authority。

## 原授权与事件

服务范围沿原 CoreServiceOperationScope：coreId 为 multimodal，operation 为 commission.issued，version 为 1，objects 必须 selected，ids 为已存在的原合同 ID，字段来自 [原通信声明](../../communications/events.ts)。orderId 是必选的合同授权定位，其余字段可以在原有限集合中选择。公共信封的 object 仍是原委托 ID／修订；合同范围不改写事件对象或源号。

grant 只在真实平台管理者和原企业成员的当前权限下授权。负责人必须具有原 carrier-integrations:read、plans:read、messages:read 及对应数据范围；管理者在同一真实销售／受托企业须具有原 carrier-integrations:manage 和管理岗位。销售方沿本方原合同；受托方只沿该合同真实已签发委托、实际供应商企业和原计划／段，不借销售方权限。服务主体全程保持 ServicePrincipal，ownerUserId 只用于原委托资格复核，不转换为 CorePrincipal 或 AutomationActor。

每次调用核原 ServiceIdentity 行、期限、修订和已保存的合同／字段范围。公共 withConnection／withCredential 仍负责真实认证、当前 connection、owner、entitlement 和租约；本目录在敏感投影前后复权并检查固定调用／同 Native。原企业停用阻止新业务投递；原结果读取仍须当前身份及读权，不能以旧租约或历史来源自授权。

project 从同 Native 的 automation_events 回读完整原事件，核 fingerprint、recorded 和 receiptReference，再读原 plans operation、统一索引及委托准确版本；复用 [createPlanEventSource](../../plan-communications.ts) 重建原信封。当前委托的销售／供应商、合同、计划／段及原业务版本须相符，缺证据拒绝。只投影已选择且获权的原标量字段，不带金额、客户目录、文件 URL 或凭据；原 pending 状态不会被技术 ACK 改成业务接受。

当前静态目录只包含 commission.issued，其他事件、GPS 逐点广播、外部主办调令及入站 Webhook 业务执行都不登记。入站 Core API 继续沿原领域服务和 ServiceHttpOperation。outbound-only 的 accept／readOriginalResult 拒绝调用；真实接收回执沿公共 Webhook 与接收方读取。

## 根接点与验证边界

根需把组合后的权威接原 ServiceIdentitiesApplication、connector 接公共 createPlatformWebhooks，并将公共 application.outbound／retention 接原事件同事务交接和保留；同一个 database／Auth／ServiceIdentities／SecretBox 实例及原推进入口保持。公共 100 连接／2000 积压、90 天服务凭据及授权变更即时撤销仍由原公共模块治理。本目录不修改根装配、HTTP、OpenAPI、包清单或正式迁移。

必要自检沿本 Core tsconfig 和原内存 Prisma 声明入口；短 stdin 核实际原身份／委托来源、有限投影、父权威组合、源收据和撤权。类型及内存行为不证明真实身份认证、SQL／回滚、Webhook 投递或渠道接通。原字段源、错误和未验边界由原记录固定，真实装配仍由中心核收。
