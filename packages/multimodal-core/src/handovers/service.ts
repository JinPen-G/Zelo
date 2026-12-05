/** 交接/检验模块入口；分页与消息复权消费同一当前关系，普通页面不绕过原Core事务。 */
import type { CorePrincipal } from "@rental-os/core-contracts";
import { HandoverRecordSchema, HandoversQuery, type HandoverRecordKind, type HandoversReceipt } from "./contracts";
import { HandoversWorkflow } from "./context";
import { HandoverCargoTransactions } from "./ledger";
import { HandoversLifecycle } from "./handover";
import { HandoverQuality } from "./quality";
import { HandoverStations } from "./stations";
import { HandoverStationTasks } from "./station-tasks";
import { assertHandoverDepartureIn } from "./departure";
import type { HandoversContext, HandoversDependencies, HandoversExecution } from "./ports";
export class MultimodalHandoversService {
  readonly workflow: HandoversWorkflow;
  readonly cargo: HandoverCargoTransactions;
  readonly handovers: HandoversLifecycle;
  readonly quality: HandoverQuality;
  readonly stations: HandoverStations;
  readonly tasks: HandoverStationTasks;
  constructor(execution: HandoversExecution, dependencies: HandoversDependencies, clock: () => Date = () => new Date()) {
    this.workflow = new HandoversWorkflow(execution, dependencies, clock); this.cargo = new HandoverCargoTransactions(this.workflow);
    this.stations = new HandoverStations(this.workflow); this.tasks = new HandoverStationTasks(this.workflow, this.stations);
    this.handovers = new HandoversLifecycle(this.workflow, this.cargo, this.stations); this.quality = new HandoverQuality(this.workflow, this.cargo);
  }
  assertReadIn(...args: Parameters<HandoversWorkflow["assertReadIn"]>) { return this.workflow.assertReadIn(...args); }
  assertLoadIn(...args: Parameters<typeof assertHandoverDepartureIn>) { return assertHandoverDepartureIn(...args); }
  assertReceipt(context: HandoversContext, receipt: HandoversReceipt) { return this.workflow.assertReceipt(context, receipt); }
  page(principal: CorePrincipal, enterpriseId: string, input: unknown) {
    const query = HandoversQuery.parse(input);
    return this.workflow.execution.run({ principal, permission: "handovers:read", purpose: "business" }, async (store, access) => {
      const context = this.workflow.context(principal, { store, access }); await this.workflow.enterprise(context, enterpriseId, "handovers:read");
      const page = await store.handovers.page(enterpriseId, query); for (const record of page.rows) await this.assertReadIn(context, record, enterpriseId); return page;
    });
  }
  get(principal: CorePrincipal, enterpriseId: string, kind: HandoverRecordKind, id: string) {
    return this.workflow.execution.run({ principal, permission: "handovers:read", purpose: "business" }, async (store, access) => {
      const context = this.workflow.context(principal, { store, access }), value = await this.workflow.get(context, kind, id), record = HandoverRecordSchema.parse({ kind, value });
      await this.assertReadIn(context, record, enterpriseId); return record;
    });
  }
}
