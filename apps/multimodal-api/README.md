# 多式联运 API 宿主

薄装配只选择 `@rental-os/multimodal-core`。原公共 API 提供 Auth、Guard、ALS、数据库、账号、租户、Core 授权／成员分配／绑定；行业服务由本 Core 提供。零 Core 的原宿主和其他 Core 不受影响。

先在已授权环境准备原公共数据与本 Core 标准包；[制备入口](src/prepare-deployment.ts)只生成固定部署锁和原 Prisma 迁移组合，不执行迁移。标准包内 `core.manifest.json`、`openapi.json`、迁移和编译资产须与 API 和后台选用的相同固定版本一致。

```sh
npm run build -w @rental-os/multimodal-api
node apps/multimodal-api/dist/prepare-deployment.js <固定底座发行JSON> <已准备Core包目录> <新部署目录>
```

实际启动另行明确授权及环境后，以进程环境提供 `DATABASE_URL`、`AUTH_TOKEN_SECRET`、`CORE_DEPLOYMENT_LOCK`，运行 `npm run start -w @rental-os/multimodal-api`。不读取 `.env`。启动会通过原入口登记本 Core 权限定义，但不会授予角色、执行迁移、创建租户、企业或成员。生命周期沿原示范等待权限登记及在途请求，之后断开唯一数据库池。

接口根路径 `/api/cores/multimodal`；标准 Core 管理及范围接口沿公共宿主。业务页面先通过租户授权→成员分配→绑定，使用显式 `multimodal:*` 权限。停用部署后原操作收据仍按当前身份、原绑定和企业对象权限读取。

当前公共 `PlatformAuthService`／`PlatformAuthGuard`／`PlatformPrincipalAuthority` 只接受 operator，不能作为货主 client 权威。本宿主不伪造货主身份；货主网站接点状态见[官网装配](../multimodal-web/README.md)。AI、支付、短信及真实外部系统未装配。
