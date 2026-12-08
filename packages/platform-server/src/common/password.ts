/** 共享密码派生与校验。持久摘要也须核格式；不能按损坏摘要的长度降低派生或比较强度。 */
import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

const KEY_LENGTH = 64;

export function hashPassword(password: string) {
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(password, salt, KEY_LENGTH).toString("hex");
  return `scrypt$${salt}$${hash}`;
}

export function verifyPassword(passwordHash: string, password: string) {
  // Buffer.from(hex)会吞掉非法后缀或产生空Buffer，先严格核对原生成格式与固定64字节摘要。
  if (typeof passwordHash !== "string" || passwordHash.length !== 168 || typeof password !== "string") return false;
  const encoded = /^scrypt\$([a-fA-F0-9]{32})\$([a-fA-F0-9]{128})$/u.exec(passwordHash);
  if (!encoded) return false;
  const [, salt, expectedHex] = encoded;
  const expected = Buffer.from(expectedHex, "hex");
  const actual = scryptSync(password, salt, KEY_LENGTH);
  return timingSafeEqual(expected, actual);
}

export function generateTemporaryPassword() {
  return `R!${randomBytes(9).toString("base64url")}8a`;
}

export function hashOpaqueToken(token: string) {
  return scryptSync(token, "rental-os-refresh-token", 32).toString("hex");
}
