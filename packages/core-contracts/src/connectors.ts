/** 连接器静态声明与发现合同；配置仍属于原集成目录，动作仍属于消息/文件/支付的原权威。 */
import { z } from "zod";
import { CoreEventNameSchema } from "./events";
export const CONNECTOR_FORMAT = "zelo-connector-1" as const;
export const ConnectorDeclarationSchema = z.object({ format: z.literal(CONNECTOR_FORMAT), id: CoreEventNameSchema,
  version: z.number().int().positive().max(65535), title: z.string().min(1).max(100),
  capability: z.enum(["email", "sms", "file", "payment"]), provider: z.string().min(1).max(80).regex(/^[a-z][a-z0-9_]*$/),
  configurationAuthority: z.literal("tenant-integration-v1"),
  operations: z.array(z.enum(["message_send", "message_result", "file_upload", "file_read", "file_result", "payment", "payment_result"])).min(1).max(7),
  transport: z.enum(["smtp_tls", "https"]), resultAuthority: z.enum(["original_notification", "original_file", "original_payment"]),
  check: z.object({ kind: z.literal("original_connection_test"), cooldownSeconds: z.literal(30), sendsBusinessData: z.literal(false) }).strict(),
  unknown: z.literal("read_original_result_no_automatic_resend")
}).strict();
export type ConnectorDeclaration = z.infer<typeof ConnectorDeclarationSchema>;
export const CONNECTOR_ERROR_CODES = ["configuration_missing", "runtime_unavailable", "access_denied", "rate_limited", "connection_failed", "result_unknown"] as const;
export type ConnectorErrorCode = typeof CONNECTOR_ERROR_CODES[number];
