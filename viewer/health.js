'use strict';
const VeyraHealth = (() => {
  const label = x => typeof x === 'string' && x.length > 0 && x.length <= 256;
  const count = x => Number.isSafeInteger(x) && x >= 0;
  const MAX_GROUPS = 256, MAX_TURNS = 512, COOLDOWN = 3;

  function create() {
    const groups = new Map();
    function add(row) {
      const task = row?.task;
      if (!label(row?.instance) || !label(task?.group) || !label(task.turn) ||
          !['completed', 'cancelled', 'failed'].includes(row.stage)) return null;
      const key = JSON.stringify([task.store||row.instance, task.group]);
      let state = groups.get(key);
      if (state) groups.delete(key);
      else {
        if (groups.size >= MAX_GROUPS) groups.delete(groups.keys().next().value);
        state = {input:0, output:0, coverage:0, attempts:0, turns:new Set(), last:{}};
      }
      groups.set(key, state);
      const alerts = [];
      function warn(kind, before, after) {
        if (state.last[kind] && state.attempts - state.last[kind] <= COOLDOWN) return;
        state.last[kind] = state.attempts;
        alerts.push({kind, before, after});
      }

      // Totals include reported retries; never infer missing samples from the branch.
      state.attempts++;
      const {input, output, cached} = row.usage || {};
      if (count(input) && count(output) && count(state.input + state.output + input + output)) {
        state.input += input;
        state.output += output;
        state.coverage++;
        const total = state.input + state.output;
        if (count(task.budget) && task.budget > 0 && !state.last.budget && total >= task.budget * 0.8)
          warn('budget', task.budget, total);
      }

      // Only an explicit edge to the immediately preceding valid turn can extend a run.
      const fresh = !state.turns.has(task.turn) && state.turns.size < MAX_TURNS;
      if (fresh) state.turns.add(task.turn);
      const valid = fresh && task.attempt === 1 && !task.orphan && label(row.model) &&
        row.stage === 'completed' && (task.parent == null || (label(task.parent) && task.parent !== task.turn));
      const prev = valid && state.prev?.model === row.model && state.prev.turn === task.parent ? state.prev : null;
      const cache = count(input) && input >= 1024 && count(cached) && cached <= input ? 100 * cached / input : null;
      const full = valid && row.transport === 'ws' && row.mode === 'full' && row.fullReason !== 'forced_http' && !row.fallback;
      const fullRun = full ? (prev?.fullRun || 0) + 1 : 0;
      const repeatRun = prev && (row.repeated ?? task.repeated) === true ? prev.repeatRun + 1 : 1;
      if (prev) {
        if (count(input) && count(prev.input) && prev.input > 0 && input - prev.input >= 4096 && input >= prev.input * 1.5)
          warn('growth', prev.input, input);
        if (cache !== null && prev.cache !== null && prev.cache - cache >= 40 - 1e-10)
          warn('cache', prev.cache, cache);
        if (fullRun === 3) warn('full', 0, 3);
        if (repeatRun === 3) warn('repeat', 0, 3);
      }
      state.prev = valid ? {turn:task.turn, model:row.model, input:count(input) ? input : null, cache, fullRun, repeatRun} : null;
      const {coverage, attempts} = state;
      return {input:state.input, output:state.output, coverage, attempts, alerts};
    }
    return {add};
  }
  return {create};
})();
if (typeof module !== 'undefined') module.exports = VeyraHealth;
