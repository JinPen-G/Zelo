/** 领域拒绝只携带稳定代码与业务提示；HTTP、当前授权及事务属于宿主。 */
export class FleetIntakeError extends Error {
  constructor(readonly code: "invalid" | "denied" | "conflict" | "not_found" | "unavailable", message: string) {
    super(message);
    this.name = "FleetIntakeError";
  }
}

export function invalid(message: string): never { throw new FleetIntakeError("invalid", message); }

export function integer(value: unknown, minimum = 0): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < minimum) {
    return invalid("請確認報價數量及價格設定。");
  }
  return value;
}

/** 比较仅对当前事务读出的版本；undefined 不能冒充初次写入的 null。 */
export function assertRevision(actual: number | null, expected: unknown): void {
  if (actual !== expected) throw new FleetIntakeError("conflict", "這筆資料已更新，請重新開啟後再試。");
}

export function nextRevision(current: number | null): number {
  return integer((current === null ? 0 : integer(current, 1)) + 1, 1);
}

export function normalizeKey(value: string): string {
  return value.normalize("NFKC").trim().toLowerCase();
}
