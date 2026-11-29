/** 示例只登记构件的同源HTTP；普通单项、导入和批量都调用同一Core服务与扩展版本校验。 */
import { createBusinessHttpContribution } from "@rental-os/core-contracts/business-components-http";
import { RECORD_OBJECT } from "./business-definition";
export { BUSINESS_HTTP as HTTP } from "@rental-os/core-contracts/business-components-http";
export function createHttpContribution() { return createBusinessHttpContribution(RECORD_OBJECT); }
