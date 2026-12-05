# 公共第三方配置页

[原页面](TenantIntegrationsPage.tsx)保留第三方目录、搜索与分类、卡片和目录切换、配置抽屉、默认选择、服务端表单同步以及保存和测试反馈。短信、支付、云存储和SMTP邮箱目录由服务端按实际宿主能力与已有配置提供。

SMTP配置复用同一表单与保存Promise；启用收信后才要求完整IMAP配置。邮箱格式和连接字段由服务端再次校验，已存账号/密码留空时沿原规则保留。测试验证加密连接和登录，收信使用只读方式，结果不会表示已经投递邮件。[邮件运行与原台账](../../../../platform-server/src/modules/integrations/README.md#装配与生命周期)

检查失败后，配置抽屉展示原记录中的安全原因，停用的配置也能查看，重新打开页面仍从原目录读取。“刷新检查记录”只读取当前配置和已保存结果，不重新执行探针；读取失败明确提示，保留的旧配置不作为刷新成功。刷新沿原表单同步保留未保存输入，切身份、撤权或离页的旧回调不继续读取或报告完成。若测试返回配置／检查记录已变更，或结果无法确认，应先用此入口核对原记录；不能将数据库保存异常解释成供应商连接失败。

[请求工厂](client.ts)消费宿主的 `AdminRuntime.request`，原 Rental API 出口也复用该工厂。查询键沿用 `tenant-integrations`，会话切换和权限变化的取消与缓存清理由原宿主统一执行。表单保存保留空白凭据过滤，服务端继续裁定修订、默认选择与历史依赖。

[原路径与权限](integrationAccess.ts)为 `/tenant/integrations` 和 `system:integration:manage`。页面只对已验证的租户会话开放，消费 `tenantMembership` 的租户管理员、明确权限或 `*`，与公共Guard的原 `tenantUser` 一致；当前Core的权限不能替代租户成员权限。当前主体与租户仍由服务端 Guard 和 ALS 复核。

连接器可以用 `?capability=email&provider=smtp` 直接定位原配置抽屉，刷新仍定位同一服务。只有当前受权目录中的唯一匹配项可打开；无效、重复或已撤下的定位显示不可用，不发起任意提供方请求。目录打开、关闭和浏览器返回共用路由，未保存表单及在途操作沿公共离页保护；取消关闭保留当前输入。未保存参数不能测试连接，保存与测试共用在途互斥，测试仍针对原已保存配置。切身份重建页面并取消目录请求，旧页面不能提交或把迟到反馈带给新身份；参数和凭据不写入URL或浏览器存储。

[公共页头](../../components/PageHeading.tsx)与[紧凑摘要](../../components/InsightMetrics.tsx)共用原呈现和主题。[目录资源](integrations-source/original.css)与[类名](integrations-source/classes.json)保持原字节及动效，[来源](integrations-source/SOURCE.md)记录其出处。

[页头适配](IntegrationPageHeader.tsx)沿[原品牌解析](../../app/branding.ts)读取当前租户与用户品牌，和原后台使用同一回退顺序。目录布局、图标、表单字段、凭据保留提示与提供方连接反馈继续沿原页面。

服务端入口、私有存储、供应商与历史恢复边界见[公共集成导读](../../../../platform-server/src/modules/integrations/README.md)。原安全、隔离、连接修订与默认选择用例继续从该入口发现。公共宿主的导航和路由由主装配消费本模块出口。

[公共应用工厂](../../application.tsx)已消费本模块的页面与权限声明，零Core和工单Web无需分别登记这项公共设置。直接访问同一路径仍先通过已验证会话和页面权限判断；服务端继续复验实际租户、当前权限及每次保存/测试。

[公共双语文案](messages.ts)由同一[语言Provider](../../app/locale.tsx)加载。原Rental中86项英文映射已迁入，原键和值保持；补齐18项供应商提示翻译。目录资源仍是原来源单份，公共组件仅适配现有主题和业务接口。

## 服务识别图形的来源与许可

[IntegrationProviderLogo](IntegrationProviderLogo.tsx)沿目录已有提供方配色呈现图形，颜色独立于账号主题。服务名称由同一条目的文字提供，SVG 隐藏于辅助技术，避免重复朗读。以下是所用开源图形的实际来源，不将开源集合中的品牌图形称为供应商官方资产或授权背书。

| 条目 | 固定来源 | 使用方式 |
| --- | --- | --- |
| 阿里云短信、OSS | `@ant-design/icons-svg@4.5.0` 的 [AliyunOutlined](https://unpkg.com/@ant-design/icons-svg@4.5.0/lib/asn/AliyunOutlined.js) | 内联原 `viewBox` 和 `path`，仅适配尺寸、颜色及无障碍属性 |
| 支付宝 | 同版本 [AlipayOutlined](https://unpkg.com/@ant-design/icons-svg@4.5.0/lib/asn/AlipayOutlined.js) | 内联原 `viewBox` 和 `path` |
| 微信支付 | 同版本 [WechatFilled](https://unpkg.com/@ant-design/icons-svg@4.5.0/lib/asn/WechatFilled.js) | 使用微信品牌图形识别条目，不声称是微信支付专用官方标识 |
| 腾讯云短信、COS | LobeHub `lobe-icons` 固定提交 `d832e82925e4cb01164d5b357ad7685853a0b3f8` 的 [TencentCloud/Mono](https://github.com/lobehub/lobe-icons/blob/d832e82925e4cb01164d5b357ad7685853a0b3f8/src/TencentCloud/components/Mono.tsx) | 内联原三条路径、`viewBox` 和填充规则，替换无可核来源的近似云图形；[MIT 许可](https://github.com/lobehub/lobe-icons/blob/d832e82925e4cb01164d5b357ad7685853a0b3f8/LICENSE) |
| Stripe | 已有 `@hugeicons/core-free-icons@4.3.5` 的 `StripeIcon` | 经已有 `@hugeicons/react` 渲染，替换无可核来源的内联路径；保留依赖中的 [MIT 许可](https://unpkg.com/@hugeicons/core-free-icons@4.3.5/LICENSE.md)，Copyright (c) 2025 Hugeicons |
| S3 compatible、SMTP | 本模块通用桶／信封图形 | 仅表示对象存储兼容协议和邮件协议，不使用 AWS 或特定邮件供应商品牌 |
| 其他能力回退 | 已有 `lucide-react@1.49.0` 的 CreditCard、HardDrive、Mail、MessageSquare | 沿依赖 ISC 许可，用通用能力图形回退 |

Ant Design 的三个路径与项目锁定的 `@ant-design/icons-svg@4.5.0` 发布内容逐字对应，发行与完整性由根锁文件固定，MIT 声明来自同源 `@ant-design/icons@6.3.2` 的 [LICENSE](https://unpkg.com/@ant-design/icons@6.3.2/LICENSE)。升级来源时应重新核对路径及许可，不能只改出处文字。

以下 MIT 声明随本模块中的 Ant Design 和 LobeHub 内联路径保留；版权分别适用于各自图形，商标权仍归相应权利人：

```text
MIT License

Ant Design 图形：Copyright (c) 2018-present Ant UED, https://xtech.antfin.com/
LobeHub 图形：Copyright (c) 2023 LobeHub

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

验证优先使用公共包类型检查和服务端导读中的原定向用例。浏览器、真实HTTP/数据库和供应商连接需要各宿主的实际环境证据。
