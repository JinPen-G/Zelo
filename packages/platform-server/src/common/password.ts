/** 共享密码派生与校验。持久摘要也须核格式；不能按损坏摘要的长度降低派生或比较强度。 */
import { randomBytes, scrypt, scryptSync, timingSafeEqual } from "node:crypto";
import { ServiceUnavailableException } from "@nestjs/common";
import { performance } from "node:perf_hooks";

const KEY_LENGTH = 64;
const SCRYPT_OPTIONS = { N: 16384, r: 8, p: 1, maxmem: 32 * 1024 * 1024 } as const;
const ACTIVE_LIMIT = 2, QUEUE_LIMIT = 32, QUEUE_WAIT_MS = 2000;
let activeDerivations = 0;
const pendingDerivations: Array<{ start: () => void; timer: ReturnType<typeof setTimeout>; deadline: number; reject: () => void }> = [];
const busy = () => new ServiceUnavailableException("认证计算繁忙，请稍后重试");

/** 限制提交到共享libuv池的计算与等待者；排队超时没有开始派生，更没有业务写入。
 * 已开始的计算须等真实callback才释放容量，不以请求断线或计时器冒充计算完成。 */
function deriveAsync(value: string, salt: string, length: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const release = () => {
      activeDerivations--;
      let next;
      while ((next = pendingDerivations.shift())) {
        clearTimeout(next.timer);
        if (performance.now() >= next.deadline) { next.reject(); continue; }
        next.start(); break;
      }
    };
    const start = () => {
      activeDerivations++;
      try {
        scrypt(value, salt, length, SCRYPT_OPTIONS, (error, key) => {
          release();
          if (error) reject(error); else resolve(key);
        });
      } catch (error) { release(); reject(error); }
    };
    if (activeDerivations < ACTIVE_LIMIT) { start(); return; }
    if (pendingDerivations.length >= QUEUE_LIMIT) { reject(busy()); return; }
    const pending = { start, deadline: performance.now() + QUEUE_WAIT_MS, reject: () => reject(busy()), timer: setTimeout(() => {
      const index = pendingDerivations.indexOf(pending);
      if (index !== -1) { pendingDerivations.splice(index, 1); reject(busy()); }
    }, QUEUE_WAIT_MS) };
    pendingDerivations.push(pending);
  });
}

function passwordParts(passwordHash: string, password: string) {
  // Buffer.from(hex)会吞掉非法后缀或产生空Buffer，先严格核对原生成格式与固定64字节摘要。
  if (typeof passwordHash !== "string" || passwordHash.length !== 168 || typeof password !== "string") return null;
  return /^scrypt\$([a-fA-F0-9]{32})\$([a-fA-F0-9]{128})$/u.exec(passwordHash);
}

export function hashPassword(password: string) {
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(password, salt, KEY_LENGTH, SCRYPT_OPTIONS).toString("hex");
  return `scrypt$${salt}$${hash}`;
}

export function verifyPassword(passwordHash: string, password: string) {
  const encoded = passwordParts(passwordHash, password);
  if (!encoded) return false;
  const [, salt, expectedHex] = encoded;
  const expected = Buffer.from(expectedHex, "hex");
  const actual = scryptSync(password, salt, KEY_LENGTH, SCRYPT_OPTIONS);
  return timingSafeEqual(expected, actual);
}

export async function hashPasswordAsync(password: string): Promise<string> {
  const salt = randomBytes(16).toString("hex");
  const hash = await deriveAsync(password, salt, KEY_LENGTH);
  return `scrypt$${salt}$${hash.toString("hex")}`;
}

export async function verifyPasswordAsync(passwordHash: string, password: string): Promise<boolean> {
  const encoded = passwordParts(passwordHash, password);
  if (!encoded) return false;
  const actual = await deriveAsync(password, encoded[1], KEY_LENGTH);
  return timingSafeEqual(Buffer.from(encoded[2], "hex"), actual);
}

export function generateTemporaryPassword() {
  return `R!${randomBytes(9).toString("base64url")}8a`;
}

export function hashOpaqueToken(token: string) {
  return scryptSync(token, "rental-os-refresh-token", 32, SCRYPT_OPTIONS).toString("hex");
}

export async function hashOpaqueTokenAsync(token: string): Promise<string> {
  return (await deriveAsync(token, "rental-os-refresh-token", 32)).toString("hex");
}
