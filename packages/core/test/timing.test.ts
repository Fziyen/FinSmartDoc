import { describe, expect, it } from 'vitest';
import { StageTimer, type Clock } from '../src/timing.js';

function fakeClock(): Clock & { advance(ms: number): void } {
  let t = 0;
  return {
    now: () => t,
    advance(ms) {
      t += ms;
    },
  };
}

describe('StageTimer', () => {
  it('records each stage and the total', async () => {
    const clock = fakeClock();
    const timer = new StageTimer<'parse' | 'embed'>(clock);

    const result = await timer.time('parse', () => {
      clock.advance(12);
      return 'parsed';
    });
    await timer.time('embed', () => {
      clock.advance(30);
      return Promise.resolve();
    });

    expect(result).toBe('parsed');
    expect(timer.timings).toEqual({ parse: 12, embed: 30 });
    expect(timer.totalMs()).toBe(42);
  });

  it('records the duration even when the stage throws', async () => {
    const clock = fakeClock();
    const timer = new StageTimer<'generate'>(clock);

    await expect(
      timer.time('generate', () => {
        clock.advance(5);
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    expect(timer.timings.generate).toBe(5);
  });
});
