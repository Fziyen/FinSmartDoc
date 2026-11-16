/**
 * Measures named pipeline stages (parse, chunk, embed, retrieve, generate …).
 * Timings feed `ingestion_runs` and `query_logs` (design rule 6).
 */
export type StageTimings<S extends string> = Partial<Record<S, number>>;

export interface Clock {
  now(): number;
}

export const systemClock: Clock = { now: () => performance.now() };

export class StageTimer<S extends string> {
  readonly #clock: Clock;
  readonly #startedAt: number;
  readonly #timings: StageTimings<S> = {};

  constructor(clock: Clock = systemClock) {
    this.#clock = clock;
    this.#startedAt = clock.now();
  }

  /** Runs `fn`, records its duration under `stage` (also when it throws), and returns its result. */
  async time<T>(stage: S, fn: () => Promise<T> | T): Promise<T> {
    const start = this.#clock.now();
    try {
      return await fn();
    } finally {
      this.#timings[stage] = Math.round(this.#clock.now() - start);
    }
  }

  get timings(): Readonly<StageTimings<S>> {
    return this.#timings;
  }

  totalMs(): number {
    return Math.round(this.#clock.now() - this.#startedAt);
  }
}
