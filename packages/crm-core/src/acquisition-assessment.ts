/** 只对冻结画像作可解释匹配；来源值和source_verified都不等于CRM人工确认或可触达许可。 */
import type { CrmAcquisitionAssessment, CrmAcquisitionDefinition, CrmAcquisitionFields } from "./acquisition-contracts";
const normalize = (value: string) => value.normalize("NFKC").trim().toLocaleLowerCase("en-US");
export function assessCrmAcquisitionCandidate(definition: CrmAcquisitionDefinition, fields: CrmAcquisitionFields): CrmAcquisitionAssessment {
  const reasons: CrmAcquisitionAssessment["reasons"] = [], target = definition.target;
  if (!fields.kind || fields.kind.value === "unknown") reasons.push({ field: "kind", reason: "missing" });
  else if (target.kind !== "either" && fields.kind.value !== target.kind) reasons.push({ field: "kind", reason: "outside_target" });
  for (const [field, terms, partial] of [["industry", target.industries, false], ["region", target.regions, false],
    ["size", target.sizes, false], ["demand", target.needTerms, true], ["contactRole", target.contactRoles, true]] as const) {
    if (!terms.length) continue;
    const value = fields[field]?.value;
    if (!value) reasons.push({ field, reason: "missing" });
    else if (!terms.some(term => partial ? normalize(value).includes(normalize(term)) : normalize(value) === normalize(term)))
      reasons.push({ field, reason: "outside_target" });
  }
  const text = [fields.name.value, fields.demand?.value, fields.industry?.value, fields.contactRole?.value].filter(Boolean).join("\n");
  if (target.excludeTerms.some(term => normalize(text).includes(normalize(term)))) reasons.push({ field: "exclusion", reason: "excluded_term" });
  return { match: reasons.some(item => item.reason !== "missing") ? "excluded" : reasons.length ? "incomplete" : "matched", reasons };
}
