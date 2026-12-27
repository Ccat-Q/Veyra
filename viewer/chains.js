'use strict';
const VeyraChains = (() => {
  const label = value => typeof value === 'string' && value.trim().length > 0;
  const tokenCount = value => Number.isSafeInteger(value) && value >= 0;

  function eligible(row) {
    return row && row.stage === 'completed' && row.transport === 'ws' &&
      label(row.instance) && label(row.model) &&
      ((row.mode === 'full' && row.parentId == null) ||
       (row.mode === 'delta' && label(row.parentId) && row.parentId !== row.id));
  }

  function build(rows) {
    // Keep a tombstone for every ambiguous ID: present-but-invalid is not a window gap.
    const byId = new Map();
    for (const row of rows) {
      if (label(row?.id)) byId.set(row.id, byId.has(row.id) ? null : row);
    }

    const next = new Map();
    for (const row of byId.values()) {
      if (!eligible(row) || row.mode !== 'delta') continue;
      const parent = byId.get(row.parentId);
      if (parent !== undefined && (!eligible(parent) || row.instance !== parent.instance || row.model !== parent.model)) continue;
      next.set(row.parentId, next.has(row.parentId) ? null : row);
    }

    const chains = [];
    let unlinked = rows.length;
    // Unique predecessors make rooted paths disjoint. Cycles have no root.
    for (const root of byId.values()) {
      if (!eligible(root)) continue;
      const partial = root.mode === 'delta';
      if (partial && (byId.has(root.parentId) || next.get(root.parentId) !== root)) continue;
      const path = [];
      let input = 0, cached = 0, coverage = 0, row = root;
      while (row) {
        path.push(row);
        const usage = row.usage;
        if (tokenCount(usage?.input) && tokenCount(usage?.cached) && usage.cached <= usage.input) {
          input += usage.input;
          cached += usage.cached;
          coverage++;
        }
        row = next.get(row.id);
      }
      // null marks a fork, unlike undefined which is an ordinary leaf.
      if (row === null || path.length < 2) continue;
      chains.push({rows: path, partial, cacheRate: input ? cached / input : null, coverage});
      unlinked -= path.length;
    }
    return {chains, unlinked};
  }
  return {build};
})();
if (typeof module !== 'undefined') module.exports = VeyraChains;
