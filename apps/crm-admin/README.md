# CRM 管理端宿主

同仓开发从 Zelo 根运行 `npm run dev:prepare`、`npm run dev`；5175 为当前源码 HMR。原 `rental-collaboration` 模式继续服务完整固定包，新增 `monorepo` 只接受显式本机 serve 和本树开发回执。底座统一 Shell/token，Core 仅贡献获权页面。

本应用默认选择独立 CRM Core。登录、公共设置、侧栏、面包屑、主题、会话、HTTP 客户端和查询缓存由 `@rental-os/platform-admin` 提供，CRM 配置、客户、服务记录和跟进页从 `@rental-os/crm-core/admin` 装配。业务规则与授权仍由 CRM API 和公共身份服务裁定。

显式 `build:collaboration` / `dev:collaboration` 选择 `rental-collaboration` 模式，核同一次 Rental＋CRM 完整包和部署锁，挂载原自动化页与跨Core关联/步骤页。此模式只读进程配置、不读取环境文件；必须显式提供 `API_PROXY_TARGET` 指向[原双Core宿主](../crm-api/README.md#可选-rental-服务协作)，缺失即拒绝启动，不回落默认API端口。它不安装模型、不自动启用规则，也不把单CRM页面证据当作双Core业务通过。

[线索触达与审核](../../packages/crm-core/README.md#线索触达与审核)从本人线索详情进入，提供固定正文、逐次审核、[明确派发与原运输结果](../../packages/crm-core/README.md#线索派发与共享频控)及原键核对。Core/API/Admin `0.14.0` 候选包含[有限线索获客序列](../../packages/crm-core/README.md#有限线索获客序列)，与客户复用原排期、列表/详情、暂停、明确继续、停止及核对正文；[线索模板与有界授权](../../packages/crm-core/README.md#线索模板与有界授权)和[原邮件反馈](../../packages/crm-core/README.md#线索原邮件反馈)保留原额度、待核及停止依据。所有页面沿底座正式组件和保存/确认生命周期，不另建会话或UI规范，页面贡献不表示运行包已经更新。当前数据0.13.0，55份原SQL全部保持；新目标边界需兼容数据和真实范围观察，Core0.13.0及更早包不能直接读取升级后数据回退；SMTP受理仍与送达分开，当前通道及Worker未配置时不能启动排期。

[客户维护分群](../../packages/crm-core/README.md#客户维护分群)贡献 `/cores/crm/segments` 的本人列表、新建、详情、条件预览、发布/停用及当前获权成员。保存沿原表单，定时发布只在真实公共Worker运行时可用；每次提交留原操作编号，unknown只核原结果。条件变化清除旧预览，失败读取隐藏旧正文，名单与触达许可分开。页面继续复用底座正式组件、token和唯一会话，没有自建UI规范或外壳；此候选未安装。

[维护触发](../../packages/crm-core/README.md#客户维护触发)贡献本人配方列表、新建、详情、七类条件预览与未来发布/停用；从客户详情进入有来源到期依据，保存、纠正、撤销和原版本历史。触发页显示当前获权的原依据及原任务/run结果，不把排期或待审批展示为发送成功。所有入口复用底座CorePage/CoreList/Form/RecordFacts及真实动作生命周期，未知只恢复原操作编号；不创建UI规范、全局CSS、Shell、Auth、Router或查询缓存。候选未安装，页面验收由负责人自行进行。

[客户维护动作](../../packages/crm-core/README.md#客户维护动作)复用原配方页面，明确选择负责人待办或逐关系的原已发布授权及有限排期，展示抑制原因和原任务/run结果。发布须显式动作权及实际Worker状态，名单/授权在当前关系核权后呈现；unknown继续沿原operationId核对。所有组件与动作沿底座正式接入，当前候选未安装，人工控制见下文；真实渠道、重启与浏览器仍未验。

[人工接管与明确恢复](../../packages/crm-core/README.md#维护人工接管与明确恢复)在本人维护详情中提供原因、计划期限及原发布范围，显示持久暂停状态和当前获权的控制历史。恢复须先重新预览当前候选，再提交新的未来委托；过期预览、读取失败或原结果未核定时不能继续提交。表单、确认、异步保存和列表均消费底座正式适配与原操作引用，不建立独立UI规范。候选未安装，页面验收由负责人自行查看。

## 装配入口

`0.14.0` 的 [CRM Agent目标](../../packages/crm-core/README.md#agent-目标与候选计划)包含本人列表、新建、详情、明确对象/发现画像/本人分群、允许来源字段、复核周期、联系与人工处理表单、原问题补充、研究计划草稿、版本翻页及最小范围修复入口。来源失效不回读旧正文，原问题与修订变化后不能沿旧问题提交。所有正文、列表、保存/确认、unknown原操作和导航复用底座正式适配及同一会话；数据不兼容或未装配真实范围观察时禁用新边界编辑。模型规划、知识、原Task等待和执行仍未接通，当前候选未安装。

`0.15.0` 的 [原公共研究Task](../../packages/crm-core/README.md#原公共研究-task)是服务端选装的元数据生产/恢复，本片未新增执行页面或更新运行包。目标草稿与不可用状态继续消费底座正式接入，不把queued元数据展示为执行成功。

`0.16.0` 的 [原研究Run准备](../../packages/crm-core/README.md#原研究-run-准备)接入服务端原输入、计划与准备计量，尚未登记工具步骤或启动Runner。本片没有新增页面、会话或UI规范，execution继续显示不可用；输入发布和计量回执不能展示为已执行工具或业务成果。数据0.15.0、56份SQL保持，本候选未安装。

`0.12.0` 的 [Agent 研究工具](../../packages/crm-core/README.md#crm-agent-受控研究工具)是服务端选装贡献，本片未新增 Agent 工作台、会话或 UI 规范，也不改变运行包。完整目标/计划/等待及人工控制页面仍随原 Agent 切片开发，继续消费底座正式组件与唯一会话。

- [main.tsx](src/main.tsx)：注册 CRM 页面贡献，并创建唯一公共浏览器会话与后台应用。当前 Core 提供客户、企业联系人、联系偏好、共享、商机、活动、待办、线索、本人线索联系点、活动/附件/待办及转化预览、查重、CSV 批次与预览、配置页面；宿主不复制页面或业务实现。查重只提示当前获权的候选，本人客户详情可进入[客户合并](../../packages/crm-core/README.md#本人客户合并预览)，核对字段、引用与严格联系限制，再通过原确认动作提交。旧ID定位最终客户后重核当前权限，unknown继续核原操作号。原表格、表单与动作生命周期由底座提供；候选页面贡献不代表运行包已经更新。
- [vite.config.ts](vite.config.ts)：读取显式部署锁，经 `requireCorePackagePin` 核对实际安装标准包的身份、版本、源码来源及完整摘要，再把清单交给前端。默认只接受单 `crm`；显式 `rental-collaboration` 模式接受固定 Rental＋CRM 双 Core，仍拒绝未接入的数据能力。同时确认 npm 的后台正式出口就是清单声明入口。
- [CRM 页面](../../packages/crm-core/admin/index.tsx)：登记首次绑定、日常设置与业务页面；各动作沿原操作核对。公共页面接入和会话约束见[平台 SDK](https://github.com/JinPen-G/Zelo/blob/bfaa1bfe752ec2e0f10ad4a0086251dae751d524/packages/platform-admin/src/core/README.md)。

客户详情和线索详情提供[归档与恢复](../../packages/crm-core/README.md#客户与线索归档恢复)。列表可显式包含归档记录，恢复核原状态及当前负责人资格；专门动作、在途依赖和数据版本由服务端决定。确认与原操作核对继续使用底座组件及同一会话，候选页面不代表已安装版本。

[本人自动跟进](../../packages/crm-core/README.md#新客户首次自动跟进)贡献 `/cores/crm/automation`。页面读取实际事件/worker状态，复用底座Form、SaveButton、ActionButton和ConfirmAction保存、预览、发布或停用；后台未运行时明确提示并禁用发布。读写草稿不授后台执行权，发布另核完整当前委托。unknown保留原配置操作号，只读原收据；切换身份释放旧正文。页面无独立样式/规范或第二壳，当前候选是否安装由实际宿主核定。

[本人执行记录](../../packages/crm-core/README.md#本人自动化执行记录与控制)贡献 `/cores/crm/automation/executions` 及详情，沿底座表格、筛选、详情布局和确认动作展示真实公共状态。停止及结果核对另核显式控制权；失应答保留原控制操作号，重新进入只核原收据。页面明确区分控制请求已记录和业务已确认，worker未运行时显示待执行状态。UI、账号会话、导航、QueryClient和外观继续由公共底座提供。

[触达意图](../../packages/crm-core/README.md#触达意图与逐次审核)从客户或企业联系人联系方式进入，提供列表、固定正文详情、逐次审核、取消和原键核对。[触达控制](../../packages/crm-core/README.md#触达派发与频控)提供总停发、频控与实际CRM时区；意图详情另提供固定内容派发和原运输结果，当前权限、批准、联系依据和通道必须同时成立。页面沿底座表单、详情布局、SaveButton/ConfirmAction及原会话，失败读取隐藏旧内容。通道默认未选装且触达默认停发，SMTP受理不表示送达；候选页面贡献不表示运行包已更新。[固定模板与授权](../../packages/crm-core/README.md#触达模板与有界授权)从触达意图进入，提供草稿、正文预览、固定发布、撤回、原额度及按模板准备；自动模式引用原授权批准固定内容。[有限持续触达](../../packages/crm-core/README.md#有限持续触达)提供客户/联系人原委托的排期、列表、详情、暂停、明确新时间继续、停止和原结果核对；显示实际Worker及当前步骤派发状态。unknown保留原键，不能借恢复重发；通道受理与送达分开。[公共触达规则](../../packages/crm-core/README.md#公共触达规则)从原发布模板进入，提供客户/联系人发布、列表、详情、停用和原操作核对；显示实际消费状态，成功登记不表示送达。页面复用底座公共组件与同一会话，原操作引用只存operationId。[邮件反馈](../../packages/crm-core/README.md#受信邮件反馈)从触达详情进入，提供本人客户/联系人列表、详情及原邮件导航，按当前权限只读原服务反馈。页面将通道报告与原SMTP结果分开，unknown不因此变成可重发。[待核邮件报告](../../packages/crm-core/README.md#待核邮件报告)从已获权的反馈列表进入，提供客户/联系人待处理列表、原文与原服务关联结果；显示暂缓派发，尚未关联的报告不显示为确认回复、退订或送达。Agent可信生产入口和真实邮箱连接器仍未接通。

[获客计划与来源候选池](../../packages/crm-core/README.md#获客计划与来源候选池)贡献 `/cores/crm/acquisition` 及本人计划/候选详情。页面提供客群草稿、不可变发布、暂停/结束、累计数量、来源报告与人工排除/待核，以及按最新报告核定资料和原业务查重。重新核定保留已有人工值；来源差异持续待核。查重结果只覆盖当前获权对象和联系字段，不能自动合并。规则评分提供显式权重/门槛配置、冻结版本、实际计算及原命中理由；独立接纳动作再核原线索来源、负责人资格和未来首次任务，联系依据保持未知。新增 `/cores/crm/acquisition/assignments` 本人待分配与待核列表，以及候选原接纳结果、明确重选方案和取消意图；待核或已接纳记录限制普通核定/评分/修改，当前失权或读取失败隐藏旧正文。复用底座表单、列表、详情布局及真实保存/确认生命周期，原操作引用仅存operationId；确定的事务拒绝可修正，运输未知继续核原键。当前页面贡献不代表运行包已更新。

[主动发现排期](../../packages/crm-core/README.md#受控主动发现排期)从计划详情进入 `/cores/crm/acquisition/:planId/discovery`，提供静态获权来源、允许字段、未来时间、累计查询上限及暂停/停止/明确继续。原查询未知只核同一提供者结果，已取得原页可明确接纳或放弃，放弃后新查询须另建排期；页面不接收游标、连接引用或原页正文。当前默认来源及发现Worker未配置，页面显示不可用，不能建立新排期。保存、确认和异步核对继续使用底座正式生命周期，不新增Shell、全局样式或UI规范。

[到期依据合并去向](../../packages/crm-core/README.md#到期依据合并去向)在原合并确认表单逐项选择保留或撤销。主客户新依据提供原来源导航；并入客户的原日期页只读核对，按当前最终客户权限重新读取。表单与导航继续消费底座正式组件/生命周期，未知只核原合并操作；当前0.12.0候选未安装。

## 构建与运行

先按 [CRM API](../crm-api/README.md) 准备同一标准包、部署锁及实际数据库和授权。npm 解析的 `@rental-os/crm-core` 必须是该固定完整包，含 `core.manifest.json`、编译产物、后台入口、资料及迁移；只构建源码或仅有相同版本号不满足完整包校验。不要覆盖正在使用的源码目录来补齐包材料。

在已准备依赖和固定材料的宿主中，使用当前进程变量选择与 API 相同的锁和地址：

```powershell
$env:CORE_DEPLOYMENT_LOCK = 'C:\crm-host\prepared\core.deployment.lock.json'
$env:API_PROXY_TARGET = 'http://127.0.0.1:3000'
$env:CRM_PROCESS_ENV = '1'
npm run build -w @rental-os/crm-admin
npm run dev -w @rental-os/crm-admin
```

`CORE_DEPLOYMENT_LOCK` 为构建必填，不进入浏览器。`PORT` 默认 `5180`；`VITE_API_BASE_URL` 默认 `/api`；开发代理由 `API_PROXY_TARGET` 指向同一 CRM API。部署 Web 使用同源 API 或受控反向代理。环境加载复用[公共读取器](https://github.com/JinPen-G/Zelo/blob/bfaa1bfe752ec2e0f10ad4a0086251dae751d524/config/environment.cjs)的公开字段白名单，正常 dev/build 会读取项目环境文件；`ai-offline` 模式关闭此环境文件读取，但仍要求真实固定包和锁。

`predev/prebuild/prelint` 会构建公共 Core 宿主依赖；`build` 还会生成 Web 产物。运行前应核对本应用 [package scripts](package.json)，这些命令不负责安装、迁移或启用生产功能。

`CRM_PROCESS_ENV=1` 仅使用显式进程配置，不读取环境文件，并强制填写 `API_PROXY_TARGET`，适用于独占本地安装与部署。常规环境文件模式仍按上面的公共读取器办理。

构建和开发沿 Vite 的 `runner` 配置加载器消费公共 `@rental-os/platform-admin/vite` TypeScript出口；原CJS环境读取器通过Node `createRequire`加载。开发服务器每次启动重新预构建实际浏览器使用的公共和CRM合同CJS出口，避免链接workspace被当作原生ESM，或同版本合同重建后仍读取旧预构建缓存。两者保持各自模块语义，无须改写公共SDK或补装构建依赖。

公共应用会静态读取服务身份、联邦、Webhook与连接器的路径常量，因此这四个正式合同子出口也须预构建；登记它们不选装对应服务或启用外部接入。

完成服务端准备后，依次由 SaaS 管理者登记部署准入并开通租户 CRM，由租户管理者分配 CRM 成员和业务角色。首次绑定要求租户管理者本人也有 CRM 成员分配；日常维护要求 `crm:settings:manage`。未分配时菜单与直接地址均受公共会话目录限制，服务端对每个操作重新核权。未知结果保留原操作键，仅通过原收据核对。

从 `/cores/crm/customers` 查看客户，从 `/cores/crm/opportunities` 查看商机，从 `/cores/crm/settings` 进入配置。本人客户详情还提供[客户综合时间线](../../packages/crm-core/README.md#客户综合时间线)。`/cores/crm/task-reminders` 展示当前获权的本人待办提醒。Agent目标草稿页已提供，完整执行视图与真实触达仍待后续实现；持续执行的实际选装和验证范围见[API宿主](../crm-api/README.md)。

线索详情可进入活动、附件和待办；转化预览展示完整未完待办去向、原截止和提醒时间，并可逐条交接选定活动版本与附件。未选历史留在原线索，客户详情及时间线可进入[交接记录页](../../packages/crm-core/admin/lead-record-history.tsx)，当前权限由服务端独立核定。标无效、分配、恢复和退公海也逐项处理未完待办，转派须核定接收人的当前权限。转化后新的销售记录在目标对象处理，明确保留的原待办仍可完成或取消。实际页面入口与权限来自当前所选 Core 包，不以源码版本代替已安装版本。Core UI 直接遵循本仓[公共组件规范](../../packages/platform-admin/AGENTS.md)、[UI/token 接入](../../packages/platform-admin/src/core/README.md#ui-与-token-接入)与[后台职责边界](../../packages/core-contracts/README.md#后台接入的职责边界)，本包不另立 UI 规范。

获 `crm:data:import` 的成员可从 `/cores/crm/imports` 保存本人批次、上传冻结 CSV、映射字段和查看逐行预览。详情沿公共记录布局、Form/FileUpload/Table、ConfirmAction 与 CorePage 动作，不增加独立 UI 规范或样式。原操作号和上传派发标记沿公共存储原引用保留；结果未知时只核原上传，不能再次 PUT 文件。服务端返回 `executionAvailable=true` 后可明确提交，页面显示实时行计数、停止原因和当前获权的结果入口；取消、核对及继续分别确认，已提交批次禁止换源或预览。`correctionAvailable=true` 时可修正确定未提交的拒绝行，保存沿公共SaveButton与原操作核对，保存后不自动派发；结果报告支持状态筛选、同批次修订翻页及行修订历史，无权和无效正文不回填。实际单/双 Core 参加者边界见 [API 说明](../crm-api/README.md)。

显式获 `crm:data:export` 且具原对象读取权的成员，可从 `/cores/crm/exports` 准备四类获权CSV；客户、线索、企业联系人和商机入口支持保存当前完整筛选，超过500行需缩小范围。详情区分生成请求和文件ready，提供停止未派发任务、核原请求/原文件及当前获权下载。金额/联系字段分别核权，源对象不可见时隐藏原查询和文件；操作账只存原请求号，未知生成不新号重传。页面复用公共Form/Table、RecordDetailLayout及原异步按钮，下载沿同一公共请求客户端，核长度和摘要后释放CSV。当前候选未安装，浏览器由负责人自行查看；[导出边界](../../packages/crm-core/README.md#受权-csv-导出)与单/双Core实际参加者仍以API组合为准。

## 验证入口

离线源码类型检查复用现有入口，不加载 Vite 配置、不读取环境文件、不启动服务或生成磁盘产物：

```powershell
node scripts/check-selected-prisma-types.cjs --deps '<已有 node_modules 绝对路径>' --mode platform --config apps/crm-admin/tsconfig.json
```

类型检查不能代替固定标准包字节检查、实际 Web 构建、浏览器登录、首次绑定和保存验收。实际宿主还需覆盖缺包/错锁拒绝、无成员分配、无设置权限、切换身份、停止 CRM 新业务、原操作收据恢复，以及与公共后台共存的路径。


双Core前端沿 rental-collaboration-main.tsx 复用底座唯一壳、会话和各自空间；源码与公共token规则见底座接入手册。
