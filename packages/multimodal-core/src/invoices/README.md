# 票据接点

从隔离销项蓝票详情的[原票纠错入口](../../admin/invoices/correction-request-source.ts)直接带入该账簿；[纠错行选择](../../admin/invoices/correction-request-line.tsx)只列真实票面行和本票原登记费用。原行价税供核对，本次红冲金额由财务填写，原纠错申请服务继续核实际销售方、原费用、已红冲及在途余额。来源变化保留输入并阻止按旧版本办理；供应商来票只登记其实际销售方的真实更正结果，不在采购方准备红冲申请。

隔离蓝票与已确认红票的[整体配对表单](../../admin/invoices/form.tsx)使用[真实票面行选择](../../admin/invoices/corrected-match-line.tsx)。蓝票选择同一往来方的已确认费用；红票只选择本次蓝票同一原行已选费用，不借旧匹配编号或手填其他费用。采用原行完整价税是显式操作，拆分金额仍由财务填写。原服务在同一事务生成蓝红分配、核完整票面守恒及剩余额度，不在页面计算净额或生成原蓝票分配号。

[客户原票详情](customer.ts)沿红票原行和原分配号回查蓝票的持久匹配前驱链，并分别核对历史费用与原蓝票当前账簿的本人权限。详情投影提供历史匹配版本，官网可打开当前可读的原蓝票；缺链或无权时省略该关系。列表仍投影当前活动匹配，原额度查询和匹配写入沿既有业务服务。

普通[申请表单](../../admin/invoices/form.tsx)在每条原费用旁嵌入[本行额度核对](../../admin/invoices/request-line-quota.tsx)，沿已登记蓝票／红冲GET显示原净税价、在途占用及蓝票争议含税上限。完整非负余额且蓝票无冻结、争议来源已核明并与原含税余额一致时，财务可明确采用服务端原三项余额；有争议部分额度不反推税额、不按比例填值，负额保留。本行刷新、读取失败或暂停时不提供旧余额采用；选入仅标脏原表单，保存、审核占用及外部开具仍分开走原服务。

普通[红票匹配](../../admin/invoices/match-line.tsx)沿真实红票行保存的原蓝票／原行引用，先选择同往来方费用，再用[原蓝票分配选择](../../admin/invoices/red-match-allocation.tsx)读取本企业原账簿分页和详情，只列当前有效匹配中该原行、该费用的蓝票分配。销项和供应商来票均保留原账簿方向；跨页未找到不当作不存在，待核、作废或当前不可见原票先回原记录核实。更换票面行或费用清除旧分配及填写金额；采用真实红票行价税仍须明确操作，原匹配服务继续核金额守恒、红冲余额及原申请占额，不在页面换算税额或重算原分配。

## 客户申请的争议额度

[客户原申请](customer.ts)的新建、改版与提交，以及[原草稿提交参加者](submissions.ts)的实际提交，在原客户／企业授权后、原申请保存前调用现有 `InvoiceSources.changes.beforeIn`。动作名与企业入口一致，中心组合[逐行争议门槛](../settlements/statement-disputes/invoice-changes.ts)即可复用同一无争议额度检查；不借客户身份执行企业审核或红冲观察。原收据分支先回读并复权，不再套用后来变动的额度，也不生成第二笔动作。

该门槛不修改原税务依据、申请快照或原额度公式。新增蓝票仍受原金额／税额及在途占用校验，撤回、红冲和原unknown结果核对保留原语义。中心已装配逐行争议仓储、写入门槛及当前额度读取；这仍不代表实际页面、数据库和完整财务闭环已经核验。

## 当前额度读取与争议展示

原蓝票GET和客户开票选项改用[读取合同](quota-read-contracts.ts)，保留原价税余额，另列逐行争议含税额、扣除争议后的新增蓝票上限及往返是否办结。负值原样保留，不修改原`InvoiceQuotaSchema`、历史收据或红冲判定；争议不等于业务已经调减，不据争议上限生成税务事实。

[只读组合](quota-read.ts)消费中心提供的`InvoiceQuotaReadSources.disputeExposureIn`，须绑定已有`statementDisputeParticipants.invoiceExposureIn`。根服务将同一个来源对象作为`MultimodalInvoiceService`第五构造参数传入；它由原申请服务和客户服务共用，在子域完成装配后直接绑定原参加者。参加者在调用方原Native内核当前业务；组合复核费用ID、原eligible及原蓝红票／在途占用与返回上限一致，来源不一致拒绝。本接点不改`InvoiceSources`、不新建仓储或事务。

缺少参加者时`dispute:null`，界面明确未核实、客户不据原价税余额申请；不能以空记录当零争议。来源就绪且存在可用的无争议部分时仍可申请，三项价税需客户明确填写，避免把整笔原余额当作部分金额；无差额时保留原留空行为。客户组合版本包含原争议指纹，原来源未给争议更新时间就保持null。后台原价税余额、争议额和新增含税上限并列，原占位／刷新／失败保护保持。中心已实际绑定该读取源并纳入标准资产；真实HTTP／页面／SQL未验。

## 原表单附件

[登记及更正表单](../../admin/invoices/form.tsx)通过[嵌入字段](../../admin/invoices/attachments.tsx)复用公共`InvoiceAttachments`与`useOriginalAttachmentConnection`。[归属读取](../../admin/invoices/attachment-targets.ts)沿原申请及费用详情读取准确业务，核企业与原记录ID，并包括申请带入的费用；选择范围为原申请、各原业务和已存在账簿。读取失败不回退成企业级附件。登记将冻结proof转换成原`attachments`，仍交`RegisterExternalInvoice`及原登记服务核金额、费用和文件权威；保存时不再另行发起旧的企业级上传。

附件dirty/busy合入原表单及离页保护，选择回调前后核原页面寿命；身份或路由变化重建表单，申请、费用、对方或方向变化后旧引用须移除并重新核对。票面更正只查看原账簿和已保存的观察附件，不给更正命令增加附件字段，不改写观察原文。下载交公共原传输，页面不生成completed、签收或税务事实。批量登记的冻结候选及客户文件入口不在此表单窗口内。

该切片与[结单附件](../settlements/README.md#结单附件)合为9文件作者成果，中心同时补齐3个新增后台文件的包清单。必要stdin冒烟已验证真实归属读取器的申请附带费用、错误企业/原ID拒绝、取消和范围变化；原结单服务的追加保存与原收据验证见结单说明。Impeccable detector返回空结果，两个表单的本包运行时依赖扫描未发现Node/Prisma导入。作者早期noEmit曾受公共文件出口和附件类型接线阻塞；中心接线固定后，以Git索引隔离其他WIP，前端4入口/2265源码、服务端2入口/1074源码均0诊断、0落盘。前端源码映射沿原服务端experimentalDecorators核传递的Nest声明，没有修改正式配置。未运行真实HTTP、SQL、对象存储或页面；没有新增测试脚本、临时文件或服务。

## 票面与历史依据

当前核心缺陷窄修文件集：本说明、[合同](contracts.ts)、[金额校验](ledger.ts)、[人工依据](basis.ts)、[申请](requests.ts)、[申请提交](submissions.ts)、[票面读取](documents.ts)、[登记](registry.ts)，以及直接依赖的[原票红冲申请](corrections.ts)、[录入更正](transcriptions.ts)、[仓储](mysql.ts)、[收据复权](context.ts)、[财务历史读取](../reporting/finance.ts)和[人工依据页面](../../admin/invoices/basis.tsx)。仅处理逐企业原文/历史/附件归属及原计价税基；`basis-scope.ts`和已固定纯合同import保持原字节。企业本方原文与税基使用现有对象JSON，不改正式迁移或中心装配。

该窗口保存`InvoiceBasis.priceBasis`和`InvoiceBook.originalDocument`，后者包含本方实际提供的票面、附件、依据、登记人/时间及`registeredEnterpriseId`。租户唯一`invoice_documents`仍只查重；另一企业首次同号登记不再返回首录方的银行、地址、依据或登记人。账簿列表去掉完整原文；详情、当前票面、各更正及原收据分别核本方文件。旧记录没有本方来源时不猜归属：未更正账簿可沿原登记入口重新核实本方原票，已有待核观察先沿其原录入更正办理；已匹配账簿补录不能改变票面指纹。新增本方来源不倒填过去时间；历史报表缺该时点来源时票税为null，独立已知金额仍可读取。旧原收据不能证明票面归属时拒绝正文，不能借后来来源改写当次收据。

隔离原票的红冲申请也会保存票面抬头，因此`rawOriginal.registeredEnterpriseId`随原本方票面一并保存。申请列表、详情、导出、Agent提交材料及原收据统一核该归属；旧缺归属快照不得绕过账簿防护。尚未外发的原纠错草稿可在核实本方票面后沿同一申请重新准备，不换ID重发，也不改历史已外发金额。

`priceBasis`由原Core费用快照取得；实际发生优惠抵扣的行沿原折后含税金额反算，未抵扣行保留原规则。外部核实金额须人工明确当次含税或未税依据；新确认版本保存该事实。标准计税申请只用保存的一种公式和原舍入：含税0.04、13%、四舍五入得到未税0.04/税0.00，不再错误按未税加税拒绝，也不任选两式放行。历史缺税基不得用当前配置补；红冲沿原真实蓝票分配的价税额度，继续核逐项额度，不重算官方原票。

[财务附件来源](../attachments/finance.ts)沿[documents.ts](documents.ts)的`originalInvoiceBookDocument(book, raw)`读取本方首次原票。历史末端以本方指纹核更正链；旧链的raw指纹仅用于内部连续性校验。候选文件只来自本方当前票面、更正链、`book.attachments`及本方首次原文，不回退到租户首录方附件。缺本方来源不授予新文件，原Native和当前文件ACL保持；实际文件传输与宿主验收仍单独核收。

本组必要检查：服务端9个相关入口与后台依据页noEmit均为0诊断；短stdin冒烟覆盖原含税/优惠税基、冲突公式拒绝、退款占用时间/原号、双企业原文隔离及合法第二方核实、历史截止、本方补录、撤权、旧收据及红冲申请票面归属。历史缺本方来源只使票税待核，不将已知独立金额一并补零。未新建测试脚本或临时产物；数据库、真实HTTP/页面、标准包及中心附件改动仍需统一候选核验。

[入口](index.ts)导出 [合同](contracts.ts)、[服务](service.ts)、[HTTP贡献](http.ts)及原收据投影。[MySQL仓储](mysql.ts)只使用传入的企业原事务；[正式迁移](../../migrations/014-invoices.sql)已纳入中心迁移链，导入模块不执行迁移。

`MultimodalInvoiceService(execution, visibleEnterprise, sources, clock)` 依赖真实费用、MM02主体和财务成员、原公共文件ACL与当前客户订单授权。原操作号、企业快照、`invoice_result` 和审计一起提交；开票申请、额度占用、真实票据、匹配版本及税务事实分开保存，没有税务或支付执行器。

## 当前业务范围与历史读取

[read-authority.ts](read-authority.ts)沿原费用、当前`InvoiceSources.business`及本企业申请/账簿复权。原收据保留当次金额、匹配和文件，仅重新检查当前全部关联业务和文件权威，不按当前税务配置重算，也不把当前状态当成新登记。申请详情/导出、同号差异、开票依据/额度和票据详情共用此检查；票据详情还核历史匹配、待核差异及蓝红关联，不能只核当前匹配。人工依据历史直接读已保存版本，原费用后来作废或配置变化不改写历史。

申请、账簿、同号差异三类列表先在原事务取得[财务完整范围](../settlements/list-scope/README.md)，再由[分页前谓词](list-scope.ts)在原MySQL的`visible`查询内过滤，行与总数共用相同范围。跨多项业务的整张票必须全部获权；申请按原行号核费用，保留同一费用分多个原蓝票行的合法红冲。账簿和差异还核关联申请与本方账簿，历史依据里的业务引用也不得越界。未授权记录不靠当前页后过滤隐藏。

本组接点为`InvoiceSources.readScope: SettlementSources["readScope"]`与原`business`来源；中心应复用同Native完整权威，不能从HTTP、`dataScope=all`或当前页拼成完整范围。仓储的`requests/books/observations`增加可选第三参数，普通服务始终传入；原独立运营全企业投影保留其已核完整权限的内部签名。`requests.ts/registry.ts/context.ts/read-authority.ts/basis.ts/ports.ts/mysql.ts/list-scope.ts`须一起核收；没有新增表或迁移。

必要验证已通过：实际服务的申请/导出、历史依据、当前与历史匹配撤权、文件撤权；三类列表向原仓储传完整范围，缺范围拒绝；实际MySQL查询生成确认权限位于COUNT/LIMIT前、跨页保留总数、同费用多行仍按行号核对。服务端模块出口和仓储noEmit为0诊断。验证使用内存事务及查询生成，未连接数据库、真实HTTP或浏览器，尚未据此通过原验收。[真实票据批量登记](external-import/README.md)沿同一复权和原收据提供预检/逐票保存。

## 人工核实开票依据

[原费用详情](../../admin/settlements/detail.tsx)中已确认的普通费用可直接进入[依据页](../../admin/invoices/basis.tsx)，票据工作台也复用原费用选择器。依据与当前费用版本一致的销售费用可进入原申请表；[页面定位](../../admin/invoices/charge-flow.ts)只携带费用编号，目标页重新读取同租户、同企业、同费用的已确认销项依据。原逐行额度继续并列展示价税余额和无争议含税上限，办理人明确填写或选用金额后才保存草稿；原收据提供申请详情入口，后续提交、审核、外部开具和真实票据登记仍分别办理。采购来票不转成销售开票申请，理赔费用沿独立税务来源；当前没有依据时先回原依据页核实。

[原申请详情](../../admin/invoices/detail.tsx)的已审核待开、外部开具中或结果未知记录可沿[原关联](../../admin/invoices/request-registration.ts)进入真实票据登记。登记页重新读取原申请，只带销项方向、对方、完整费用关联及待核抬头；真实号码、开具日期、逐行价税和原始文件须人工按官方原票填写。原申请金额只供核对，不自动成为真实票面金额；不一致的实际结果仍由原登记服务保留隔离事实。保存后沿原账簿收据进入匹配页，不跳过核实或提前释放占用。

普通匹配表单的[票面行选择](../../admin/invoices/match-line.tsx)只列当前原票真实行，费用选择绑定本账簿往来方与应收/应付方向。换票面行清除本行待分配金额；办理人可明确采用原行完整价税，也可按实际分配填写部分金额。原服务继续核全部票面行/整票价税守恒、原费用依据和额度转换，红票仍必须关联真实原蓝票分配。

已匹配销项蓝票详情可沿[原蓝票入口](../../admin/invoices/red-request.ts)准备红冲申请；目标表单重新读取本企业蓝票当前有效匹配，[逐行选择](../../admin/invoices/red-request-line.tsx)只提供该匹配中真实蓝票分配及对应费用。选行不复制票面全额，换行清空本次金额，再复用原红冲额度读取与明确采用完整余额动作；部分红冲继续填写实际价税。原申请保存仍核当前有效分配、已红与在途占用，红字信息确认、真实红票登记匹配和客户退款各自办理，不把新草稿显示为红冲完成。隔离原票继续沿原纠错申请，采购来票不由采购方发起销项红冲。

普通已确认应付费用可从[原账详情](../../admin/settlements/detail.tsx)进入[本费用来票登记](../../admin/invoices/payable-registration.ts)。目标表单重新读取原费用，固定入项方向、原供应商、单笔费用与无本企业销项申请关联；只带原双方名称供核对，实际税务身份、号码、日期、票面价税、明细和文件仍须人工填写。原费用金额仅展示，不能拿采购计费或应付总额冒充供应商真实票面；登记后沿原隔离账簿继续匹配。理赔赔付继续沿原税务依据，不由此入口套普通供应商票据。

[人工确认服务](basis.ts) `service.basis.prepare(principal, enterpriseId, chargeId)` 读取原实际费用、主体及上一确认版本；`confirm(principal, enterpriseId, input)` 使用 `ConfirmInvoiceBasis`、当前财务成员和 `invoices:review` 追加不可变版本；`history(principal, enterpriseId, chargeId)` 读取原版本链。对应HTTP为 `prepareInvoiceBasis`、`confirmInvoiceBasis`、`invoiceBasisHistory`。后台工作台提供“人工核实开票依据”，缺失的双方纳税身份、票种、渠道、合并条件与依据须真实填写，不生成默认税务事实。

中心直接将 `InvoiceSources.basis` 绑定为本模块导出的 `readVerifiedInvoiceBasis(store, access, enterpriseId, chargeId)`，在原事务内读取，不嵌套 `execution.run`。确认核原费用修订、主体、调整指纹、价税及原计费快照；当前事实变化后拒绝旧依据用于新申请。旧申请、已匹配票据及原收据仍保留当次版本。返回 `kind='basis'` 复用原 `invoice_result` 与审计；政府只能读取，Agent无确认执行器。

仓储新增 `verifiedBases/appendVerifiedBasis`，使用 [正式后继迁移](../../migrations/017-invoice-basis.sql) 的 `multimodal_invoice_verified_bases`；每费用的版本与前驱受原租户事务和唯一键约束，只追加。源码草稿不作为运行输入。若尚未确认真实资料，`readVerifiedInvoiceBasis` 返回缺失；禁止用MM02名称或MM16税率填充缺失的税务身份和渠道。

蓝票额度与原蓝票行可红额度分别计算。审核后占用，外发 `unknown` 保留原号与原额度，成功匹配真实外票才从申请占用转换为实际分配。真实原票按租户统一身份查重，两家企业分别保存业务账簿和各自获权附件，错票先隔离，不改企业债权。红字更正沿原蓝票行保留真实历史。

两种交易模式仍逐实际销售企业、原费用与销购抬头核额度。付款总单/受益分配不进入开票额度来源，不因合并付款合并不同销售方。人工确认的 `InvoiceBasis.project` 只从原费用保存的 `FinancialProjectSnapshot` 取得，客户申请行保留该当次项目/合同服务范围；旧依据缺项目关联时返回null，不拿当前项目配置填历史。

同号但正文指纹不同的登记保留为不可变原文的 `InvoiceObservation` 待核记录，返回原收据 `kind='observation'`，不覆盖原票、不冒充重复成功。受影响费用暂停继续开具，关联在途申请不能按无结果释放。

首次在另一企业登记同号差异时，同事务创建本方隔离账簿并在观察记录 `bookId` 中引用；双方分别核实各自版本，不因另一方先录入而无法纠错。未匹配蓝票可按核实原文补正漏录行，红票既有原蓝行关联不能静默转接。

| HTTP路由ID | 服务方法 |
| --- | --- |
| `invoiceObservations` | `registry.observations(principal, enterpriseId, query)` |
| `invoiceObservation` | `registry.observation(principal, enterpriseId, recordId)` |
| `resolveInvoiceObservation` | `registry.resolveObservation(principal, enterpriseId, recordId, body)` |
| `matchCorrectedInvoice` | `correctedMatches.match(principal, enterpriseId, recordId, body)` |
| `correctInvoiceTranscription` | `transcriptions.correct(principal, enterpriseId, recordId, body)` |

核实观察记录须关联同企业同原票及全部受影响费用，保存官方原票核实引用和当前账簿版本；它只确认原登记内容，不修改原票事实，原账簿仍隔离时不会因此解除隔离。

首次人工录入有误时，先登记同号的正确官方原票内容，再通过 `POST enterprises/:enterpriseId/invoices/observations/:recordId/transcription` 确认录入更正，使用 `ResolveInvoiceObservation` 输入。服务只给本企业未匹配且未进入红冲、作废链的原票追加 `InvoiceTranscription`；原 `invoice_documents` 不覆盖，账簿 `activeTranscriptionId` 指向本企业核实版本，观察收据仍为 `kind='observation'`，`resolution.transcriptionId` 定位原更正结果。票面唯一身份、颜色及原蓝票行关联不能被静默转接。已参与匹配的票据继续走业务纠错，不把录入更正当作税务更正。

[票面读取](documents.ts)提供 `invoiceBookDocument(repository, book, cutoff?)`，费用匹配、红冲、客户与报表使用本企业核实原文；历史截止读取只选择当时已登记的版本。账簿详情保留首次 `originalDocument` 和追加的 `transcriptions`。注册、详情、客户票据及原收据重放均重新核公共文件权限与摘要；撤销文件访问不能通过旧收据取回附件资料。列表不携带未核权文件内容。

`customer.options(principal, enterpriseId, customerId, business)` 对应 `customerInvoiceOptions`，逐费用复权后返回当前销售抬头、原额度与冻结原因，不公开采购、预算或原内部依据。客户申请由原服务再次核权、计税和校验额度。

客户申请和账簿的 `revision/sourceUpdatedAt` 来自原对象，原操作查询保留当次收据版本。申请行沿保存的 `chargeRevision/sourceVersion` 找精确人工核实版本，找不到来源时间则返回 `null`，不取最新依据。可申请额度另给 `quotaSource`。`invoiceBookDocumentSource` 与原票面读取共用历史版本选择，同时提供首次登记时间、当前本方录入更正版本及时间；客户 `documentSource` 区分票面来源与账簿修订，开票日期不代替记录时间。

T17 的独立运营读取由 [InvoiceContextRunner](context.ts) 消费当前 `operationsRead`、`platform-operations:read`、`dataScope=all` 及 `operationsEnterpriseIds`，无需借企业财务成员或政府身份。经营草稿／票据写入拒绝；原票、历史更正及收据仍复核公共文件ACL。中心须在原 Guard、Native角色投影及实际费用来源中接入相同读权，不能只在页面放行。

`createInvoicesClientPort(http, files)` 位于[客户适配](client.ts)。原HTTP由宿主注入，`files.prepare` 只准备公共文件原下载定位，`execute` 仅沿该原下载；只有服务端 `downloadReceipt` 核实真实完成后才记录票据下载。点击、响应成功或临时URL都不视为下载完成。失应答保持原操作待核，不能自动重下；缺公共下载恢复事实仍须由原文件域处理。客户原收据增加 `bookId`，用于核对下载账簿目标。

部分隔离红冲通过 `POST enterprises/:enterpriseId/invoices/books/:recordId/corrected-matches` 配对。本次输入包含蓝票完整行分配、全部已核实红票的当前账簿修订及完整行分配；每一红票分配由服务端关联本次同费用原蓝票行。原事务内校验净可开额度、保存蓝红票完整金额、转出蓝票原申请占用。原 `kind='book'` 收据可选携带 `relatedMatches: [{book, match}]`，中心须保留此字段并按本模块投影校验，不另造操作收据。服务复用当前实际费用依据，不支持把错误主体或税目强配到费用。

`InvoiceRepository.documentRedIds(documentId)` 只返回同租户已登记红票引用，校验同一张票在另一企业登记的更正事实是否仍未在本企业核实；不读取对方业务分配或私有文件。双方各自按原权限核实账簿，不相互代写。尚未核实的原红票阻止继续申请红冲；依法作废不能与真实红票重复释放额度。

[后台贡献](../../admin/invoices/index.tsx)以申请、票据与同号差异集中办理，文件服务由宿主 `upload/download` 供给。[客户合同](customer-contracts.ts)及[客户HTTP](customer-http.ts)只开放当前本人或原企业客户财务授权；下载回执必须来自公共文件真实完成记录。中心应将新增收据种类、仓储、权限和路由加入原宿主后再做真实页面验收。

客户原票的可选 `matching` 由[原客户服务](customer.ts)沿账簿 `activeMatchId` 读取[原匹配版本链](documents.ts)，给出匹配号、修订、更新时间及逐分配的原票行、费用、合同/服务和原蓝票分配定位。全部费用仍须属于本企业、当前本人客户与获权销售业务；票面/文件核定后再次核成员和费用读权。该关系可用于无申请的真实原票回查，不公开内部税务依据，不把同合同、相同金额或登记候选费用当匹配。旧响应缺字段时明确缺来源，依法作废和票面/匹配状态仍分别读取。
