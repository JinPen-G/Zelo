/** Browser-safe client: all calls use the supplied signed customer connection and its lifetime. */
import { ClientError, type ClientLifetime } from "@rental-os/platform-client-contracts";
import type { OrdersClientRequest } from "../client";
import { CUSTOMER_TRANSPORT_TASK_PATHS as paths, matchesCustomerTransportTracking, sameCustomerTransportTrackingFocus,
  TransportTaskCreated, TransportTaskCreation, TransportTaskPrepare, TransportTaskPrepared, TransportTaskPreparationReceipt,
  TransportTaskReference, TransportTaskRunObservation, type CustomerTransportTrackingFocus } from "./task-contracts";

export * from "./task-contracts";

export function createCustomerTransportTaskClient(http: OrdersClientRequest) {
  async function request(path: string, body: unknown, life: ClientLifetime) {
    life.assertCurrent();
    const raw = await http.request(path, { method: "post", body }, life);
    life.assertCurrent();
    return raw;
  }
  async function prepare(path: typeof paths.prepare | typeof paths.preparation, operationId: string, orderId: string, life: ClientLifetime,
    revision?: number, tracking?: CustomerTransportTrackingFocus) {
    const body = path === paths.prepare ? TransportTaskPrepare.parse({ operationId, input: { kind: "customer_order", orderId,
      query: { expectedOrderRevision: revision, offset: 0 }, ...(tracking ? { tracking } : {}) } }) : TransportTaskPreparationReceipt.parse({ operationId });
    const result = TransportTaskPrepared.parse(await request(path, body, life));
    if (result.operationId !== operationId || (result.state === "observed") !== Boolean(result.original)
      || result.original && (result.original.orderId !== orderId || revision !== undefined && (result.original.orderRevision !== revision
        || !sameCustomerTransportTrackingFocus(tracking, result.original.tracking))))
      throw new ClientError("unavailable");
    return result;
  }
  async function creation(path: typeof paths.create | typeof paths.creation, inputRef: string, life: ClientLifetime) {
    const result = TransportTaskCreated.parse(await request(path, TransportTaskCreation.parse({ inputRef }), life));
    if (result.creationKey !== `transport-t05:${inputRef}` || (result.state === "observed") !== Boolean(result.task)
      || (result.state === "observed") !== (result.nextAction === "read_original_task")) throw new ClientError("unavailable");
    return result;
  }
  async function observation(path: typeof paths.execute | typeof paths.result, origin: { taskId: string; runId: string; orderId: string;
    orderRevision: number; tracking?: CustomerTransportTrackingFocus }, life: ClientLifetime) {
    const result = TransportTaskRunObservation.parse(await request(path, TransportTaskReference.parse({ taskId: origin.taskId }), life));
    const progress = result.result?.progress;
    if (result.taskId !== origin.taskId || result.runId !== origin.runId
      || result.result && (result.result.status === "succeeded") !== Boolean(progress)
      || progress && (progress.orderId !== origin.orderId || progress.orderRevision !== origin.orderRevision
        || progress.manualEntry.destination.params.id !== origin.orderId
        || !matchesCustomerTransportTracking(origin.orderId, origin.tracking, progress.tracking, progress.page.limit))) throw new ClientError("unavailable");
    return result;
  }
  return Object.freeze({
    prepare: (order: { id: string; revision: number }, operationId: string, life: ClientLifetime, tracking?: CustomerTransportTrackingFocus) =>
      prepare(paths.prepare, operationId, order.id, life, order.revision, tracking),
    readPreparation: (orderId: string, operationId: string, life: ClientLifetime) => prepare(paths.preparation, operationId, orderId, life),
    create: (inputRef: string, life: ClientLifetime) => creation(paths.create, inputRef, life),
    readCreation: (inputRef: string, life: ClientLifetime) => creation(paths.creation, inputRef, life),
    execute: (original: Parameters<typeof observation>[1], life: ClientLifetime) => observation(paths.execute, original, life),
    result: (original: Parameters<typeof observation>[1], life: ClientLifetime) => observation(paths.result, original, life)
  });
}
