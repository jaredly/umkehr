import {expect} from 'vitest';

// Wall-clock limits depend on the machine, so they are only enforced by `pnpm test:perf`.
// The surrounding tests still check behavior on every run.
export const expectWithinBudget = (elapsedMs: number, budgetMs: number) => {
    if (import.meta.env.PERF_BUDGETS !== '1') return;
    expect(elapsedMs).toBeLessThan(budgetMs);
};
