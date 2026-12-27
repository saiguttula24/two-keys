import { checkLog, createGuard, isNotDone } from 'two-keys';
import { askInTerminal, logToFile, readLog } from 'two-keys/node';

const guard = createGuard({ rules: { read: 'allow' }, ask: askInTerminal(), log: logToFile('log.jsonl') });
const run = guard.start();
if ((await run.call('read', {}, () => 'done')) !== 'done') throw new Error('An allowed call did not run');
// Standard input is no terminal here
if (!isNotDone(await run.call('pay', {}, () => 'done'))) throw new Error('A call ran without a person');
const check = await checkLog(readLog('log.jsonl'));
if (!check.ok || check.entries !== 4) throw new Error('The log is wrong');
