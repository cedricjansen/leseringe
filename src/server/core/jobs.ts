import type { Job } from './module.ts';

export interface Scheduler {
  readonly jobs: readonly string[];
  stop(): void;
}

/** Starts each job on its interval. A failing run does not stop later runs. */
export function startJobs(jobs: readonly (Job & { module: string })[], onError: (job: string, error: unknown) => void): Scheduler {
  const startTimers: NodeJS.Timeout[] = [];
  const timers = jobs.map((job) => {
    let running = false;
    const tick = () => {
      if (running) return;
      running = true;
      job
        .run()
        .catch((error: unknown) => onError(`${job.module}.${job.name}`, error))
        .finally(() => {
          running = false;
        });
    };
    if (job.runOnStart) {
      const first = setTimeout(tick, 1000);
      first.unref();
      startTimers.push(first);
    }
    const timer = setInterval(tick, job.intervalMs);
    timer.unref();
    return timer;
  });
  return {
    jobs: jobs.map((j) => `${j.module}.${j.name}`),
    stop() {
      for (const t of timers) clearInterval(t);
      for (const t of startTimers) clearTimeout(t);
    },
  };
}
