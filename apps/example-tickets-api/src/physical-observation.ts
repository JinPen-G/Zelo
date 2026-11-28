/** 工单静态宿主的事务内物理观察。先取得真实表的事务期MDL，再复用同Native的结构结果。
 * 不缓存原迁移账、当前权限或ready；根Client/不明读端口每次重读，事务结束即失效。
 */
import { join, raw, sqltag as sql } from "@prisma/client/runtime/library";
import type { CoreMysqlDataPlan } from "@rental-os/core-host/mysql-deployment";
import type { CoreHostSqlTransaction } from "@rental-os/core-host/mysql";

type Reader = Pick<CoreHostSqlTransaction, "$queryRaw">;
type Observation = ReturnType<CoreMysqlDataPlan["readPhysical"]>;

export function createTicketsPhysicalPlans(root: Reader) {
  const transactions = new WeakMap<Reader, Map<CoreMysqlDataPlan, Observation>>();
  return <T extends CoreMysqlDataPlan>(plan: T, native: Reader): T => {
    // These callers supply the original Prisma native. An autocommit root or
    // a query-only facade cannot retain metadata locks across observations.
    if (native === root || typeof Reflect.get(native, "$transaction") === "function"
      || typeof Reflect.get(native, "$executeRaw") !== "function") return plan;
    return { ...plan, readPhysical: async () => {
      let observations = transactions.get(native);
      if (!observations) { observations = new Map(); transactions.set(native, observations); }
      let observed = observations.get(plan);
      if (!observed) {
        const locked = new Map<string, Promise<unknown>>();
        const reader: Reader = { $queryRaw: async <R>(query: Parameters<Reader["$queryRaw"]>[0], ...parameters: unknown[]) => {
          // Only the statically selected physical readers supply these names.
          // No business statement, parameters or caller SQL enters this view.
          if (!query || typeof query !== "object" || !("sql" in query) || !("values" in query)
            || typeof query.sql !== "string" || !/^\s*SELECT\b/iu.test(query.sql)
            || !/\binformation_schema\./iu.test(query.sql) || parameters.length || !Array.isArray(query.values)
            || query.values.length < 1 || query.values.length > 256
            || query.values.some(name => typeof name !== "string" || !/^[A-Za-z_][A-Za-z0-9_]{0,63}$/u.test(name)))
            throw Error("工单物理观察不是已登记的结构查询");
          const names = [...new Set(query.values as string[])].sort(), key = JSON.stringify(names);
          let holding = locked.get(key);
          if (!holding) {
            // MySQL retains table metadata locks until this native transaction
            // ends, including zero-row SELECTs. DDL cannot change the snapshot.
            holding = native.$queryRaw(sql`${join(names.map(name => sql`SELECT 1 FROM ${raw("`" + name + "`")} WHERE 1=0`), " UNION ALL ")}`);
            locked.set(key, holding);
          }
          await holding;
          return native.$queryRaw<R>(query);
        } };
        observed = plan.readPhysical(reader);
        observations.set(plan, observed);
      }
      // Consumers cannot mutate the retained original physical observation.
      return structuredClone(await observed);
    } };
  };
}
