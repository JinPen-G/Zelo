/** 方案、报价和原操作回执。请求不携带授权；同一execution负责当前平台权威、事务复权与提交。 */
import { createHash, randomUUID } from "node:crypto";
import type { CorePrincipal } from "@rental-os/core-contracts";
import { CloneQuoteSchema, IdSchema, OperationIdSchema, PageQuerySchema, PlanCodeSchema, QuoteNumberSchema,
  ReserveQuoteSchema, ReviewQuoteSchema, SaveCustomerSchema, SaveMemberSchema, SavePlanSchema, SaveQuoteSchema,
  SaveRegionSchema, SaveTargetsSchema, TargetYearSchema } from "./contracts";
import { assertRevision, FleetIntakeError, nextRevision, normalizeKey } from "./errors";
import type { FleetAccess, FleetExecution, FleetPermission, FleetRepository, FleetResult, FleetStoredReceipt } from "./ports";
import { savePlan } from "./plans";
import { cloneQuoteDraft, quotePlanSnapshot, reviewQuote, saveQuoteDraft, signedQuoteSnapshot, type QuoteRecord } from "./quotes";
import { customerRecord, regionRecord, targetsRecord } from "./registry";
import { DeliverQuoteSchema, assertQuoteDelivery, assertQuoteDeliveryOwner, deliverQuote } from "./delivery";
import { ContractSourceQuerySchema, contractWordSnapshot } from "./word-contracts";
import { EquipmentQuerySchema, SaveEquipmentSchema, saveEquipmentRecord, resolveEquipmentSelection } from "./equipment";
import { fleetGroupIdentity, fleetGroupRecord, importedFleetGroups, ImportFleetGroupsSchema, nextFleetGroupValue,
  ReleaseFleetGroupSchema, ReserveFleetGroupSchema } from "./groups";
import { ChangeVehicleCidSchema, changeCidAssignment, cidKey, ImportVehicleCidsSchema, vehicleCidRecord } from "./cids";
import { intakeCaseProjection, intakeDetails, intakeGroup, recordIntake, SaveIntakeSchema } from "./intake";
import { BindBlankCardsSchema, ChangeSimSchema, ImportBlankCardsSchema, ImportCarrierSnapshotSchema, RecordActivationSchema,
  releaseSimRecord, replaceableSim, requireReadyCarrier, saveSimRecord, simCarrierCheck, SimRecordSchema, type SimRecord } from "./sims";
import { parseDate } from "./contract-period";

const actions = { save_plan: "plan:manage", reserve_quote: "quote:write", save_quote: "quote:write",
  clone_quote: "quote:write", review_quote: "quote:review", save_customer: "customer:manage",
  save_region: "region:manage", save_member: "member:manage", save_targets: "targets:manage", deliver_quote: "quote:deliver",
  save_equipment: "equipment:manage", import_groups: "group:import", reserve_group: "group:reserve", release_group: "group:reserve",
  import_cids: "cid:manage", change_cid: "cid:manage", record_intake: "intake:write", change_sim: "sim:manage",
  record_activation: "activation:write", import_blank_cards: "sim:manage", bind_blank_cards: "sim:manage",
  import_carrier_snapshot: "sim:manage"
} as const satisfies Record<string, FleetPermission>;
type Action = keyof typeof actions;
export function canReadQuote(record: QuoteRecord, access: FleetAccess): boolean {
  // 已签回/开通对象的业助与开通角色由各自履约读口供给；不能因有Core菜单就可读所有报价。
  return access.profile.canViewAllQuotes || record.salesId === access.actor.memberId
    || access.actor.role === "approver" && record.status === "pending" && record.reviewerIds[0] === access.actor.memberId;
}
function visible(record: QuoteRecord | null, access: FleetAccess): QuoteRecord {
  if (!record || !canReadQuote(record, access)) throw new FleetIntakeError("not_found", "找不到報價單。");
  return record;
}
function resultOfQuote(record: QuoteRecord): FleetResult {
  return { kind: "quote", number: record.number, revision: record.revision, version: record.version, status: record.status };
}
function assertGroupCase(record: QuoteRecord | null, access: FleetAccess, expected: number): QuoteRecord {
  if (access.actor.role !== "assistant") throw new FleetIntakeError("denied", "只有業助可處理案件群組。");
  if (!record?.delivery?.signedContract) throw new FleetIntakeError("not_found", "找不到已簽回的案件。");
  assertRevision(record.revision, expected);
  if (Object.hasOwn(record.delivery, "activation")) throw new FleetIntakeError("conflict", "帳號已開通，群組已鎖定。");
  return record;
}
function localDate(date: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Taipei", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date);
  return ["year", "month", "day"].map(key => parts.find(part => part.type === key)!.value).join("-");
}

export class FleetIntakeService {
  constructor(private readonly execution: FleetExecution, private readonly clock: () => Date = () => new Date()) {
    if (typeof execution?.run !== "function") throw new Error("fleet_intake_execution_unavailable");
  }

  listEquipment(principal: CorePrincipal, input: unknown = {}) {
    const query = EquipmentQuerySchema.parse(input);
    return this.run(principal, "equipment:read", false, async (store, access) => {
      const availableOnly = access.actor.role === "assistant";
      if (!availableOnly && !["admin", "pm"].includes(access.actor.role))
        throw new FleetIntakeError("denied", "此帳號無法查看品項管理。");
      const page = await store.equipment(query, availableOnly);
      if (!availableOnly) return page;
      if (page.rows.some(item => item.status !== "銷售中")) throw new Error("fleet_equipment_projection_mismatch");
      return { total: page.total, rows: page.rows.map(({ id, kind, code, name }) => ({ id, kind, code, name })) };
    });
  }

  saveEquipment(principal: CorePrincipal, input: unknown) {
    const parsed = SaveEquipmentSchema.parse(input);
    return this.change(principal, "save_equipment", parsed, async (store, access, now) => {
      if (!["admin", "pm"].includes(access.actor.role)) throw new FleetIntakeError("denied", "需要品項管理權限。");
      const previous = parsed.id ? await store.equipmentItem(parsed.id) : null;
      if (parsed.id && !previous) throw new FleetIntakeError("not_found", "找不到品項。");
      const record = saveEquipmentRecord(parsed.record, parsed.id ?? randomUUID(), previous, parsed.expected, now);
      await store.putEquipment(record, parsed.expected);
      return { kind: "equipment", id: record.id, revision: record.revision };
    });
  }

  listGroups(principal: CorePrincipal, input: unknown = {}) {
    const query = PageQuerySchema.parse(input);
    return this.run(principal, "group:read", false, async store => {
      const page = await store.groups(query);
      return { total: page.total, rows: page.rows.map(({ reservedFor: _reservedFor, reservationId: _reservationId, ...group }) => group) };
    });
  }

  getReservedGroup(principal: CorePrincipal, input: unknown) {
    const parsed = ContractSourceQuerySchema.parse(input);
    return this.run(principal, "group:reserve", false, async (store, access) => {
      const quote = assertGroupCase(await store.quote(parsed.number), access, parsed.expected);
      return store.reservedGroup(quote.number);
    });
  }

  importGroups(principal: CorePrincipal, input: unknown) {
    const parsed = ImportFleetGroupsSchema.parse(input);
    return this.change(principal, "import_groups", parsed, async store => {
      const groups = importedFleetGroups(parsed.rows);
      for (const [index, group] of groups.entries()) {
        if (await store.group(group.groupKey)) throw new FleetIntakeError("conflict", `Excel 第 ${parsed.rows[index].line} 列的群組「${group.groupName}」已存在。`);
      }
      for (const group of groups) await store.putGroup(group, null);
      return { kind: "group_import", count: groups.length };
    });
  }

  reserveGroup(principal: CorePrincipal, input: unknown) {
    const parsed = ReserveFleetGroupSchema.parse(input);
    return this.change(principal, "reserve_group", parsed, async (store, access) => {
      const quote = assertGroupCase(await store.quote(parsed.number), access, parsed.expected);
      const previous = await store.reservedGroup(quote.number);
      const submitted = quote.delivery?.orderNumbers?.caseType === "首購";
      if (previous) {
        if (previous.groupType !== parsed.groupType) throw new FleetIntakeError("conflict", `此案件已有首購群組「${previous.groupName}」。`);
        if (!submitted && parsed.groupPosition !== previous.groupPosition) {
          const group = { ...previous, groupPosition: parsed.groupPosition, revision: nextRevision(previous.revision) };
          await store.putGroup(group, previous.revision);
          return { kind: "group", number: quote.number, groupKey: group.groupKey, revision: group.revision, released: false };
        }
        return { kind: "group", number: quote.number, groupKey: previous.groupKey, revision: previous.revision, released: false };
      }
      if (submitted) throw new FleetIntakeError("conflict", "此案件已登錄，請沿用原群組。");
      const groupValue = parsed.groupType === "其它" ? parsed.groupValue
        : nextFleetGroupValue(await store.lastGroupValue(parsed.groupType));
      if (!groupValue) throw new FleetIntakeError("invalid", "請填寫群組名稱。");
      const group = fleetGroupRecord({ groupType: parsed.groupType, groupValue, groupPosition: parsed.groupPosition,
        customer: quote.snapshot.values.customer, sales: quote.snapshot.sales.name, reservedFor: quote.number, reservationId: randomUUID(), revision: 1 });
      if (await store.group(group.groupKey)) throw new FleetIntakeError("conflict", "此群組已存在，請使用其他群組名稱。");
      await store.putGroup(group, null);
      return { kind: "group", number: quote.number, groupKey: group.groupKey, revision: group.revision, released: false };
    });
  }

  releaseGroup(principal: CorePrincipal, input: unknown) {
    const parsed = ReleaseFleetGroupSchema.parse(input);
    return this.change(principal, "release_group", parsed, async (store, access) => {
      const quote = assertGroupCase(await store.quote(parsed.number), access, parsed.expected);
      const group = await store.reservedGroup(quote.number);
      if (!group) throw new FleetIntakeError("not_found", "找不到此案件預留的群組。");
      if (group.reservationId !== parsed.reservationId) throw new FleetIntakeError("conflict", "群組預留已變更，請重新讀取。");
      const order = quote.delivery?.orderNumbers;
      if (order?.caseType === "首購" || order?.groupName && normalizeKey(order.groupName) === normalizeKey(group.groupName))
        throw new FleetIntakeError("conflict", "群組已用於進件，無法釋放。");
      assertRevision(group.revision, parsed.groupRevision);
      await store.deleteGroupReservation(group);
      return { kind: "group", number: quote.number, groupKey: group.groupKey, revision: group.revision, released: true };
    });
  }

  listCids(principal: CorePrincipal, input: unknown = {}) {
    const query = PageQuerySchema.parse(input);
    return this.run(principal, "cid:read", false, store => store.cids(query));
  }

  listCidModels(principal: CorePrincipal, input: unknown = {}) {
    const query = PageQuerySchema.parse(input);
    return this.run(principal, "cid:read", false, async store => {
      const page = await store.equipment({ ...query, kind: "device" }, false);
      return { total: page.total, rows: page.rows.map(({ id, name, code }) => ({ id, name, code })) };
    });
  }

  importCids(principal: CorePrincipal, input: unknown) {
    const parsed = ImportVehicleCidsSchema.parse(input);
    return this.change(principal, "import_cids", parsed, async store => {
      const model = await store.equipmentItem(parsed.modelId);
      if (!model || model.kind !== "device") throw new FleetIntakeError("invalid", "請先選擇車機型號，再匯入 CID。");
      const keys = new Set<string>();
      const rows = parsed.rows.map(row => {
        const key = cidKey(row.cid);
        if (keys.has(key)) throw new FleetIntakeError("conflict", `Excel 第 ${row.line} 列的 CID「${row.cid}」重複。`);
        keys.add(key);
        return vehicleCidRecord({ cidKey: key, cid: row.cid, modelId: model.id, model: model.name,
          groupName: null, customer: null, assignedAt: null, caseNumber: null, revision: 1 });
      });
      for (const [i, cid] of rows.entries()) {
        if (await store.cid(cid.cidKey)) throw new FleetIntakeError("conflict", `Excel 第 ${parsed.rows[i].line} 列的 CID「${cid.cid}」已存在。`);
      }
      for (const cid of rows) await store.putCid(cid, null);
      return { kind: "cid_import", count: rows.length };
    });
  }

  changeCid(principal: CorePrincipal, input: unknown) {
    const parsed = ChangeVehicleCidSchema.parse(input);
    return this.change(principal, "change_cid", parsed, async (store, _access, now) => {
      const previous = await store.cid(cidKey(parsed.cid));
      if (!previous) throw new FleetIntakeError("not_found", "找不到 CID。");
      assertRevision(previous.revision, parsed.expected);
      const assignment = parsed.action === "assign" ? { groupName: parsed.groupName, customer: parsed.customer, caseNumber: null } : null;
      const changed = changeCidAssignment(previous, assignment, now);
      await store.putCid(changed, previous.revision);
      return { kind: "cid", cid: changed.cid, revision: changed.revision };
    });
  }

  listIntakeCases(principal: CorePrincipal, input: unknown = {}) {
    const query = PageQuerySchema.parse(input);
    return this.run(principal, "intake:read", false, async store => {
      const page = await store.intakeQuotes(query);
      return { total: page.total, rows: page.rows.map(intakeCaseProjection) };
    });
  }

  recordIntake(principal: CorePrincipal, input: unknown) {
    const parsed = SaveIntakeSchema.parse(input);
    return this.change(principal, "record_intake", parsed, async (store, access, now) => {
      if (access.actor.role !== "assistant") throw new FleetIntakeError("denied", "進件由業助確認簽回合約後登錄。");
      const current = await store.quote(parsed.number);
      if (!current?.delivery?.signedContract) throw new FleetIntakeError("not_found", "找不到已簽回的案件。");
      assertRevision(current.revision, parsed.expected);
      const previous = current.delivery.orderNumbers;
      const groupRef = fleetGroupIdentity(parsed.groupType, parsed.groupValue);
      const group = intakeGroup(current, parsed, await store.group(groupRef.groupKey));
      const equipment = await resolveEquipmentSelection(parsed.equipment, previous ?? {}, id => store.equipmentItem(id));
      const details = intakeDetails(current, parsed, group, equipment);
      const changed = recordIntake(current, details, access.actor, now);
      if (!changed) return resultOfQuote(current);

      const key = cidKey(details.deviceCid), sim = await store.intakeSimAssignment(current.number);
      if (sim && (!sim.cid || cidKey(sim.cid) !== key))
        throw new FleetIntakeError("conflict", "此案件已預留門號，請開通行政先取消預留再更換 CID。");
      const target = await store.cid(key);
      if (!target) {
        const oldModel = previous?.deviceItem?.name ?? previous?.deviceModel;
        if (previous?.deviceCid !== details.deviceCid || oldModel !== details.deviceModel)
          throw new FleetIntakeError("invalid", "請從 CID 管制表選擇車機 CID。");
      } else {
        const device = details.deviceItem;
        const model = device.id === "legacy" ? await store.equipmentItem(target.modelId) : null;
        const sameModel = device.id === "legacy"
          ? [target.model, model?.name, model?.code].some(name => name && normalizeKey(name) === normalizeKey(device.name))
          : target.modelId === device.id;
        if (!sameModel) throw new FleetIntakeError("invalid", "CID 的車機型號與案件選擇的型號不符。");
        const occupied = await store.caseCid(current.number);
        const assignment = changeCidAssignment(target, { groupName: details.groupName,
          customer: current.snapshot.values.customer, caseNumber: current.number }, now);
        if (occupied && occupied.cidKey !== key) await store.putCid(changeCidAssignment(occupied, null, now), occupied.revision);
        if (assignment !== target) await store.putCid(assignment, target.revision);
        changed.delivery.orderNumbers.deviceCid = target.cid;
      }
      if (sim && sim.groupName !== details.groupName) await store.syncIntakeSimGroup(sim, details.groupName, access.actor.memberId, now);
      await store.putQuote(changed, parsed.expected);
      return resultOfQuote(changed);
    });
  }

  listSims(principal: CorePrincipal, input: unknown = {}) {
    const parsed = PageQuerySchema.parse(input);
    return this.run(principal, "sim:read", false, store => store.sims(parsed));
  }

  listBlankCards(principal: CorePrincipal, input: unknown = {}) {
    const query = PageQuerySchema.parse(input);
    return this.run(principal, "sim:read", false, store => store.blankCards(query));
  }

  importBlankCards(principal: CorePrincipal, input: unknown) {
    const parsed = ImportBlankCardsSchema.parse(input);
    return this.change(principal, "import_blank_cards", parsed, async (store, _access, now) => {
      const added = await store.importBlankCards([...new Set(parsed.cards)], now);
      return { kind: "blank_import", added, duplicates: parsed.cards.length - added };
    });
  }

  bindBlankCards(principal: CorePrincipal, input: unknown) {
    const parsed = BindBlankCardsSchema.parse(input);
    return this.change(principal, "bind_blank_cards", parsed, async (store, access, now) => {
      const updates: Array<{ previous: SimRecord; replacement: string }> = [];
      for (const pair of parsed.pairs) {
        const previous = await store.sim(pair.number);
        if (!previous || !replaceableSim(previous, simCarrierCheck(previous, await store.simCarrier(previous))))
          throw new FleetIntakeError("conflict", `門號 ${pair.number} 已無法補卡，請重新載入。`);
        assertRevision(previous.revision, pair.expected);
        await store.assertBlankReplacement(pair.number, pair.iccid);
        updates.push({ previous, replacement: pair.iccid });
      }
      for (const { previous, replacement } of updates) {
        const record = { ...previous, iccid: replacement, state: "available" as const,
          blockedIccid: previous.iccid ?? previous.blockedIccid, revision: nextRevision(previous.revision) };
        await store.putSim(record, previous, access.actor.memberId, "空卡補卡換綁", now);
        await store.markBlankBound(record.number, replacement, access.actor.memberId, now);
      }
      return { kind: "blank_bind", bound: updates.length };
    });
  }

  importCarrierSnapshot(principal: CorePrincipal, input: unknown) {
    const parsed = ImportCarrierSnapshotSchema.parse(input);
    return this.change(principal, "import_carrier_snapshot", parsed, async (store, access, now) => {
      await store.replaceCarrierSnapshot(randomUUID(), parsed.rows, parsed.activeStatus, now);
      const added = await store.insertMissingCarrierNumbers(parsed.rows.map(row => row.number), access.actor.memberId, now);
      return { kind: "carrier_snapshot", count: parsed.rows.length, added };
    });
  }

  changeSim(principal: CorePrincipal, input: unknown) {
    const parsed = ChangeSimSchema.parse(input);
    return this.change(principal, "change_sim", parsed, async (store, access, now) => {
      if (parsed.action === "reserve" && access.actor.role !== "activation")
        throw new FleetIntakeError("denied", "請以開通行政帳號為案件預留門號。");
      const previous = await store.sim(parsed.number);
      if (!previous && parsed.action !== "save") throw new FleetIntakeError("not_found", "找不到門號。");
      assertRevision(previous?.revision ?? null, parsed.expected);
      let result;
      if (parsed.action === "save") {
        result = saveSimRecord(parsed, previous);
        const record = result.record;
        if (record.iccid) await store.assertSimCardAvailable(record.number, record.iccid, previous?.iccid ?? null);
        if (record.cid) {
          record.cid = (await store.cid(cidKey(record.cid)))?.cid ?? record.cid;
          await store.assertSimCidAvailable(record.number, record.cid);
        }
        if (record.state === "available") requireReadyCarrier(simCarrierCheck(record, await store.simCarrier(record)));
      } else {
        if (!previous) throw new FleetIntakeError("not_found", "找不到門號。");
        if (parsed.action === "reserve") {
          const quote = await store.quote(parsed.caseNumber), order = quote?.delivery?.orderNumbers;
          if (!quote || !order?.deviceCid || Object.hasOwn(quote.delivery ?? {}, "activation"))
            throw new FleetIntakeError("conflict", "案件須已由業助交接 CID，且尚未開通。");
          assertRevision(quote.revision, parsed.caseExpected);
          if (previous.state !== "available" || !previous.iccid) throw new FleetIntakeError("conflict", "此門號目前無法配發。");
          requireReadyCarrier(simCarrierCheck(previous, await store.simCarrier(previous)));
          if (await store.intakeSimAssignment(quote.number)) throw new FleetIntakeError("conflict", "此案件已有預留門號。");
          await store.assertSimCidAvailable(previous.number, order.deviceCid);
          result = { record: SimRecordSchema.parse({ ...previous, state: "reserved", caseNumber: quote.number, cid: order.deviceCid,
            groupName: order.groupName, customer: quote.snapshot.values.customer, revision: nextRevision(previous.revision) }), label: "預留給案件" };
        } else {
          result = releaseSimRecord(previous, parsed.action);
        }
      }
      await store.putSim(result.record, previous, access.actor.memberId, result.label, now);
      return { kind: "sim", simNumber: result.record.number, revision: result.record.revision };
    });
  }

  recordActivation(principal: CorePrincipal, input: unknown) {
    const parsed = RecordActivationSchema.parse(input);
    return this.change(principal, "record_activation", parsed, async (store, access, now) => {
      if (access.actor.role !== "activation") throw new FleetIntakeError("denied", "須以開通行政帳號登記。");
      const current = await store.quote(parsed.number);
      const order = current?.delivery?.orderNumbers;
      if (!current || !order) throw new FleetIntakeError("not_found", "找不到已完成業助交接的案件。");
      assertRevision(current.revision, parsed.expected);
      parseDate(parsed.contractStart);
      const previous = current.delivery?.activation;
      if (previous?.contractStart) throw new FleetIntakeError("conflict", "此案件已登記開通。");
      if (!previous) {
        if (!order.groupName?.trim()) throw new FleetIntakeError("conflict", "請由業助先登記客戶群組。");
        const assignment = await store.intakeSimAssignment(current.number);
        if (!assignment && (order.caseType === "首購" || order.caseType === "增購"))
          throw new FleetIntakeError("conflict", "請先從門號管理選擇可用門號。");
        if (assignment) {
          const sim = await store.sim(assignment.number);
          if (!sim || sim.caseNumber !== current.number || sim.number !== parsed.simNumber || sim.revision !== parsed.simExpected
            || sim.state !== "reserved" || !sim.cid || cidKey(sim.cid) !== cidKey(order.deviceCid))
            throw new FleetIntakeError("conflict", "門號或 CID 已變更，請重新開啟案件確認。");
          requireReadyCarrier(simCarrierCheck(sim, await store.simCarrier(sim)));
          await store.putSim({ ...sim, state: "inUse", revision: nextRevision(sim.revision) }, sim, access.actor.memberId, "開通使用", now);
        } else if (parsed.simNumber) throw new FleetIntakeError("conflict", "門號預留已取消，請重新確認。");
      }
      const activation = { ...(previous ?? { account: order.groupName.trim(), time: now, recordedBy: access.actor.name }),
        contractStart: parsed.contractStart };
      const record: QuoteRecord = { ...current, revision: nextRevision(current.revision), updatedAt: now,
        delivery: { ...current.delivery, activation }, history: [...current.history, { version: current.version, time: now,
          reviewer: access.actor.name, label: previous ? "已補登合約開始日" : "已開通系統帳號" }] };
      await store.putQuote(record, parsed.expected);
      return resultOfQuote(record);
    });
  }

  listCustomers(principal: CorePrincipal, input: unknown = {}) {
    const query = PageQuerySchema.parse(input);
    return this.run(principal, "customer:read", false, store => store.customers(query));
  }
  saveCustomer(principal: CorePrincipal, input: unknown) {
    const parsed = SaveCustomerSchema.parse(input);
    return this.change(principal, "save_customer", parsed, async store => {
      const current = parsed.id ? await store.customer(parsed.id) : null;
      if (parsed.id && !current) throw new FleetIntakeError("not_found", "找不到這筆客戶。");
      const record = customerRecord(parsed.record, parsed.id ?? randomUUID(), current, parsed.expected);
      await store.putCustomer(record, parsed.expected);
      return { kind: "customer", id: record.id, revision: record.revision };
    });
  }
  listRegions(principal: CorePrincipal, input: unknown = {}) {
    const query = PageQuerySchema.parse(input);
    return this.run(principal, "region:manage", false, store => store.regions(query));
  }
  saveRegion(principal: CorePrincipal, input: unknown) {
    const parsed = SaveRegionSchema.parse(input);
    return this.change(principal, "save_region", parsed, async store => {
      const previous = parsed.id ? await store.region(parsed.id) : null;
      if (parsed.id && !previous) throw new FleetIntakeError("not_found", "找不到這個區域。");
      const record = regionRecord(parsed.record, parsed.id ?? randomUUID(), previous, parsed.expected);
      await store.putRegion(record, previous);
      return { kind: "region", id: record.id, revision: record.revision };
    });
  }
  listMembers(principal: CorePrincipal, input: unknown = {}) {
    const query = PageQuerySchema.parse(input);
    return this.run(principal, "member:manage", false, store => store.members(query));
  }
  saveMember(principal: CorePrincipal, input: unknown) {
    const parsed = SaveMemberSchema.parse(input);
    return this.change(principal, "save_member", parsed, async (store, access) => {
      const candidate = parsed.record, previous = await store.member(candidate.memberId);
      // 首次业务管理员由绑定初始化指定；厂商从安装管理登记。普通人员配置不能提权成这两类。
      if (candidate.role === "admin" || candidate.role === "installer" || previous?.role === "admin" || previous?.role === "installer"
        || candidate.memberId === access.actor.memberId) throw new FleetIntakeError("denied", "請從對應管理入口調整此成員。");
      assertRevision(previous?.revision ?? null, parsed.expected);
      const person = await store.assertMember(candidate.memberId);
      if (!candidate.email || !person.name || candidate.role === "sales" && !person.phone)
        throw new FleetIntakeError("invalid", "請先完善底座成員姓名、業務電話及有效 Email。");
      if (previous && (candidate.role !== previous.role || !candidate.active && previous.active) && await store.memberHasOpenWork(previous))
        throw new FleetIntakeError("conflict", "此人員仍有待交接案件、簽核或主管關係，請先完成交接。");
      let region = "";
      if (candidate.role === "sales") {
        if (candidate.region.trim()) {
          const selected = await store.regionByKey(normalizeKey(candidate.region));
          if (!selected || !selected.active && previous?.region !== selected.name)
            throw new FleetIntakeError("invalid", "請選擇已設定且可用的區域。");
          region = selected.name;
        }
        for (const id of new Set([candidate.directorId, candidate.executiveId, candidate.directSupervisorId].filter((value): value is string => !!value))) {
          if (id === candidate.memberId) throw new FleetIntakeError("invalid", "不能指定自己為主管。");
          const supervisor = await store.member(id);
          await store.assertMember(id);
          if (!supervisor?.active || ["admin", "installer"].includes(supervisor.role)
            || (id === candidate.directorId || id === candidate.executiveId) && supervisor.role !== "approver")
            throw new FleetIntakeError("invalid", "請選擇有效且符合職責的主管。");
        }
      } else if (candidate.directorId || candidate.executiveId || candidate.directSupervisorId || candidate.region.trim()) {
        throw new FleetIntakeError("invalid", "只有業務人員可設定業務區域及簽核主管。");
      }
      const record = { ...candidate, region, revision: nextRevision(previous?.revision ?? null) };
      await store.putMember(record, parsed.expected);
      return { kind: "member", id: record.memberId, revision: record.revision };
    });
  }
  getTargets(principal: CorePrincipal, year: number) {
    const key = TargetYearSchema.parse(year);
    // 这里只返回已设目标；实际业绩由出货事实独立汇总，不把未完成的履约数据伪装成零。
    return this.run(principal, "targets:manage", false, async store => ({ year: key, rows: await store.targetsForYear(key) }));
  }
  saveTargets(principal: CorePrincipal, input: unknown) {
    const parsed = SaveTargetsSchema.parse(input);
    return this.change(principal, "save_targets", parsed, async store => {
      const member = await store.member(parsed.salesId);
      if (!member?.active || member.role !== "sales") throw new FleetIntakeError("invalid", "請選擇業務人員。");
      await store.assertMember(parsed.salesId);
      const record = targetsRecord(parsed, await store.targets(parsed.year, parsed.salesId));
      await store.putTargets(record, parsed.expected);
      return { kind: "targets", salesId: record.salesId, year: record.year, revision: record.revision };
    });
  }

  listPlans(principal: CorePrincipal, input: unknown = {}) {
    const query = PageQuerySchema.parse(input);
    return this.run(principal, "plan:read", false, async (store, access) => {
      const page = await store.plans(query), management = ["admin", "pm"].includes(access.actor.role);
      return { total: page.total, rows: page.rows.map(plan => management ? plan : quotePlanSnapshot(plan)!) };
    });
  }
  getPlan(principal: CorePrincipal, code: string) {
    const key = PlanCodeSchema.parse(code);
    return this.run(principal, "plan:read", false, async (store, access) => {
      const plan = await store.plan(key);
      if (!plan) throw new FleetIntakeError("not_found", "找不到方案。");
      return ["admin", "pm"].includes(access.actor.role) ? plan : quotePlanSnapshot(plan)!;
    });
  }
  savePlan(principal: CorePrincipal, input: unknown) {
    const parsed = SavePlanSchema.parse(input);
    return this.change(principal, "save_plan", parsed, async (store, access) => {
      if (!["admin", "pm"].includes(access.actor.role)) throw new FleetIntakeError("denied", "需要方案管理權限。");
      const plan = savePlan(parsed.record, await store.plan(parsed.record.code), parsed.expected);
      if (plan.contractTemplateFileId) await store.assertTemplateFile(plan.contractTemplateFileId, access.actor.memberId, plan.code);
      await store.putPlan(plan, parsed.expected);
      return { kind: "plan", code: plan.code, revision: plan.revision };
    });
  }
  listQuotes(principal: CorePrincipal, input: unknown = {}) {
    const query = PageQuerySchema.parse(input);
    return this.run(principal, "quote:read", false, async (store, access) => {
      const page = await store.quotes(query, access);
      return { total: page.total, rows: page.rows.map(row => visible(row, access)) };
    });
  }
  getQuote(principal: CorePrincipal, number: string) {
    const key = QuoteNumberSchema.parse(number);
    return this.run(principal, "quote:read", false, async (store, access) => visible(await store.quote(key), access));
  }
  reserveQuote(principal: CorePrincipal, input: unknown) {
    const parsed = ReserveQuoteSchema.parse(input);
    return this.change(principal, "reserve_quote", parsed, async (store, access) => {
      if (access.actor.role !== "sales") throw new FleetIntakeError("denied", "請以業務帳號預留案件單號。");
      await access.requireNewBusiness();
      return { kind: "reservation", number: await store.reserve(localDate(this.clock()), access.actor.memberId) };
    });
  }
  saveQuote(principal: CorePrincipal, input: unknown) {
    const parsed = SaveQuoteSchema.parse(input);
    return this.change(principal, "save_quote", parsed, async (store, access, now) => {
      const current = await store.quote(parsed.number), plan = parsed.planCode ? await store.plan(parsed.planCode) : null;
      if (!current) await access.requireNewBusiness();
      if (parsed.planCode && !plan) throw new FleetIntakeError("invalid", "找不到此報價的方案。");
      const record = saveQuoteDraft({ actor: access.actor, number: parsed.number, expected: parsed.expected,
        reservationOwner: await store.reservationOwner(parsed.number), current, currentPlan: plan, action: parsed.action,
        draft: parsed.draft, reviewers: await store.reviewers(access.actor.memberId), now });
      await store.putQuote(record, parsed.expected);
      if (parsed.action === "submit") await this.notifyReviewer(store, record);
      return resultOfQuote(record);
    });
  }
  reviewQuote(principal: CorePrincipal, input: unknown) {
    const parsed = ReviewQuoteSchema.parse(input);
    return this.change(principal, "review_quote", parsed, async (store, access, now) => {
      const current = await store.quote(parsed.number);
      if (!current) throw new FleetIntakeError("not_found", "找不到報價單。");
      const record = reviewQuote({ actor: access.actor, current, expected: parsed.expected, action: parsed.action, comment: parsed.comment, now });
      await store.putQuote(record, parsed.expected);
      const stage = current.stages[0];
      await store.notify({ key: `${record.number}:${record.version}:${stage}:result`, number: record.number,
        version: record.version, stage, kind: "review_result", recipientId: record.salesId,
        approved: parsed.action === "approve", comment: parsed.comment, nextStage: record.stages[0] });
      await this.notifyReviewer(store, record);
      return resultOfQuote(record);
    });
  }
  cloneQuote(principal: CorePrincipal, input: unknown) {
    const parsed = CloneQuoteSchema.parse(input);
    return this.change(principal, "clone_quote", parsed, async (store, access, now) => {
      const source = visible(await store.quote(parsed.sourceNumber), access);
      if (await store.quote(parsed.number)) throw new FleetIntakeError("conflict", "新案件單號已使用。");
      await access.requireNewBusiness();
      const code = signedQuoteSnapshot(source).plan?.code;
      const currentPlan = code ? await store.plan(code) : null;
      if (code && !currentPlan) throw new FleetIntakeError("invalid", "原方案目前不可用。");
      const record = cloneQuoteDraft({ ...parsed, actor: access.actor, source,
        reservationOwner: await store.reservationOwner(parsed.number), currentPlan, localDate: localDate(new Date(now)), now });
      await store.putQuote(record, null);
      return resultOfQuote(record);
    });
  }
  contractSource(principal: CorePrincipal, input: unknown) {
    const parsed = ContractSourceQuerySchema.parse(input);
    return this.run(principal, "quote:deliver", false, async (store, access) => {
      const current = await store.quote(parsed.number);
      if (!current) throw new FleetIntakeError("not_found", "找不到報價單。");
      assertQuoteDeliveryOwner(access.actor, current);
      assertRevision(current.revision, parsed.expected);
      assertQuoteDelivery(access.actor, current, "contract");
      const snapshot = contractWordSnapshot(current), plan = await store.plan(snapshot.plan.code);
      if (!plan?.contractTemplateFileId) throw new FleetIntakeError("conflict", "請先在方案管理匯入 Word 合約範本。");
      // 文件正文另走当前受权下载；这里只交最小模板来源，不能把当前方案替换核价历史。
      return { number: current.number, revision: current.revision, snapshot,
        template: { planCode: plan.code, planRevision: plan.revision, fileAssetId: plan.contractTemplateFileId, device: plan.contractDevice } };
    });
  }
  deliverQuote(principal: CorePrincipal, input: unknown) {
    const parsed = DeliverQuoteSchema.parse(input);
    return this.change(principal, "deliver_quote", parsed, async (store, access, now) => {
      const current = await store.quote(parsed.number);
      if (!current) throw new FleetIntakeError("not_found", "找不到報價單。");
      assertQuoteDeliveryOwner(access.actor, current);
      assertRevision(current.revision, parsed.expected);
      assertQuoteDelivery(access.actor, current, parsed.action);
      if (parsed.action === "contract") {
        const snapshot = contractWordSnapshot(current), plan = await store.plan(snapshot.plan.code), prepared = parsed.preparation;
        if (!plan || plan.code !== prepared.planCode || plan.revision !== prepared.planRevision
          || plan.contractTemplateFileId !== prepared.templateFileId)
          throw new FleetIntakeError("conflict", "方案範本已更新，請重新開啟產生合約書。");
      }
      const file = parsed.action === "sent" ? undefined
        : await store.readQuoteFile(parsed.number, parsed.action, parsed.fileAssetId, access.actor.memberId, current.version);
      if (file && "fileAssetId" in parsed && file.fileAssetId !== parsed.fileAssetId)
        throw new FleetIntakeError("conflict", "附件原引用不一致。");
      const record = deliverQuote({ ...parsed, current, actor: access.actor, file, now });
      await store.putQuote(record, parsed.expected);
      return resultOfQuote(record);
    });
  }
  receipt(principal: CorePrincipal, operationId: string, action: Action) {
    const key = OperationIdSchema.parse(operationId);
    if (!Object.hasOwn(actions, action)) throw new FleetIntakeError("invalid", "原操作類型無效。");
    return this.run(principal, actions[action], false, async (store, access) => {
      const receipt = await store.receipt(key);
      if (!receipt || receipt.actorId !== access.actor.memberId || receipt.action !== action) return { status: "unavailable" as const };
      // 原回执仅返回操作结果定位，不泄漏已离开当前待办的完整报价、客户资料或合同模板。
      return { status: "recorded" as const, operationId: key, result: receipt.result };
    }, "original_receipt");
  }
  private run<T>(principal: CorePrincipal, permission: FleetPermission, mutation: boolean,
    work: (store: FleetRepository, access: FleetAccess) => Promise<T>, purpose: "business" | "original_receipt" = "business") {
    if (!principal || principal.audience !== "operator" || !IdSchema.safeParse(principal.tenantId).success || !IdSchema.safeParse(principal.subjectId).success)
      return Promise.reject(new FleetIntakeError("denied", "請使用已授權的租戶成員帳號。"));
    return this.execution.run({ principal, permission, mutation, purpose }, (store, access) => {
      if (access.tenantId !== principal.tenantId || access.actor.memberId !== principal.subjectId || access.profile.memberId !== principal.subjectId
        || access.profile.role !== access.actor.role || !access.profile.active)
        throw new FleetIntakeError("denied", "目前成員與交易範圍不一致。");
      return work(store, access);
    });
  }
  private change<T extends { operationId: string }>(principal: CorePrincipal, action: Action, input: T,
    apply: (store: FleetRepository, access: FleetAccess, now: string) => Promise<FleetResult>) {
    // 输入经唯一schema产生固定键顺序，同键不可换动作/成员/内容。未知响应只读receipt，不自动换键重做。
    const fingerprint = createHash("sha256").update(JSON.stringify([principal?.tenantId, principal?.subjectId, action, input])).digest("hex");
    return this.run(principal, actions[action], true, async (store, access) => {
      const previous = await store.receipt(input.operationId);
      if (previous) {
        if (previous.actorId !== access.actor.memberId || previous.action !== action || previous.fingerprint !== fingerprint)
          throw new FleetIntakeError("conflict", "原操作鍵對應不同請求，請核對原結果。");
        return { operationId: previous.operationId, result: previous.result };
      }
      const at = this.clock().toISOString(), result = await apply(store, access, at);
      const receipt: FleetStoredReceipt = { operationId: input.operationId, actorId: access.actor.memberId, fingerprint, action, result, at };
      await store.saveReceipt(receipt);
      return { operationId: input.operationId, result };
    });
  }
  private async notifyReviewer(store: FleetRepository, record: QuoteRecord): Promise<void> {
    if (record.status !== "pending" || !record.reviewerIds[0]) return;
    const stage = record.stages[0];
    await store.notify({ key: `${record.number}:${record.version}:${stage}:request`, number: record.number,
      version: record.version, stage, kind: "review_request", recipientId: record.reviewerIds[0] });
  }
}
