/** 显式双Core启动入口；沿Rental原启动配置与唯一生命周期，不读.env或自动迁移。 */
import { bootstrapRentalComposition } from "@rental-os/rental-api/bootstrap";
import { rentalCrmCollaborationModule } from "./rental-collaboration";
import { rentalCrmFederationOptions } from "./rental-collaboration-configuration";

if (require.main === module) {
  const federation = rentalCrmFederationOptions(process.env);
  bootstrapRentalComposition("disabled", lock => rentalCrmCollaborationModule(lock, {
    ...(federation ? { federation } : {})
  })).catch(() => {
    console.error("Rental与CRM协作宿主启动失败；请核固定包、部署锁与已授权运行配置。");
    process.exitCode = 1;
  });
}
