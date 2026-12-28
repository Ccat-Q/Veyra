'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {execFileSync} = require('node:child_process');

const repo = fs.realpathSync(path.resolve(__dirname, '..'));
const typed = ['sdk/index', 'sdk/embedded', 'sdk/events', 'sdk/internal/client', 'sdk/internal/embedded'];
const declarations = ['sdk/internal/branches.d.cts', 'sdk/internal/direct.d.cts'];
const runtime = [
  'sdk/internal/branches.cjs', 'sdk/internal/direct.cjs',
  'tasks.cjs', 'engine.cjs', 'telemetry.cjs', 'viewer/health.js', 'viewer/handoff.js', 'LICENSE',
];
const entries = {'.':'index', './client':'sdk/index', './embedded':'sdk/embedded'};
const files = [
  ...runtime, ...declarations,
  ...['index', ...typed].flatMap(base => [base+'.mjs', base+'.d.mts']),
];
const manifest = {
  name: 'veyra', version: '0.5.0-dev', license: 'Apache-2.0',
  description: 'Responses transport for AI agents: bridge client and embedded engine',
  repository: {type:'git', url:'git+https://github.com/Ccat-Q/Veyra.git'},
  engines: {node:'>=24'}, type:'commonjs', main:'./index.mjs', types:'./index.d.mts',
  exports: Object.fromEntries(Object.entries(entries).map(([key, base]) => [key, {
    types:`./${base}.d.mts`, import:`./${base}.mjs`, default:`./${base}.mjs`,
  }])),
  files,
};
const flags = ['--strict', '--target', 'es2023', '--module', 'nodenext', '--noEmitOnError'];
function put(base, name, content) {
  const dest = path.join(base, name);
  fs.mkdirSync(path.dirname(dest), {recursive:true});
  fs.writeFileSync(dest, content, {flag:'wx'});
}
function prepare(src) {
  // Resolve .mjs against .mts before compilation, including handwritten declaration imports.
  for (const name of [...typed.map(base=>base+'.mts'), ...declarations]) {
    const text = fs.readFileSync(path.join(repo,name),'utf8');
    put(src, name, text.replace(/(from\s+['"]\.[^'"\n]+)\.mts(?=['"])/g, '$1.mjs'));
  }
  put(src, 'index.mts', "export * from './sdk/index.mjs';\nexport * from './sdk/embedded.mjs';\n");
}
function run(cwd, command, args, capture=false) {
  return execFileSync(command,args,{
    cwd, encoding:'utf8', stdio: capture ? ['ignore','pipe','inherit'] : 'inherit',
    env: {...process.env, NODE_PATH:'', npm_config_ignore_scripts:'true', npm_config_audit:'false', npm_config_fund:'false'},
  });
}
function verifyFiles(actual) {
  assert.deepEqual(actual.sort(), [...files,'package.json'].sort(), 'unexpected SDK package contents');
}
function build(tmp, dest) {
  const src = path.join(tmp,'src'), pkg = path.join(tmp,'package'), app = path.join(tmp,'consumer');
  prepare(src);
  assert.equal(run(src,'tsc',['--version'],true).trim(),'Version 5.9.3');
  run(src, 'tsc', [...flags,'--declaration','--rootDir',src,'--outDir',pkg,'index.mts']);
  for (const name of runtime) put(pkg, name, fs.readFileSync(path.join(repo,name)));
  for (const name of declarations) put(pkg, name, fs.readFileSync(path.join(src,name)));
  put(pkg, 'package.json', JSON.stringify(manifest,null,2)+'\n');
  const [result] = JSON.parse(run(pkg, 'npm', ['pack','--offline','--ignore-scripts','--json','--pack-destination',tmp],true));
  assert.equal(result.filename,'veyra-0.5.0-dev.tgz');
  verifyFiles(result.files.map(file=>file.path));
  const archive = path.join(tmp,result.filename);
  put(app,'package.json','{"name":"veyra-smoke","private":true,"type":"module"}\n');
  for (const name of ['consumer.mts','smoke.mjs']) put(app,name,fs.readFileSync(path.join(__dirname,name)));
  run(app,'npm',['install','--offline','--ignore-scripts','--no-audit','--no-fund','--no-package-lock',archive]);
  assert.deepEqual(fs.readdirSync(path.join(app,'node_modules')).filter(name=>!name.startsWith('.')),['veyra']);
  run(app,'tsc',[...flags,'--noEmit','consumer.mts']);
  run(app,process.execPath,['smoke.mjs']);
  fs.mkdirSync(dest,{recursive:true});
  const target = path.join(dest,result.filename);
  fs.copyFileSync(archive,target,fs.constants.COPYFILE_EXCL);
  console.log(`SDK verified: ${target} (${result.files.length} files, ${result.size} bytes)`);
}
if (require.main===module) {
  assert.equal(process.versions.node.split('.')[0],'24');
  assert.equal(process.argv.length,3,'Expected destination directory');
  const tempRoot = fs.realpathSync(os.tmpdir());
  assert(tempRoot!==repo && !tempRoot.startsWith(repo+path.sep),'Temporary project must be outside the repository');
  const tmp = fs.mkdtempSync(path.join(tempRoot,'veyra-sdk-'));
  try { build(tmp,path.resolve(process.argv[2])); }
  finally {
    assert.equal(fs.realpathSync(tmp),tmp);
    assert.equal(path.dirname(tmp),tempRoot);
    assert(/^veyra-sdk-[A-Za-z0-9]{6}$/.test(path.basename(tmp)));
    fs.rmSync(tmp,{recursive:true});
  }
}
module.exports = {prepare,flags};
