export type VersionedCart = { version: number };

/**
 * Never lets an older poll response overwrite a newer authoritative cart.
 * Equal versions are accepted because they represent the same server snapshot.
 */
export function mergeCartVersion<T extends VersionedCart>(current: T | null | undefined, incoming: T): T {
  if (!current) return incoming;
  return incoming.version < current.version ? current : incoming;
}

export type PollerTimers = {
  setInterval: (callback: () => void, ms: number) => unknown;
  clearInterval: (handle: unknown) => void;
};

export type CartPoller = {
  start: () => void;
  stop: () => void;
  refreshNow: () => void;
  active: () => boolean;
};

/**
 * Single-flight poller used for the live shared cart panel. Triggering a
 * refresh while a read is in flight queues at most one follow-up read, so
 * overlapping requests cannot stack up. stop() prevents further work and
 * clears the interval; unmount must call stop().
 */
export function createCartPoller(options: {
  refresh: () => void | Promise<void>;
  intervalMs?: number;
  timers?: PollerTimers;
}): CartPoller {
  const intervalMs = options.intervalMs ?? 5000;
  const timers: PollerTimers = options.timers ?? {
    setInterval: (callback, ms) => globalThis.setInterval(callback, ms),
    clearInterval: (handle) => globalThis.clearInterval(handle as ReturnType<typeof setInterval>)
  };
  let running = false;
  let inFlight = false;
  let queued = false;
  let handle: unknown = null;

  async function run() {
    if (!running || inFlight) return;
    inFlight = true;
    try {
      await options.refresh();
    } catch {
      // Refresh errors are surfaced by the cart hook; polling continues.
    } finally {
      inFlight = false;
      if (queued && running) {
        queued = false;
        void run();
      } else if (!running) {
        queued = false;
      }
    }
  }

  function tick() {
    if (!running || inFlight) return;
    void run();
  }

  return {
    start() {
      if (running) return;
      running = true;
      handle = timers.setInterval(tick, intervalMs);
      tick();
    },
    stop() {
      running = false;
      queued = false;
      if (handle !== null) {
        timers.clearInterval(handle);
        handle = null;
      }
    },
    refreshNow() {
      if (!running) return;
      if (inFlight) {
        queued = true;
        return;
      }
      void run();
    },
    active() {
      return running;
    }
  };
}
