/** 单案客户安装表的确定输入规则；链接有效性、当前合约台数和授权必须由服务端先取得。 */
import { integer, invalid } from "./errors";
import { parseDate } from "./contract-period";

export const INSTALL_CHOICES = {
  times: ["平日上午", "平日下午", "假日上午", "假日下午", "新車未進"],
  environments: ["固定停車位", "地下停車場", "停車位有遮蔽物"],
} as const;
export interface InstallationVehicle {
  plate: string; make: string; tonnage: string; site: string;
  times: string[]; estimatedArrival: string; environments: string[];
  driver: string; driverPhone: string; notes: string;
}
export interface InstallationValues {
  vehicles: InstallationVehicle[]; contact: string; contactPhone: string; installer: string; installerPhone: string;
}

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return invalid("請確認安裝資料格式。");
  return value as Record<string, unknown>;
}
function readText(row: Record<string, unknown>, key: string, label: string, limit = 150, required = false): string {
  const value = row[key] ?? "";
  if (typeof value !== "string" || Array.from(value.trim()).length > limit || (required && !value.trim())) {
    return invalid(`請確認「${label}」欄位。`);
  }
  return value.trim();
}
function choices(row: Record<string, unknown>, key: keyof typeof INSTALL_CHOICES): string[] {
  const values = row[key] ?? [], allowed: readonly string[] = INSTALL_CHOICES[key];
  if (!Array.isArray(values) || values.length > allowed.length || values.some(value => typeof value !== "string" || !allowed.includes(value))) {
    return invalid("請確認安裝時段及安裝環境。");
  }
  return [...new Set(values as string[])];
}

export function installationValues(input: unknown, needsVehicleSpecs: boolean, contractedUnits: number): InstallationValues {
  const request = object(input);
  integer(contractedUnits, 1);
  if (!Array.isArray(request.vehicles) || request.vehicles.length !== contractedUnits) {
    return invalid(`請依合約填寫 ${contractedUnits} 台車輛的安裝資料。`);
  }
  const vehicles = request.vehicles.map((value, index) => {
    const row = object(value);
    const field = (key: string, label: string, required = false, limit = 150) => readText(row, key, `第 ${index + 1} 台車的${label}`, limit, required);
    const times = choices(row, "times");
    const estimatedArrival = times.includes("新車未進") ? field("estimatedArrival", "預計到車日期", false, 10) : "";
    if (estimatedArrival) parseDate(estimatedArrival);
    return { plate: field("plate", "車號", true), make: field("make", "廠牌", needsVehicleSpecs),
      tonnage: field("tonnage", "噸數", needsVehicleSpecs), site: field("site", "安裝地點", false, 500),
      times, estimatedArrival, environments: choices(row, "environments"), driver: field("driver", "駕駛姓名"),
      driverPhone: field("driverPhone", "駕駛電話"), notes: field("notes", "備註", false, 1000) };
  });
  return { vehicles, contact: readText(request, "contact", "聯繫窗口"), contactPhone: readText(request, "contactPhone", "聯繫窗口電話"),
    installer: readText(request, "installer", "安裝聯絡人"), installerPhone: readText(request, "installerPhone", "安裝聯絡人電話") };
}
