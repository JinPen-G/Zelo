/** 受控宿主的可选定时参加者。默认关闭，不读env、不起数据库/模型/外部队列；停用后只等待本轮结束。
 * 进程被强制终止时已持久的dispatch由原结果恢复，不把退出或租约过期解释为未执行。 */
import type { AutomationEngine } from "./engine";
import type { AutomationScheduler } from "./scheduler";
import type { AutomationTransaction } from "./store";

export class AutomationWorker<Tx extends AutomationTransaction = AutomationTransaction> {
  private timer: ReturnType<typeof setTimeout> | undefined;
  private inFlight: Promise<void> | undefined;
  private stopped = true;
  constructor(private readonly engine: AutomationEngine<Tx>, private readonly scheduler: AutomationScheduler<Tx>,
    private readonly options: { enabled: boolean; intervalMs: number; onError(code: "automation_worker_unavailable"): void }) {
    if (!Number.isInteger(options.intervalMs) || options.intervalMs < 1000 || options.intervalMs > 60_000)
      throw new Error("automation_worker_interval_invalid");
  }
  onModuleInit(): void {
    if (!this.options.enabled || !this.stopped) return;
    this.stopped = false;
    this.schedule();
  }
  private schedule(): void {
    if (this.stopped) return;
    this.timer = setTimeout(() => {
      this.inFlight = this.tick().finally(() => { this.inFlight = undefined; this.schedule(); });
    }, this.options.intervalMs);
    this.timer.unref();
  }
  private async tick(): Promise<void> {
    let unavailable = false;
    try { await this.scheduler.runOnce(); } catch { unavailable = true; }
    // 调度和已持久队列各自复权；前者失败不能跳过本轮原队列领取/原结果核对。
    try { await this.engine.runOnce(); } catch { unavailable = true; }
    if (unavailable) {
      try { this.options.onError("automation_worker_unavailable"); } catch { /* 日志失败不重新运行本轮。 */ }
    }
  }
  async onModuleDestroy(): Promise<void> {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = undefined;
    await this.inFlight;
  }
  get state(): "disabled" | "stopped" | "running" {
    return !this.options.enabled ? "disabled" : this.stopped ? "stopped" : "running";
  }
}
