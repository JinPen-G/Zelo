/** 工单原结果的脱敏诊断参加者；只记录当前已受权原状态，不接执行、模型或账写入。
 * 关联值来自05正式采样器，客户端只给原Task定位，不能用关联值授予读取权。
 */
import type { Prisma, PrismaClient } from '@prisma/client';
import { PlatformDiagnosticRecorder, readAuthorizedObjectDiagnostics } from '@rental-os/platform-server/diagnostics';
import type { AiTaskTransactionBoundary } from '@rental-os/ai-native-server/task-transactions';
import { requestFingerprint as hash } from '@rental-os/platform-contracts/request-fingerprint';
import type { DiagnosticObjectSnapshot } from '@rental-os/platform-contracts/diagnostics';
import { aiTaskAccessFromContext } from '@rental-os/ai-native-server/task-observation';
import { TICKETS_AI_TASK_RESPONSES } from '@rental-os/example-tickets-core/ai-http';
import { TicketsAiSceneError, TICKETS_AI_TRANSACTION, type TicketsAiAuthority, type TicketsBoundAuthority } from './tickets-authority.mjs';
import type { createTicketsAiResultReaders } from './tickets-results.mjs';

type Tx = Prisma.TransactionClient;
export const TICKETS_AI_DIAGNOSTIC_OPERATIONS = Object.freeze(['example-tickets.task.original']);
export async function readTicketsAiDiagnostics(input: { db: PrismaClient; scene: TicketsAiAuthority; bound: TicketsBoundAuthority;
  transactions: AiTaskTransactionBoundary<Tx>; recorder: PlatformDiagnosticRecorder;
  results: ReturnType<typeof createTicketsAiResultReaders> }, taskId: string): Promise<DiagnosticObjectSnapshot> {
  const { db, scene, bound, transactions, recorder, results } = input;
  const original = TICKETS_AI_TASK_RESPONSES.result.parse(await results.read({ taskId }));
  return readAuthorizedObjectDiagnostics(recorder, { withAccess: read =>
    transactions.withAiTaskTransactionAuthority(bound.transaction, () => db.$transaction(tx =>
      transactions.withAiTaskTransaction(tx, { kind: 'task_control', taskId }, async () => {
        const verify = async () => {
          const context = await bound.readActionOn(tx, taskId, 'read_step_terminal'), task = await scene.task(tx, context, taskId);
          const source = await scene.source(tx, task.who, task.row.inputRef!);
          if (task.row.revision !== original.taskRevision || task.row.status.toLowerCase() !== original.taskStatus
            || source.row.contentHash !== task.row.inputHash || source.binding.original.command.ticketId !== original.ticketId)
            throw new TicketsAiSceneError('basis_changed');
          await scene.tickets.withTransaction(tx, service => service.get(task.who.principal, original.ticketId),
            { principal: task.who.principal, permission: 'read', readOnly: true });
          const delivery = await bound.readActionOn(tx, taskId, 'read_step_terminal');
          if (aiTaskAccessFromContext(delivery, taskId, scene.clock()).bindingKey !== task.who.binding)
            throw new TicketsAiSceneError('permission_denied');
          return task;
        };
        const before = await verify(), reference = { kind: 'ai_task' as const, tenantId: before.who.principal.tenantId, id: before.row.id };
        // 这是原状态的当前观察，耗时/等待/数量没有可靠来源时保持null；不冒充执行轨迹或全账。
        recorder.observe(reference, { operation: 'example-tickets.task.original', observedAt: scene.clock().toISOString(), durationMs: null,
          state: original.taskReconciliationRequired ? 'unknown' : original.taskStatus === 'succeeded' ? 'succeeded'
            : original.taskStatus === 'failed' || original.taskStatus === 'cancelled' ? 'failed' : 'pending',
          error: original.taskReconciliationRequired ? 'unknown' : original.taskStatus === 'cancelled' ? 'cancelled' : 'none',
          slow: false, count: null, countCoverage: 'not_observed', oldestAgeMs: null });
        return read({ references: [reference], revalidate: async () => {
          const after = await verify();
          if (hash(after.row) !== hash(before.row) || after.who.binding !== before.who.binding) throw new TicketsAiSceneError('basis_changed');
        } });
      }), TICKETS_AI_TRANSACTION)) }, 20);
}
