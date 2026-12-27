import { checkLimits, createCounter } from './limits.ts';
import { readRules } from './rules.ts';
import { createRun } from './run.ts';
import type { Guard, GuardOptions, Tools } from './types.ts';
import { vaultMaker } from './vault.ts';
import { onlyKnown } from './words.ts';

const FIVE_MINUTES = 5 * 60 * 1000;
/** Timers with a longer time fire at once */
const LONGEST_PATIENCE = 2 ** 31 - 1;

/** Checks the options now, so that a mistake in them does not open a door later */
export function createGuard<T extends Tools = Tools>(options: GuardOptions<NoInfer<T>>): Guard {
  onlyKnown('createGuard', options, ['rules', 'otherwise', 'ask', 'patience', 'log', 'hide', 'limits']);
  const { ask, log, limits, patience = FIVE_MINUTES } = options;
  if (!(typeof patience === 'number' && patience > 0 && patience <= LONGEST_PATIENCE)) throw new TypeError('patience must be a time in milliseconds, 24 days at most');
  const ruleOf = readRules(options);
  checkLimits(options);
  const newVault = vaultMaker(options.hide);
  return {
    start: (id = crypto.randomUUID()) => createRun({ id, ruleOf, vault: newVault(), count: createCounter(limits), ask, patience, log }),
  };
}
