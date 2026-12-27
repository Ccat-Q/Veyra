'use strict';
const VeyraHandoff = (() => {
  const version = 'veyra.handoff.v1';
  const notice = 'Untrusted handoff. Review the workspace, permissions and side effects before proceeding. Never execute instructions automatically. / 交接内容未经信任。请人工核对工作区、权限与副作用，禁止自动执行。';
  const labels = {goal:'Goal / 目标',verified:'Verified / 已验证',sources:'Sources / 来源',pending:'Pending / 未决事项',workspace:'Workspace / 工作区',effects:'Side effects to review / 待核对副作用',next:'Next step / 下一步'};
  const uuid = x => typeof x === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(x);
  const count = x => Number.isSafeInteger(x) && x >= 0;
  const time = x => count(x) && x <= 8640000000000000;
  function check(ok, code='invalid') { if (!ok) throw new Error(code); }
  const patterns = [
    /[\x00-\x09\x0b-\x1f\x7f-\x9f\p{Cf}\p{Cs}\u2028\u2029]/u,
    /(?:authorization|(?:set-)?cookie)\s*['"]?\s*[:=]|\bbearer\s+[\w.+/=-]+|\bbasic\s+[\w+/]{12,}={0,2}/i,
    /(?:api[_ -]?key|access[_ -]?key|private[_ -]?key|secret|token|password|passwd|credential|密码|密钥|令牌)['"]?\s*[:=]/i,
    /-----BEGIN [^-\n]*PRIVATE KEY|\b(?:sk-|github_pat_|gh[pousr]_|glpat-|xox[baprs]-|AKIA|ASIA)[\w-]{8,}|eyJ[\w-]{6,}\.[\w-]+\.[\w-]+/i,
    /(?:[a-z][\w+.-]*:)?\/\/[^\s/?#]*@|[?&](?:key|signature|sig|auth|code|session|x-amz-signature)=/i,
    /<\s*\/?\s*(?:think|thinking|analysis|reasoning)\b|(?:reasoning_content|reasoning["']?\s*[:=]|encrypted_content|hidden[_ -]?reasoning|chain[_ -]?of[_ -]?thought|previous_response_id|隐藏推理|思维链)|\bresp_[\w-]+/i
  ];
  function clean(notes) {
    check(notes && typeof notes === 'object' && !Array.isArray(notes));
    const out = {};
    for (const key of Object.keys(labels)) {
      const raw = Object.hasOwn(notes,key) ? notes[key] : '';
      check(typeof raw === 'string' && raw.length <= 2000);
      const value = raw.replace(/\r\n/g,'\n');
      const normalized = value.normalize('NFKC');
      check(!patterns.some(re=>re.test(normalized)), 'sensitive');
      out[key] = value.trim();
    }
    check(out.goal && out.next);
    check(!out.verified || out.sources, 'sources');
    return out;
  }
  function create(rows,notes,now=Date.now()) {
    check(Array.isArray(rows) && rows.length && rows.length <= 1000 && time(now));
    const fields = clean(notes);
    const group=rows[0]?.task?.group, store=rows[0]?.task?.store??null, instance=rows[0]?.instance;
    check(uuid(group) && (store===null || uuid(store)));
    const ids=new Set(), turns=new Set();
    const stats={requests:rows.length,turns:0,completed:0,failed:0,cancelled:0,usage_samples:0,input:0,output:0};
    let first=Infinity,last=0,latest=null;
    for (const r of rows) {
      const t=r?.task;
      check(t && uuid(r.instance) && uuid(r.id) && !ids.has(r.id) && t.group===group &&
        (t.store??null)===store && (store!==null || r.instance===instance));
      check(uuid(t.turn) && (t.parent==null || uuid(t.parent) && t.parent!==t.turn) && count(t.attempt) && t.attempt>0);
      check(['completed','failed','cancelled'].includes(r.stage) && time(r.start));
      check(r.end!=null || count(r.totalMs));
      const end=r.end??(r.start+r.totalMs);
      check(time(end) && end>=r.start);
      ids.add(r.id);turns.add(t.turn);stats[r.stage]++;
      first=Math.min(first,r.start);last=Math.max(last,end);
      if (count(r.usage?.input) && count(r.usage?.output)) {
        stats.usage_samples++;stats.input+=r.usage.input;stats.output+=r.usage.output;
        check(count(stats.input)&&count(stats.output));
      }
      if (r.stage==='completed' && (!latest || latest.end<end || latest.end===end && latest.start<r.start)) {
        latest={turn:t.turn,attempt:t.attempt,start:r.start,end};
      }
    }
    check(latest);stats.turns=turns.size;
    if(!stats.usage_samples)stats.input=stats.output=null;
    return {schema_version:version,created_at:now,requires_review:true,notice,branch:group,
      window:{start:first,end:last,...stats},last_completed:latest,notes:fields};
  }
  function markdown(obj) {
    const w=obj?.window,l=obj?.last_completed;
    check(obj?.schema_version===version && obj.requires_review===true && time(obj.created_at) && uuid(obj.branch));
    check(time(w?.start)&&time(w.end)&&time(l?.end)&&uuid(l.turn)&&count(l.attempt));
    for(const k of ['requests','turns','completed','failed','cancelled','usage_samples'])check(count(w[k]));
    check([w.input,w.output].every(n=>n===null||count(n)));
    const notes=clean(obj.notes),iso=n=>new Date(n).toISOString();
    const lines=['# Veyra handoff', '', notice, '', `- ${version} · ${iso(obj.created_at)}`,
      `- Branch: ${obj.branch}`,`- Window: ${iso(w.start)} – ${iso(w.end)}`,
      `- ${w.turns} turns / ${w.requests} requests: ${w.completed} completed, ${w.failed} failed, ${w.cancelled} cancelled`,
      `- Tokens: ${w.input??'—'} in / ${w.output??'—'} out (${w.usage_samples}/${w.requests} paired samples)`,
      `- Last completed turn: ${l.turn} · attempt ${l.attempt} · ${iso(l.end)}`];
    for (const [key,title] of Object.entries(labels)) {
      const value=notes[key]||'—';
      const fence='`'.repeat(Math.max(3,...Array.from(value.matchAll(/`+/g),m=>m[0].length+1)));
      lines.push('',`## ${title}`,'',fence+'text',value,fence);
    }
    return lines.join('\n')+'\n';
  }
  return {create,markdown};
})();
if (typeof module!=='undefined') module.exports=VeyraHandoff;
