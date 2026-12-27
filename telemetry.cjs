'use strict';
function telemetry(row){
 const {id,start,end,stage,status,reason,transport,mode,bytesIn,bytesOut,firstEventMs,reasoningMs,textMs,toolMs,remap}=row;
 return {schema:'veyra.request.v1',id,instance:row.instance,parentId:row.parentId??null,usage:row.usage??null,start,model:row.acceptedModel||null,stage,status,reason,
  transport:row.sentVia||null,mode:row.sentVia?mode:null,fallback:row.fallback||null,remap,
  ...(row.task?{task:row.task,repeated:row.repeated===true}:{}),
  ...(row.health?{health:row.health}:{}),
  ...(row.fullReason?{fullReason:row.fullReason}:{}),
  ...(row.diffKind?{diffKind:row.diffKind}:{}),
   ...(row.diffIndex!=null?{diffIndex:row.diffIndex}:{}),
  ...(row.toolBytesDelta!=null?{toolBytesDelta:row.toolBytesDelta}:{}),
  bytesIn,bytesOut,firstEventMs,reasoningMs,textMs,toolMs,totalMs:end-start};
}
module.exports={telemetry};
