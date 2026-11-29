/** 包内同源变更预览命令。0=无变更，1=需核对，2=用法/资料错误；从不执行变更。 */
import { DevelopmentPlanError, planRepositoryDevelopmentChange } from "./development-plan";

const usage = "用法：node packages/core-contracts/dist/plan.js --before <原公开检出> --after <候选公开检出> [--owner <模块归属>]";
try {
  const args = process.argv.slice(2), values = new Map<string, string>();
  if (args.length === 1 && args[0] === "--help") process.stdout.write(`${usage}\n`);
  else {
    for (let index = 0; index < args.length; index += 2) {
      const key = args[index], value = args[index + 1];
      if (!["--before", "--after", "--owner"].includes(key) || values.has(key) || !value || value.startsWith("--")) throw Error(usage);
      values.set(key, value);
    }
    if (!values.has("--before") || !values.has("--after")) throw Error(usage);
    const plan = planRepositoryDevelopmentChange({ beforeDirectory: values.get("--before")!, afterDirectory: values.get("--after")!, owner: values.get("--owner") });
    process.stdout.write(`${JSON.stringify(plan)}\n`); process.exitCode = plan.state === "unchanged" ? 0 : 1;
  }
} catch (error) {
  process.stdout.write(`${JSON.stringify({ error: error instanceof DevelopmentPlanError ? error.toJSON() : {
    code: "plan_unavailable", module: "development", file: "plan", field: "source", reason: "无法读取所选源码或命令参数", repair: usage } })}\n`);
  process.exitCode = 2;
}
