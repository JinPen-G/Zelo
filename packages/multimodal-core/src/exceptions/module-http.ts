/** 浏览器与根Guard只消费同源路由声明，不加载Nest、仓储或服务工厂。 */
import { MULTIMODAL_EXCEPTIONS_HTTP } from "./http";
import { EXCEPTION_EXECUTION_HTTP } from "./execution-http";
export const EXCEPTIONS_MODULE_HTTP = { ...MULTIMODAL_EXCEPTIONS_HTTP, ...EXCEPTION_EXECUTION_HTTP } as const;
