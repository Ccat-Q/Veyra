'use strict';
const {createInterface}=require('node:readline');
const {summary}=require('./viewer/log.js');
async function inspect(stream){
 const stats=summary();
 for await(const line of createInterface({input:stream,crlfDelay:Infinity}))stats.add(line);
 return stats.result();
}
module.exports={inspect};
if(require.main===module)inspect(process.stdin).then(result=>{
 console.log(JSON.stringify(result,null,2));
 if(result.counts.invalid||!result.counts.requests)process.exitCode=1;
}).catch(()=>{console.error('Could not read telemetry');process.exitCode=1});
