# 公共 AI Native 数据

本数据 SDK 候选版本为 `0.3.2`，新数据能力发行候选和数据版本为 `0.3.1`。新发行支持底座 `[0.1.0, 0.4.0)`、Core 合同 `[0.1.1, 0.2.0)`、Node `[22.0.0, 25.0.0)`。公共数据前置为 `[0.1.8, 0.1.15)`，包含文件键扩容 `0.1.10`、自动化 `0.1.11`、商业运营 `0.1.12`、显式协作 `0.1.13` 及外部系统接入 `0.1.14`；未知 `0.1.15` 不准入。在原74个AI模型、15个枚举上追加6个协作模型，原 initial SQL 与迁移身份不变；无需业务Core，所选公共schema与AI贡献仍由正式组合器生成。

数据发行号与SDK版本分别固定其包文件和摘要。新发行追加协作、不可变计划及节点、原 Task 派发关系、单次委托与租户模板政策；不重放已执行的 initial，也不授予模型/工具权限；候选须经匹配底座的组合核验。它不是已发布Tag、Release或已安装结果。

| 数据发行 | 匹配SDK候选 | 原平台发行上界 | 公共数据前置 |
| --- | --- | --- | --- |
| `0.2.0` | 沿原固定发行 | `<0.2.0` | `[0.1.8, 0.1.10)` |
| `0.2.2` | `0.2.3` | `<0.3.0` | `[0.1.8, 0.1.10)` |
| `0.2.4` | `0.2.5` | `<0.4.0` | `[0.1.8, 0.1.10)` |
| `0.2.6` | `0.2.7` | `<0.4.0` | `[0.1.8, 0.1.11)` |
| `0.2.8` | `0.2.9` | `<0.4.0` | `[0.1.8, 0.1.12)` |
| `0.2.10` | `0.2.11` | `<0.4.0` | `[0.1.8, 0.1.13)` |
| `0.2.12` | `0.2.13` | `<0.4.0` | `[0.1.8, 0.1.14)` |
| `0.2.14` | `0.2.15` | `<0.4.0` | `[0.1.8, 0.1.15)` |
| `0.3.0` | `0.3.1` | `<0.4.0` | `[0.1.8, 0.1.15)` |
| `0.3.1` | `0.3.2` | `<0.4.0` | `[0.1.8, 0.1.15)` |

新读取器按原字节和以上元数据读取历史发行，未知版本与旧包扩大前置均拒绝。原资产、Tag、数据账和来源摘要不改。正式宿主发行核收使用同一映射；Rental 的现有后置扩展仍按原发行范围选择；其装配者须另行固定兼容 `0.3.1` 的扩展与 SDK `0.3.2`，当前候选不会自动扩大原 Rental 范围。旧宿主不自动升级，SDK版本不能代替数据发行版本。

既有AI部署由所属宿主核定并验证匹配SDK、底座及数据包的前进顺序，按原更新预检与部署窗口执行。选择或准备候选不表示可切换，零Core维护bridge不适用于带AI组合；原schema、SQL与收据保持。正式发行仍要求原Tag、同源归档、完整构建和配对证据。

- `@rental-os/ai-native-data/public-data` 从 `prisma-public/` 的固定字节读取贡献，给公共 `Tenant` 添加四条关系。`createPublicAiDataPreparation` 返回 `prepared / pending` 的 schema 和迁移材料，使用宿主自己的 Prisma Client。
- `@rental-os/ai-native-data/public-data-package` 的 `createPublicAiDataRelease` 从同一固定源码构建取得三个公共 JS 和类型入口、四份数据材料、`README.public.md` 与 `LICENSE`，返回完整文件集合、确定性归档和部署锁发行资料。`source` 指向实际构建提交。`readPublicAiDataPackage` 和 `requirePublicAiDataPackage` 分别核固定字节快照和已安装目录。
- `@rental-os/ai-native-data/public-mysql-data` 只从固定迁移解析表、列、索引及约束，使用宿主 SQL 连接读取 `information_schema`。宿主须逐一核对所选三份迁移的原 Prisma 收据：`platform-capability.ai-native.20261126000000-public-initial` 、`platform-capability.ai-native.20261204000000-collaboration` 与 `platform-capability.ai-native.20261204010000-collaboration-policy`。迁移中的原额度回填不在结构观察时执行。

公共数据 `0.1.11` 的自动化表和游标属于平台，不进入 AI schema 或 AI 任务账。备份恢复须同时保留原 `AsyncJob`、事件、规则版本、实例/领取、计划游标与去重记录；目标默认关闭自动化 worker 和外部派发，重新启用前核原动作收据、当前委托身份与批准。`unknown`/在途实例只读原结果，不因租约过期或恢复而换键重发。原账与停派发步骤见[自动化运维说明](https://github.com/JinPen-G/Zelo/blob/main/packages/platform-server/src/modules/automation/README.md)。

公共数据 `0.1.14` 新增的服务身份、联邦登录及 Webhook 账同属平台。恢复时默认关闭外发和协议登录，保留原服务/连接版本、事件、回执、派发标记及 SecretBox 密钥版本；联邦旧流程和会话须撤销后重新认证，Webhook unknown 只核原键结果。具体边界见[服务身份](https://github.com/JinPen-G/Zelo/blob/main/packages/platform-server/src/modules/service-identities/README.md)、[联邦恢复](https://github.com/JinPen-G/Zelo/blob/main/packages/platform-server/src/modules/federation/README.md#运输数据与恢复)与[Webhook](https://github.com/JinPen-G/Zelo/blob/main/packages/platform-server/src/modules/integrations/README.md#可选连接器与-webhook)，不能只恢复 AI 表后启用这些入口。

公共迁移名称用于新安装。已存在的混合 AI 安装保留原锁、原执行账和在途原结果，不能把原收据当成该公共 initial 已执行，也不能在已有 AI 表上再次执行 initial。安装、更新和实测由宿主的部署入口办理。选择数据贡献本身不会注册 HTTP、发布工具或启用作业。

- `@rental-os/ai-native-data/public-data-admission` 的 `createZeroCorePublicAiDataAvailability` 核同一所选锁、公共归档、原迁移收据及物理结构。调用者可传原 Client 或同一 Native 事务，等待后继续由服务端复核当前权限。

[package.json](https://github.com/JinPen-G/Zelo/blob/main/packages/ai-native-data/package.json) 与 [package.public.json](https://github.com/JinPen-G/Zelo/blob/main/packages/ai-native-data/package.public.json) 使用同一 SDK 身份和显式公共出口，根入口也是 `public-data`。[tsconfig.json](https://github.com/JinPen-G/Zelo/blob/main/packages/ai-native-data/tsconfig.json) 和 [tsconfig.public.json](https://github.com/JinPen-G/Zelo/blob/main/packages/ai-native-data/tsconfig.public.json) 从相同4个源码根编译。[公共保留清单](https://github.com/JinPen-G/Zelo/blob/main/packages/ai-native-data/public-source-files.json) 同时保留 schema、initial SQL、协作与政策快照追加 SQL 及 provenance 五份固定资产，摘要与迁移字节沿 [public-data.ts](https://github.com/JinPen-G/Zelo/blob/main/packages/ai-native-data/src/public-data.ts) 核定。

直接消费者是 [公共 API 数据准入](https://github.com/JinPen-G/Zelo/blob/main/apps/platform-api/src/ai-data.ts)及固定独立 Rental 的公共数据组合。正式打包沿服务端 [public-package.cjs](https://github.com/JinPen-G/Zelo/blob/main/packages/ai-native-server/public-package.cjs)，默认导出只含公共贡献。原86模型、58份迁移和旧混合包完整性检查由[独立 Rental 仓库](https://github.com/JinPen-G/Zelo-rental-core)的固定兼容包保存；现有安装按原迁移账和所选包前进。

政策快照迁移只向协作根追加可空字段。已有候选根不会从当前设置自动回填预算；缺失原快照时拒绝继续派发，待原数据和批准依据核清。新根保存完整有限政策及摘要，停用或额度变化不改旧额度和原账。旧 initial 与协作建表 SQL 均保持原字节。
