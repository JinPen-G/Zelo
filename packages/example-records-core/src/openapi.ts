/** 所有实际路由来自同一构件schema，包装仍沿公共data/requestId信封。 */
import { createBusinessOpenApi } from "@rental-os/core-contracts/business-components-http";
import { RECORD_OBJECT } from "./business-definition";
export function createOpenApi() { return createBusinessOpenApi(RECORD_OBJECT); }
