# 承运商连接管理后台

[index.tsx](index.tsx) 导出 `carrierPages()`，沿公共 CorePage/CoreList/useCoreForm/RecordDetailLayout、原会话/HTTP/查询缓存、确认/错误/未保存保护及 `useMultimodalOriginalOperation`。没有私有 Shell/Router/QueryClient、主题 CSS、token 或客户端身份。

| 页面 ID | 准确输入 | 用途 |
| --- | --- | --- |
| `carriers` | 无 | 当前受权企业目录 |
| `carrier-enterprise` | `enterpriseId` | 企业连接列表及状态分页 |
| `carrier-detail` | `enterpriseId, connectionId` | 就绪、主办、在途/水位、启停/切回人工、映射及原交换结果 |
| `carrier-edit` | `enterpriseId, connectionId`，新建用 `new` | 连接草稿、能力/字段、逐领域责任、范围、静态引用及切换证据 |
| `carrier-mapping` | `enterpriseId, connectionId, mappingId`，新建用 `new` | 对象绑定核验、更新依据及退役 |

中心已将返回 pages 合并原 admin contribution，菜单定位 `carriers`，注册 `carrier-integrations:read/manage/operate`，并接原13项HTTP及唯一操作恢复。不要向公开官网或客户中心注册本组经营页。字段选择不授服务端业务权，政府可读状态也不能启停或替企业切主办。

直接消费者与输入来源：

- [shared.tsx](shared.tsx)：原操作定位/恢复、固定页面导航；映射收据同时核连接和映射对象。unknown 保留原号，只查中心 `/operations/:operationId`。
- [editor.tsx](editor.tsx) / [fields.tsx](fields.tsx)：消费同源 `CarrierDefinition/SaveCarrierConnection` 和真实目录，服务身份/目标/凭据只选服务端引用；无能力可保存资料草稿，不能启用。责任人沿既有本企业 AssigneeSelect。
- [detail.tsx](detail.tsx)：消费 `CarrierDetail`；原结果另读当前领域授权后的 `CarrierReceiptLookup`，技术收件、业务受理与完成分开。提交前核当前修订；范围切换或迟到请求不能恢复旧页面。
- [mapping.tsx](mapping.tsx)：消费 `SaveCarrierMapping/RetireCarrierMapping`，既有绑定标识不可改写，曾有业务的连接须完整在途水位。退役不删除原历史。
- [sources.tsx](sources.tsx)：消费[carrier-sources两项正式定义](../../../src/integrations/carrier-sources/http.ts)，连接范围从本企业原客户/合同/项目目录分页选择。新映射回填真实ID/修订；既有映射用准确原对象回读采用当前版本，保留身份及dirty/unknown保护。缺路由报原请求错误，不用手填同名对象冒充已接来源。
- 服务定义及根接线见 [服务模块 README](../../../src/integrations/carriers/README.md) 与 [11条管理HTTP定义](../../../src/integrations/carriers/http.ts)。使用原 `/enterprise-pages`、企业 assignees 与本组路由，不从URL或本地缓存取得授权。

整组无应用/浏览器启动；仅原内存类型入口核对，不代表页面真实保存、主题/600px、连接启停或厂商联调验收。路由、权限、原收据联合及标准包资产已装配，真实SQL和普通账号实页仍待集中核验。没有创建后台进程、临时文件、依赖或产物副本；没有暂存、提交或推送。
