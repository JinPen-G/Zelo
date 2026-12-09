/** 显式选择货主 AI 数据。保留公共会话、原生命周期和同一个数据库池。 */
import { isAbsolute } from "node:path";
import { bootstrapMultimodal } from "./main";
import { multimodalApplicationModule } from "./app.module";
import { selectMultimodalClientAiData } from "./client-ai-data";
import { customerTransportTaskExtension } from "./client-ai-transport-http";

if (require.main === module) {
  if (!isAbsolute(process.env.CORE_DEPLOYMENT_LOCK ?? "")) throw new Error("货主任务宿主须指定固定部署锁的绝对路径");
  void bootstrapMultimodal(async lock => multimodalApplicationModule(lock,
    await selectMultimodalClientAiData(lock, process.env.PLATFORM_AI_DATA_PACKAGE_DIR ?? ""), customerTransportTaskExtension()));
}
