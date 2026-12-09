import { InvalidAgentRecentTaskLocators, isAgentRecentTaskId, readAgentRecentTasks, type PlatformAgentTaskSource } from './agent-task-sources';

export const AGENT_RECENT_TASK_LIMIT = 20;
export function agentRecentTaskKey(tenantId: string | undefined, subjectId: string | undefined,
  source: Pick<PlatformAgentTaskSource, 'coreId' | 'id'>, containerKey: string) {
  return `zelo:agent:recent:${JSON.stringify([tenantId, subjectId, source.coreId, source.id, containerKey])}`;
}

/** A successful original open records only its locator. Cached titles and
 * statuses never determine the contents or privileges of the recent list.
 * Serialize the read/merge/write across tabs where Web Locks are available. */
export async function rememberAgentRecentTask(storage: Storage, key: string, taskId: string, current: () => boolean, parent: AbortSignal) {
  if (!isAgentRecentTaskId(taskId)) return false;
  const openedAt = new Date().toISOString(), signal = AbortSignal.any([parent, AbortSignal.timeout(250)]);
  const save = () => {
    if (signal.aborted || !current()) return false;
    let earlier: ReturnType<typeof readAgentRecentTasks>;
    try { earlier = readAgentRecentTasks(storage, key); }
    catch (error) {
      if (!(error instanceof InvalidAgentRecentTaskLocators)) throw error;
      // Only the current authorized visit can start a fresh record for this
      // source. Reading an invalid record never repairs or interprets it.
      earlier = [];
    }
    if (signal.aborted || !current()) return false;
    // Waiting on another tab must not replace a newer open of this task or
    // change the recorded order of visits made before the lock was granted.
    if (earlier.some(row => row.taskId === taskId && row.openedAt >= openedAt)) return true;
    const merged = [{ taskId, openedAt }, ...earlier.filter(row => row.taskId !== taskId)]
      .sort((left, right) => right.openedAt.localeCompare(left.openedAt));
    storage.setItem(key, JSON.stringify(merged.slice(0, AGENT_RECENT_TASK_LIMIT)));
    return true;
  };
  return navigator.locks ? navigator.locks.request(key, { mode: 'exclusive', signal }, save) : save();
}
