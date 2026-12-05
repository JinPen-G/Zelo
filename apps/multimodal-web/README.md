# 多式联运官网接点

这是独立多式联运货主网站的源码装配入口，不改名或复用 Rental 的业务网站。[正式客户端装配](src/application.tsx)已组合[运输客户贡献](src/transport/index.ts)，提供本人需求草稿、提交／撤回、报价接受、签署凭证和服务回执入口；实际client会话尚未贯通，不能据源码登记判定官网已经运行。

`createMultimodalWebsite` 必须得到真实 `ClientSessionPort`、`ClientAccessPort`、原操作定位存储和本 Core 的 client 业务贡献，再通过原 `createClientRuntime`／`createClientView`／`CustomerWebsite` 工作。它不创建登录、token 存储、QueryClient 或业务规则，不提供恒真／模拟身份适配。

`createMultimodalCustomerContribution`消费`@rental-os/multimodal-core/client-orders`及`/client-bookings`正式出口，组合[班期申请贡献](src/transport/bookings.ts)，HTTP由宿主按当前会话及Core范围提供。客户动作和后台共用原订单、预订服务；失应答沿公共ClientOperations保留原键，只读取客户专用原收据。公开班期入口携准确班期ID和版本，申请、企业可供量提议、客户接受与外部确认分别记录。周期及多行需求等余项仍按原业务范围继续实现。

当前固定底座 `2420a25d730022b18e8e3eacd5df4755eb200bb9` 的公共 `PlatformAuthService.resolveAccessContext`、`PlatformAuthGuard`、`PlatformPrincipalAuthority.current` 都只接受 operator。货主接通仍缺正式 client 会话签发／撤销／刷新，以及同事务 client 主体和本 Core 客户成员关系投影的宿主接点。普通后台企业管理员不能充当货主，也不能为了接通而取得管理权限。

取得这些正式接点后，由同一多式联运服务提供客户自己的页面、动作和原收据；在此组合已登记的业务贡献。官网公共内容、客户功能和 Agent 各按原任务推进，当前不会以空白页面或模拟账号表示完成。
