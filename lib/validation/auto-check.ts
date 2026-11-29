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

/**
 * Checks every photo in arrival order, one at a time, so a photo showing a hole is never silently replaced
 * by a newer one. A safety cap drops the oldest waiting photo only if the backlog grows past maxWaiting,
 * and reports it through onDrop so the skip is visible in the log.
 */
export function fifoQueue(
  run: (item: string) => Promise<void>,
  onError: (item: string, problem: unknown) => void = () => {},
  { maxWaiting = 300, onDrop = () => {} }: { maxWaiting?: number; onDrop?: (item: string) => void } = {},
) {
  const waiting: string[] = [];
  let busy = false;

  async function drain() {
    busy = true;
    while (waiting.length) {
      const item = waiting.shift()!;
      try {
        await run(item);
      } catch (problem) {
        onError(item, problem);
      }
    }
    busy = false;
  }

  return {
    /** Returns how many photos are waiting after this one was added. */
    push(item: string) {
      waiting.push(item);
      while (waiting.length > maxWaiting) onDrop(waiting.shift()!);
      const backlog = waiting.length;
      if (!busy) void drain();
      return backlog;
    },
  };
}

/** 64-bit difference hash: a 9x8 greyscale thumbnail, one bit per "brighter than its left neighbour". */
export async function photoFingerprint(jpeg: Uint8Array): Promise<bigint> {
  const { default: sharp } = await import("sharp");
  const pixels = await sharp(jpeg).greyscale().resize(9, 8, { fit: "fill" }).raw().toBuffer();
  let hash = 0n;
  for (let row = 0; row < 8; row++) {
    for (let column = 0; column < 8; column++) {
      hash = (hash << 1n) | (pixels[row * 9 + column + 1] > pixels[row * 9 + column] ? 1n : 0n);
    }
  }
  return hash;
}

export function hammingDistance(a: bigint, b: bigint) {
  let difference = a ^ b;
  let count = 0;
  while (difference) {
    count += Number(difference & 1n);
    difference >>= 1n;
  }
  return count;
}

/**
 * Decides whether a new device photo is worth checking. A photo nearly identical to the last photo that
 * was sent for checking in the same scan (a still camera) is skipped, but never for longer than recheckMs,
 * so a small change the fingerprint misses is still looked at regularly. Calibrated on ESP32 photos: a
 * still scene differs by 0-7 of 64 bits, any real change by 12 or more.
 */
export function similarityGate({ maxDistance = 5, recheckMs = 30000 }: { maxDistance?: number; recheckMs?: number } = {}) {
  const lastChecked = new Map<string, { captureId: string; fingerprint: bigint; at: number }>();
  return {
    decide(sessionId: string, captureId: string, fingerprint: bigint, now = Date.now()) {
      const previous = lastChecked.get(sessionId);
      const distance = previous ? hammingDistance(previous.fingerprint, fingerprint) : null;
      if (previous && distance !== null && distance <= maxDistance && now - previous.at < recheckMs) {
        return { check: false as const, distance, sameAs: previous.captureId };
      }
      lastChecked.set(sessionId, { captureId, fingerprint, at: now });
      return { check: true as const, distance, sameAs: null };
    },
  };
}
