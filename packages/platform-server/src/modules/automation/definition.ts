/** 同一规则校验/输入解析用于预览与持久发布；条件只读已声明字段，不解释属性路径或代码。 */
import { AutomationRuleDefinitionSchema, type AutomationRuleDefinition, type CoreAutomationRegistry } from "@rental-os/core-contracts/automation";
import { parseCoreEventValues, type CoreEventValue } from "@rental-os/core-contracts/events";
import { automationTriggerSourceKey, type AutomationEventEnvelope, type AutomationEventRegistry } from "@rental-os/core-contracts/platform-events";
import { requestFingerprint } from "@rental-os/platform-contracts/request-fingerprint";
import { parseAutomationSchedule } from "./schedule";

export function validateAutomationDefinition(input: unknown, events: AutomationEventRegistry, actions: CoreAutomationRegistry): AutomationRuleDefinition {
  const rule = AutomationRuleDefinitionSchema.parse(input);
  if (rule.limits.maxBackoffSeconds < rule.limits.backoffSeconds) throw new Error("automation_backoff_invalid");
  const event = rule.trigger.kind !== "schedule" ? events.resolve(automationTriggerSourceKey(rule.trigger)!, rule.trigger.type, rule.trigger.version) : undefined;
  if (rule.trigger.kind !== "schedule" && !event) throw new Error("automation_event_not_registered");
  if (rule.trigger.kind === "platform_event" && rule.action.kind === "core") throw new Error("automation_platform_core_action_unavailable");
  if (rule.trigger.kind === "schedule") {
    rule.trigger.schedule = parseAutomationSchedule(rule.trigger.schedule);
    if (rule.conditions.length) throw new Error("automation_schedule_event_condition_invalid");
  }
  const fields = new Map(event?.fields.map(field => [field.id, field]));
  for (const condition of rule.conditions) {
    const field = fields.get(condition.field);
    if (!field || !field.required) throw new Error("automation_condition_field_unavailable");
    if (condition.operator === "in" ? !Array.isArray(condition.value) : Array.isArray(condition.value))
      throw new Error("automation_condition_value_invalid");
    for (const value of Array.isArray(condition.value) ? condition.value : [condition.value])
      parseCoreEventValues([field], { [field.id]: value });
    if (["lt", "lte", "gt", "gte"].includes(condition.operator) && (field.type !== "number" || condition.value === null))
      throw new Error("automation_condition_order_invalid");
  }
  if (rule.action.kind === "core") {
    const action = actions.resolve(rule.action.coreId, rule.action.id, rule.action.version);
    if (!action) throw new Error("automation_action_not_registered");
    const inputFields = new Map(action.input.map(field => [field.id, field]));
    const bindings = rule.action.input;
    for (const [key, binding] of Object.entries(bindings)) {
      const target = inputFields.get(key);
      if (!target) throw new Error("automation_action_field_invalid");
      if (binding.kind === "literal") parseCoreEventValues([target], { [key]: binding.value });
      else if (!event) throw new Error("automation_schedule_event_binding_invalid");
      else if (binding.kind === "object_id") {
        if (target.type !== "text" || (target.maxLength ?? 2000) < 191 || target.choices)
          throw new Error("automation_object_binding_type_invalid");
      } else {
        const source = fields.get(binding.field);
        if (!source || !source.required || source.type !== target.type || source.nullable && !target.nullable
          || source.type === "text" && (source.maxLength ?? 2000) > (target.maxLength ?? 2000)
          || target.choices && (!source.choices || source.choices.some(value => !target.choices!.includes(value))))
          throw new Error("automation_action_binding_invalid");
      }
    }
    if (action.input.some(field => field.required && !Object.hasOwn(bindings, field.id)))
      throw new Error("automation_action_input_required");
  }
  if (JSON.stringify(rule).length > 16000) throw new Error("automation_rule_too_large");
  return rule;
}

export function automationDefinitionHash(rule: AutomationRuleDefinition): string {
  return requestFingerprint(rule);
}

export function automationConditionsMatch(rule: AutomationRuleDefinition, event: AutomationEventEnvelope | null): boolean {
  return rule.conditions.every(condition => {
    if (!event || !Object.hasOwn(event.payload, condition.field)) return false;
    const actual = event.payload[condition.field], expected = condition.value;
    if (condition.operator === "in") return Array.isArray(expected) && expected.includes(actual);
    if (Array.isArray(expected)) return false;
    if (condition.operator === "eq") return actual === expected;
    if (condition.operator === "ne") return actual !== expected;
    if (typeof actual !== "number" || typeof expected !== "number") return false;
    return condition.operator === "lt" ? actual < expected : condition.operator === "lte" ? actual <= expected
      : condition.operator === "gt" ? actual > expected : actual >= expected;
  });
}

export function automationActionInput(rule: AutomationRuleDefinition, event: AutomationEventEnvelope | null,
  actions: CoreAutomationRegistry): Record<string, CoreEventValue> {
  if (rule.action.kind !== "core") return {};
  const definition = actions.resolve(rule.action.coreId, rule.action.id, rule.action.version);
  if (!definition) throw new Error("automation_action_not_registered");
  const result: Record<string, CoreEventValue> = {};
  for (const [key, binding] of Object.entries(rule.action.input)) {
    if (binding.kind === "literal") result[key] = binding.value;
    else if (!event) throw new Error("automation_event_input_missing");
    else if (binding.kind === "object_id") result[key] = event.object.objectId;
    else if (Object.hasOwn(event.payload, binding.field)) result[key] = event.payload[binding.field];
    else throw new Error("automation_event_field_missing");
  }
  return parseCoreEventValues(definition.input, result);
}
