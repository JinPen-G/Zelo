# 多式联运原文件参加者

本目录消费正式 `@rental-os/platform-server/files` 与 `@rental-os/platform-contracts/files`。原 FileAsset、上传会话、冻结摘要、下载审计和清理收据仍由公共文件应用保存；这里仅实现本 Core 的对象权限与原领域来源适配，没有文件表、上传器、存储 SDK、迁移或调度器。

入口 [index.ts](index.ts) → [装配工厂](participants.ts) → [公共场景权威](authority.ts)、[普通办理](application.ts) → [商户](merchant.ts)、[账票与结单](finance.ts)、[门户](portal.ts)。[合同](contracts.ts)、[原上下文端口](ports.ts)、[冻结读取](shared.ts)、[清理保留约束](cleanup.ts) 说明共同边界。

## 原来源与消费者

| 场景 | 原对象、授权与释放条件 | 原消费者 |
| --- | --- | --- |
| 商户证据 | 复用 [merchant-verification/files.ts](../integrations/merchant-verification/files.ts) 的企业成员/角色/场景权威；进一步核所选核验记录逐文件引用及已核冻结摘要/版本。未归入所选记录的文件只供原上传人办理。 | `MerchantVerificationService.files` 与 `downloads` |
| 票据 | 原 `InvoiceContextRunner.context/authorize` + 原业务读口；绑定已存在订单、开票申请或票据账。非上传人须存在该原票/原更正链中的准确文件名与摘要。 | `InvoiceSources.attachment` |
| 客户票据 | 真正 client、`invoices:self`、当前客户成员、已匹配销项票、每项原确认应收费用及 `customerBusiness`；只释放当前原票实际包含的文件。 | 原 `InvoiceCustomerService` / 普通下载 |
| 结单 | 原 `SettlementContextRunner.context/authorize` 与原订单/服务读权；非上传人须有同业务原结单逐文件引用。 | `SettlementSources.attachment` |
| 门户内容 | 上传和修订沿原 `PortalRuntime`，公开/本人读取沿 `PortalPublicService.currentIn` 的当前发布版本、分类、企业、有效期及受众。 | `PortalSources.files` |
| 合作材料 | 机会上传仅本人；既有申请按原申请人/办理权与逐材料引用释放，不因同一机会或同一企业扩大读取。补件保留原申请已引用的机会材料。 | 原合作申请、补件、协议与实施任务 |

企业是租户内原业务对象。所有来源使用原 Guard/ALS 的 principal/access/store/Native，不从 HTTP owner、metadata、URL 或模型字符串制造身份。政府及独立运营读权不授予经营文件写入权。账票业务读口应直接复用 [createMultimodalFinanceSources](../finance-sources.ts)，不要传恒真回调。客户路径逐费用复权，不把 operator 当作客户。

## 中心装配

`createMultimodalAttachmentParticipants<Native>({ contexts, files, finance, portal })` 返回：

- `authorities`：8 个固定场景，传给原 `FileStorageApplication`；不要同时重复登记旧裸商户权威。
- `ledgerAuthority`：接原 `FileLedgerApplication.filterReadable`，逐候选 ID 回读真实冻结文件并执行上述对象权威，仅返回当前可见 active 摘要，不返回原存储键/地址。其他 Core 场景由宿主原复合权威分发，不用本入口给全租户放行。
- `merchantFiles`：只有提供正式 `holdActiveFileVersionIn` 才构造；内部仍调用原 `createMerchantVerificationFiles`，不复制其冻结算法。
- `invoiceSources.attachment`、`settlementSources.attachment`、`portalFiles`：分别接原来源的同名窄口。
- `application(originalFileApplication)`：普通创建、原号读取、完成与私有下载入口。
- `merchantDownloads(originalFileApplication)`：接原 `MerchantVerificationService.downloads`；用原当前调用的 `selection.merchantRecordId` 逐件复权，再委托公共下载/审计。下载不把当前获权同事冒充上传人。
- `finance` / `portal`：暴露同源对象校验及 `currentMediaIn`，供宿主原入口复用。

准确依赖如下：

| 输入 | 来源与生命周期 |
| --- | --- |
| `contexts.authorityKey(tenantId)` | 原 Auth/ALS 的当前角色、workspace/location/dataScope/audience、会话与授权版本指纹；不能固定字符串。 |
| `contexts.withActor(native, write, work)` | `native` 有值时加入那个原 Native，不能另开事务；无值时由原宿主执行受控上下文解析。必须交付真实当前 principal/access 与同事务完整仓储，并在原提交边界复验。 |
| `files.transaction(native)` | 映射原 Native 的公共 `FileActivationTransaction.fileAsset` 读口；不从根 Prisma 或另一事务读取。 |
| `finance.invoices / settlements` | 原两个 ContextRunner 的 `context/authorize`，没有第二权限框架。 |
| `finance.business / customerBusiness` | 原财务生产者的真实对象读权；逐对象/费用复核。 |
| `finance.contextIn(store, access)` | 返回同一个 store/access 和其 Native。写入时 `context.use` 必须是本次绑定的准确原文件业务对象；不能只填企业 ID。 |
| `portal.contextIn(original)` | 原 PortalContext 的同一 store/access/principal/Native；`context.use` 由原已解析命令的 content/cooperation/opportunity 目标给出。原 `files.assertIn` 没有目标参数，缺这个闭包桥时明确拒绝。 |
| `portal.readContextIn(read)` | 返回原 CustomerWebsite/ClientSessionPort/ClientAccessPort 已建立的同一个 PortalReadContext 及 Native；公开访问没有伪造 operator。 |
| `context.selection` | 原资料选择器，仍回查原仓储。商户 `merchantRecordId`、可选票据 `invoiceBookId`、可选合作 `cooperationId`；这些字段本身不是权限。 |

原领域写入在保存引用前调用附件来源，原文件版本与业务原收据/审计一起受同一 Native 提交边界约束。文件上传生命周期继续使用公共应用已有短事务；普通包装入口不把对象存储等待包进另一个长业务事务。不得在 `withActor` 外保留 Native。`context.use` 定位文件的原绑定对象，不是另造的新票号；跨多个业务的文件宜先绑定已存在的原开票申请。

## 普通办理输入

[contracts.ts](contracts.ts) 导出严格输入 schema；宿主选择原路由/Guard，当前目录未注册根 HTTP、菜单或包资产。

| 方法 | 输入与结果 |
| --- | --- |
| `createUpload(input)` | `AttachmentUpload`：target、文件名、MIME、大小、原幂等键；返回公共原上传收据。对象必须已存在。 |
| `readUpload(input)` | `AttachmentOriginalUpload`：target、原 sessionId；保留原状态/有效期，freeze_pending 不补造 PUT、不换号重传。 |
| `completeUpload(input)` | `AttachmentCompletion`：上述字段和可选 SHA-256 断言；实际冻结由公共服务读取字节决定，返回 active 原文件 proof。 |
| `inspect(input)` | `AttachmentDownload` 同形输入；只返回当前获权准确 fileId/version/摘要/文件信息，供选择已有媒体和证据，不签发下载。 |
| `download(input)` | `AttachmentDownload`：target、fileId、可选原记录 selection；再次核权、冻结摘要、原绑定与签发后状态，只返回公共成功审计后的 HTTPS 引用。 |

`target` 是 `AttachmentTarget`：商户 `{scene:"merchant",id:enterpriseId}`；财务 `{scene:"invoice_business"|"invoice_request"|"invoice_book"|"closeout_business",enterpriseId,id}`；门户 `{scene:"portal_content"|"portal_cooperation"|"portal_application",id}`。财务场景的公共 businessId 为规范 `enterpriseId/id`，其余为原对象 ID；复合引用仍逐原对象核企业归属。商户原固定绑定不变。portal_application 的 id 是已发布机会，未有申请时仍必须匹配原上传人。

创建门户媒体时先保存空媒体原稿，取得真实 contentId，再调用公共上传并用完成回显的 fileId/version 修订草稿。上传不等于审核、发布或商户核验。公共原格式校验禁止 HTML/SVG/脚本，门户可呈现媒体进一步只接受 JPEG/PNG/GIF/WebP、MP4/WebM 或 PDF；不执行任意 URL。

## 公共接点与未接边界

**准确 active 版本原子持有仍缺正式出口。** 已核 [公共应用事务](../../../platform-server/src/modules/files/file-storage.application-store.ts)、[激活](../../../platform-server/src/modules/files/file-upload-activation.ts) 和 [清理事务](../../../platform-server/src/modules/files/file-cleanup-transactions.ts)。激活 CAS 只服务 pending→active；Session→File 的读写锁在原清理算法私有闭包内，不是可供业务引用调用的 active hold。不能借清理 phase、同值 UPDATE、重读比较或无操作函数冒充持有。

最小所需公共合同是 `holdActiveFileVersionIn(native, tenantId, expected: StoredFileAsset): Promise<void>`：按公共原锁序锁住该 active 文件的准确原会话/文件与完整冻结快照，核租户、场景、版本、状态、摘要/对象键，拒绝已删除/清理/换版，直至外层原 Native 提交。该实现及正式出口由公共拥有者供给。本目录的可选同名端口缺失时，商户 `merchantFiles` 为 undefined，财务/门户持久引用明确未接；普通公共上传、原号恢复和已有关联的只读校验可以继续。

**门户受保护字节传输尚未注册。** 公共 `FileStorageApplication.downloadUrl` 是五分钟 GET 签名；它不能保证已签地址在撤回后立即失效。[字节读取](../../../platform-server/src/modules/files/file-storage-primitives.ts) 为 protected 方法，公开 `s3ObjectReadRequest` 只构造签名，未提供完整当前 ACL/审计/受控传输入口。本模块不绕过这些限制、不发布存储地址。缺 `portal.delivery` 时 `files.readIn` 返回 unavailable。

最小宿主口 `PortalAttachmentDelivery.referenceIn(context, {contentId,contentRevision,media,proof}, authorize)` 只能由实际已注册的原文件传输实现：提供内部路径；**每次请求**重新从当前站点/客户会话建立上下文并在释放字节前调用同源 `currentMediaIn`/authorize，核完整原文件 proof，沿公共出站/配置/读取和原成功审计；响应 `private, no-store`，不能重定向到对象地址，也不能把旧回调的事务句柄保存到后续请求。缺真实传输不能仅登记路径返回 available。本 Core 公开内容的通用 `downloadUrl` 权威直接拒绝，旧内容版本和撤回后的媒体检查拒绝。

**票据实际下载完成收据仍未接。** [公共下载](../../../platform-server/src/modules/files/file-download.ts) 只产出 `file.download-url.issue` 审计，不证明完成字节交付。本工厂故意不填 `InvoiceSources.downloadReceipt`；原客户记录下载动作继续按真实未接报错。需公共实际交付完成生产者提供原 reference、tenant/enterprise/user/fileId、completedAt、status，不以签发、HTTP 客户端声称或 HEAD 代替。

**清理保留不是删除授权。** `assertAttachmentCleanupRetention(tenantId,boundary)` 接原 `FileCleanupTransactionParticipants.authorize` 的附加约束。已有业务文件的 pending_delete 新准入拒绝，因为现行原仓储没有覆盖全部历史引用的释放查询；已完成暂存清理允许继续原算法，过期上传仅允许原未冻结状态。observe/result 不被误判成新 DELETE。宿主仍须执行原 Core/主体/配置权威、原锁序和清理收据，不可只调用此函数授权删除；本目录没有新扫描器。

## 验证与固定范围

实现文件：`contracts.ts`、`ports.ts`、`shared.ts`、`merchant.ts`、`finance.ts`、`portal.ts`、`authority.ts`、`application.ts`、`ledger.ts`、`cleanup.ts`、`participants.ts`、`index.ts`，以及本 README。另按独占窄窗口修改商户核验的 `contracts.ts`、`service.ts`、`http.ts` 和 README：证据引用、下载输入、HTTP fileId 和下载输出统一消费正式公共文件字符串 ID，企业/记录 ID 仍是 UUID。

必要检查沿 `node scripts/check-selected-prisma-types.cjs --deps D:/工作文件/Zelo/node_modules --mode platform --config packages/multimodal-core/tsconfig.json packages/multimodal-core/src/attachments/index.ts packages/multimodal-core/src/integrations/merchant-verification/http.ts`；只在内存生成类型，0 磁盘输出。短 stdin 冒烟使用独立内存端口，覆盖真实 file_* ID 链、商户逐资料释放、缺 hold 拒绝、冻结摘要、原上传恢复、证据保留、门户未接/撤回、当前客户与原票文件释放、客户撤权、结单来源及同 Native 文件持有调用、跨对象写入与政府上传拒绝。没有新增测试脚本。

未验证真实文件存储/DB 并发/审计、正式宿主配置和路由、已派发字节时的撤权、下载完成收据或页面。以上是可供中心接线的源码参加者，不能当作完整业务验收。没有执行 SQL、启动服务、连接渠道或读环境；没有本任务临时目录、生成物、后台进程或重复副本；未暂存、提交、推送。

2026-12-05 收口：上述定向检查为 **2 入口、902 源文件、0 诊断、0 磁盘输出**。开发中两处将正式配置枚举与 `local_mock` 比较的类型错误已修复；资产模拟态拒绝和缺真实配置拒绝保留，最终同入口通过。3 段短 stdin 主线/受影响入口冒烟通过；新增公共台账筛选回核了候选摘要伪造不能覆盖原文件信息、无权候选不返回、结果无存储键/原地址，以及门户只返回 proof。两份 README 本地链接与本组尾部空白检查通过。借用的原内存类型检查进程均已退出；唯一已存在的 `output/.tmp/mm01-host-integration` 属于其他活动任务，未改动；本任务没有需删除或集中待清理的产物。

本组 17 个交付文件（附件 12 个实现 + README；商户窄修 3 个实现 + README）保持冻结供中心集成。附件 12 实现文件的集合 SHA-256：`22018953dbbffc2ef34fd6f6ce7657d5d36a8558e10e43122046fdb39561e909`。商户窄修 `contracts.ts/service.ts/http.ts` 的集合 SHA-256：`bd8c6e9d409e51d39c38870772861ed3a5db8d30cf6fb8fcae693b5d3e7bbbf8`。算法为按仓库相对路径排序，拼接 `path + NUL + sha256(bytes) + LF` 后再取 SHA-256，排除 README。共享分支 `codex/multimodal-core` 此时观察到 HEAD `19f84277d7f3d3114e22db5af5b5cfc5963353ba`，仅现场定位，不是本组提交或重置目标。
