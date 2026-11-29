/**
 * Runs one job at a time. While a job runs, a new item replaces any item still waiting, so a burst
 * of device photos never builds a backlog: the newest photo is checked next and older waiting ones are skipped.
 */
export function latestOnlyQueue(run: (item: string) => Promise<void>, onError: (item: string, problem: unknown) => void = () => {}) {
  let busy = false;
  let waiting: string | null = null;

  async function drain(item: string) {
    busy = true;
    try {
      await run(item);
    } catch (problem) {
      onError(item, problem);
    } finally {
      const next = waiting;
      waiting = null;
      busy = false;
      if (next !== null) void drain(next);
    }
  }

  return {
    push(item: string) {
      if (busy) waiting = item;
      else void drain(item);
    },
  };
}
