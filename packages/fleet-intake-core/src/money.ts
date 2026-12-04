/** 金额输入是元，业务计算和持久化是整数分；不以浮点乘100或四舍五入吞掉分币。 */
import { integer, invalid } from "./errors";

const MAX_INPUT_CENTS = 1_000_000_000_000n;
const MAX_SAFE = BigInt(Number.MAX_SAFE_INTEGER);

export function exactInteger(value: bigint): number {
  if (value > MAX_SAFE || value < -MAX_SAFE) return invalid("計算結果超出可安全保存的範圍。");
  return Number(value);
}

export function moneyCents(value: unknown): number {
  const fail = () => invalid("請輸入有效的報價金額，最多兩位小數。");
  if (typeof value !== "string" && typeof value !== "number") return fail();
  const text = String(value).trim();
  const match = /^([+-]?)(?:(\d+)(?:\.(\d*))?|\.(\d+))(?:[eE]([+-]?\d+))?$/.exec(text);
  if (!match || text.length > 128) return fail();
  const fraction = match[3] ?? match[4] ?? "";
  let cents = BigInt((match[2] ?? "0") + fraction);
  if (!cents) return 0;
  if (match[1] === "-") return fail();
  const shift = Number(match[5] ?? 0) + 2 - fraction.length;
  // 非零数不可能通过更大的指数；在构造BigInt幂前限界。
  if (!Number.isSafeInteger(shift) || shift > 12 || shift < -128) return fail();
  if (shift >= 0) cents *= 10n ** BigInt(shift);
  else {
    const divisor = 10n ** BigInt(-shift);
    if (cents % divisor) return fail();
    cents /= divisor;
  }
  if (cents > MAX_INPUT_CENTS) return fail();
  return Number(cents);
}

export function wholePrice(cents: unknown, previous?: number): number {
  const amount = integer(cents);
  if (amount % 100 && amount !== previous) return invalid("價格請輸入整數元。");
  return amount;
}

export function multiply(amount: number, quantity: number): number {
  if (!Number.isSafeInteger(amount) || !Number.isSafeInteger(quantity)) return invalid("金額與數量必須為整數。");
  return exactInteger(BigInt(amount) * BigInt(quantity));
}

export function sum(values: readonly number[]): number {
  return exactInteger(values.reduce((total, value) => {
    if (!Number.isSafeInteger(value)) return invalid("金額必須為整數分。");
    return total + BigInt(value);
  }, 0n));
}

export function nullableSum(values: readonly (number | null)[]): number | null {
  return values.some(value => value === null) ? null : sum(values as number[]);
}

export function positiveCount(value: unknown): number {
  // 表单传入字符串；硬体数量由调用方另核严格整数，不能截断小数或接收bool。
  if (typeof value === "string" && /^[+]?\d+$/.test(value.trim())) return integer(Number(value.trim()), 1);
  return integer(value, 1);
}
