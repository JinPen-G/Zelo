/** 显式安装唯一构件HTTP；不再同时开放绕过扩展版本的第二套写入路径。 */
import { createBusinessHttpModule } from "@rental-os/platform-server/business-components";
import { RECORD_OBJECT } from "./business-definition";
export const createRecordsHttpModule = (options: Parameters<typeof createBusinessHttpModule>[1]) => createBusinessHttpModule(RECORD_OBJECT, options);
