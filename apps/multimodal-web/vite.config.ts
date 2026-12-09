/** 沿原客户Web模板构建；不读.env、不创建会话或启动API，租户与代理仅由受信宿主配置。 */
import { defineConfig } from "vite";

export default defineConfig(() => {
  const tenant = process.env.MULTIMODAL_WEB_TENANT_CODE;
  if (!tenant || !/^[a-zA-Z0-9_-]{1,100}$/u.test(tenant)) throw new Error("须显式配置货主站租户MULTIMODAL_WEB_TENANT_CODE");
  const transportTasks = process.env.MULTIMODAL_WEB_TRANSPORT_TASKS;
  if (transportTasks !== undefined && transportTasks !== "0" && transportTasks !== "1")
    throw new Error("MULTIMODAL_WEB_TRANSPORT_TASKS 须为 0 或 1");
  return { envDir: false as const, envPrefix: [], define: { MULTIMODAL_WEBSITE_TENANT: JSON.stringify(tenant.toLowerCase()),
    MULTIMODAL_WEBSITE_TRANSPORT_TASKS: transportTasks === "1" ? "true" : "false" },
    optimizeDeps: { include: ["@rental-os/platform-client-contracts", "@rental-os/platform-contracts/client-session",
      "@rental-os/multimodal-core/client-communications", "@rental-os/multimodal-core/client-publishing", "@rental-os/multimodal-core/client-portal", "@rental-os/multimodal-core/portal-contracts", "@rental-os/multimodal-core/client-profile", "@rental-os/multimodal-core/client-tracking", "@rental-os/multimodal-core/client-orders", "@rental-os/multimodal-core/client-bookings", "@rental-os/multimodal-core/client-exceptions", "@rental-os/multimodal-core/client-customer",
      "@rental-os/multimodal-core/client-settlements", "@rental-os/multimodal-core/client-benefits", "@rental-os/multimodal-core/client-invoices",
      ...(transportTasks === "1" ? ["@rental-os/multimodal-core/client-transport-task"] : [])] },
    server: { host: "127.0.0.1", port: 5189, strictPort: true,
      ...(process.env.API_PROXY_TARGET ? { proxy: { "/api": { target: process.env.API_PROXY_TARGET, changeOrigin: true } } } : {}) } };
});
