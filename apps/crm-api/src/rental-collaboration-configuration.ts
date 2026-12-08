/** 两种双Core启动叶共用原联邦选择；只解释调用者传入的进程值，不读取.env或启用外部服务。 */
export interface RentalCrmFederationOptions { publicOrigin: string; localBrowserOrigin?: string }

export function rentalCrmFederationOptions(environment: Readonly<Record<string, string | undefined>>): RentalCrmFederationOptions | undefined {
  const publicOrigin = environment.FEDERATION_PUBLIC_ORIGIN;
  if (!publicOrigin) return undefined;
  // 本机例外仅覆盖原开发浏览器返回地址；提供方出站仍由原HTTPS/DNS规则裁定。
  const localBrowserOrigin = environment.NODE_ENV === "development"
    && publicOrigin === `http://127.0.0.1:${environment.REACT_ADMIN_PORT}` ? publicOrigin : undefined;
  return { publicOrigin, ...(localBrowserOrigin ? { localBrowserOrigin } : {}) };
}
