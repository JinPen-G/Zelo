/** 结算模块入口：原Execution驱动费用、资金、对账和结单子服务；宿主中心负责统一权限与原收据装配。 */
import { SettlementContextRunner } from "./context";
import { SettlementChargeService } from "./charges";
import { SettlementMoneyService } from "./money";
import { SettlementStatementService } from "./statements";
import { SettlementCloseoutService } from "./closeout";
import { SettlementCustomerService } from "./customer";
import { SettlementReconciliationService } from "./reconciliation";
import { SettlementPaymentObservationService } from "./payments";
import type { SettlementAccess, SettlementEnterpriseReader, SettlementExecution, SettlementSources, SettlementStore, SettlementStoredReceipt } from "./ports";
export class MultimodalSettlementService {
  readonly charges: SettlementChargeService;
  readonly money: SettlementMoneyService;
  readonly statements: SettlementStatementService;
  readonly closeout: SettlementCloseoutService;
  readonly customer: SettlementCustomerService;
  readonly reconciliation: SettlementReconciliationService;
  readonly payments = new SettlementPaymentObservationService();
  private readonly runner: SettlementContextRunner;
  constructor(execution: SettlementExecution, visible: SettlementEnterpriseReader, sources: Partial<SettlementSources> = {}, clock: () => Date = () => new Date()) {
    this.runner = new SettlementContextRunner(execution, visible, sources, clock);
    this.charges = new SettlementChargeService(this.runner); this.money = new SettlementMoneyService(this.runner);
    this.statements = new SettlementStatementService(this.runner); this.closeout = new SettlementCloseoutService(this.runner);
    this.customer = new SettlementCustomerService(execution, this.runner, this.money, this.statements);
    this.reconciliation = new SettlementReconciliationService(this.runner, this.charges, this.money);
  }
  assertReceipt(store: SettlementStore, access: SettlementAccess, receipt: SettlementStoredReceipt) { return this.runner.assertReceipt(store, access, receipt); }
}
