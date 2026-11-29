/** 双方对象的当前授权组合；没有参加者或字段权威即不可用，不从映射历史推导读权。 */
import { ForbiddenException, ServiceUnavailableException } from "@nestjs/common";
import { coreObjectKey } from "@rental-os/core-contracts";
import { CoreEventValueSchema } from "@rental-os/core-contracts/events";
import { CollaborationReferenceSchema, type CollaborationDefinition, type CollaborationObjectObservation,
  type CollaborationObjectParticipant, type CollaborationObjectRequest, type CollaborationReference } from "@rental-os/core-contracts/collaboration";
import type { AutomationActor, AutomationObservationPurpose } from "@rental-os/core-contracts/automation";

export class CollaborationObjects<Tx> {
  private readonly participants: ReadonlyMap<string, CollaborationObjectParticipant<Tx>>;
  constructor(participants: readonly CollaborationObjectParticipant<Tx>[]) {
    const values = new Map<string, CollaborationObjectParticipant<Tx>>();
    for (const participant of participants) {
      const key = JSON.stringify([participant.coreId, participant.implementationVersion, participant.objectType]);
      if (values.has(key) || typeof participant.withObject !== "function") throw new Error("collaboration_participant_invalid");
      values.set(key, participant);
    }
    this.participants = values;
  }
  withObject<T>(transaction: Tx, definition: CollaborationDefinition["source"], request: CollaborationObjectRequest,
    work: (observation: CollaborationObjectObservation) => Promise<T>): Promise<T> {
    const reference = CollaborationReferenceSchema.parse(request.reference);
    if (reference.tenantId !== request.actor.tenantId || request.actor.audience !== "operator"
      || reference.coreId !== definition.coreId || reference.objectType !== definition.objectType
      || reference.container?.type !== definition.containerType
      || request.purpose === "original_receipt" && request.intent !== "read"
      || new Set(request.fields).size !== request.fields.length || request.fields.some(field => !definition.fields.includes(field)))
      throw new ForbiddenException("跨Core对象范围或字段用途不符合当前声明");
    const participant = this.participants.get(JSON.stringify([definition.coreId, definition.implementationVersion, definition.objectType]));
    if (!participant) throw new ServiceUnavailableException("当前Core对象版本没有受权参加者");
    return participant.withObject(transaction, { ...request, reference }, async observation => {
      const observed = CollaborationReferenceSchema.parse(observation.reference);
      if (coreObjectKey(observed) !== coreObjectKey(reference) || request.intent !== "read" && observed.revision !== reference.revision
        || !observation.fields || typeof observation.fields !== "object" || Array.isArray(observation.fields)
        || Object.keys(observation.fields).length !== request.fields.length
        || request.fields.some(field => !Object.hasOwn(observation.fields, field)))
        throw new ForbiddenException("Core对象或字段投影与本次授权请求不一致");
      const fields = Object.fromEntries(request.fields.map(field => [field, CoreEventValueSchema.parse(observation.fields[field])]));
      return work({ reference: observed, fields });
    });
  }
  withPair<T>(transaction: Tx, definition: CollaborationDefinition, actor: AutomationActor,
    references: { source: CollaborationReference; target: CollaborationReference },
    purpose: AutomationObservationPurpose, intent: CollaborationObjectRequest["intent"],
    work: (observations: { source: CollaborationObjectObservation; target: CollaborationObjectObservation }) => Promise<T>,
    fields: boolean = false): Promise<T> {
    const observe = (side: "source" | "target", next: (value: CollaborationObjectObservation) => Promise<T>) =>
      this.withObject(transaction, definition[side], { actor, reference: references[side], purpose, intent,
        fields: fields ? definition[side].fields : [] }, next);
    // 两个Core的锁顺序固定；外层同一主体/租户锁沿原管理或自动化委托取得。
    return definition.source.coreId < definition.target.coreId
      ? observe("source", source => observe("target", target => work({ source, target })))
      : observe("target", target => observe("source", source => work({ source, target })));
  }
}
