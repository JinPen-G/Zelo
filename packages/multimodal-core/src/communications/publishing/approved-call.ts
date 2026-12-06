/** 原通知事务工厂的进程内身份围栏；不保存授权或批准，不替代C05的当前复权及Native提交。 */
import { requestFingerprint } from "@rental-os/platform-contracts/request-fingerprint";
import { MultimodalError } from "../../contracts";
import { SendNotification } from "./contracts";
import type { PublishingApprovedCall } from "./ports";

type Material = Pick<PublishingApprovedCall, "context" | "proposal" | "command">;
type Registered = { material: Material; fingerprint: string; inTransaction: PublishingApprovedCall["inTransaction"] };
const registered = new WeakMap<PublishingApprovedCall, Registered>();
const copy = (value: Material): Material => ({ context: structuredClone(value.context), proposal: structuredClone(value.proposal), command: SendNotification.parse(value.command) });
const denied = (): never => { throw new MultimodalError("denied", "须使用原通知事务工厂返回的批准调用，不能自拼、复制或替换批准材料及回调"); };

/** 仅供本域原Mysql事务工厂登记；不从公共barrel导出登记能力。 */
export function registerPublishingApprovedCall(material: Material, inTransaction: PublishingApprovedCall["inTransaction"]): PublishingApprovedCall {
  const original = copy(material), call = { ...copy(original), inTransaction };
  registered.set(call, { material: original, fingerprint: requestFingerprint(original), inTransaction });
  return call;
}

/** 原服务在进入写事务前核工厂身份，私有材料另作副本，等待期间不能被调用方改写。 */
export function readRegisteredPublishingApprovedCall(input: PublishingApprovedCall): PublishingApprovedCall {
  const original = input && registered.get(input);
  if (!original || input.inTransaction !== original.inTransaction) return denied();
  try { if (requestFingerprint(copy(input)) !== original.fingerprint) return denied(); }
  catch { return denied(); }
  return { ...copy(original.material), inTransaction: original.inTransaction };
}
