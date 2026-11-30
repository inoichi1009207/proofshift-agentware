import fs from 'node:fs/promises';
import { constants } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const LIMIT=96*1024, NAME=/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}\.json$/, ID=/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/, HEX=/^[a-f0-9]{64}$/;
const sha = b=>createHash('sha256').update(b).digest('hex');
const decode = b=>JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(b));
const enoent = e=>e?.code==='ENOENT';
class Cancelled extends Error {}
const abort = new AbortController();
for(const sig of ['SIGINT','SIGTERM']) process.once(sig,()=>abort.abort());
function assert(x,msg){ if(!x) throw new Error(msg); }
function record(o){return !!o&&Object.getPrototypeOf(o)===Object.prototype;}
async function directory(root,id,create=false){
 const p=path.join(root,id); if(create) await fs.mkdir(p,{mode:0o700}).catch(e=>{if(e.code!=='EEXIST')throw e;});
 const s=await fs.lstat(p);
 assert(s.isDirectory()&&!s.isSymbolicLink(),id+' must be a real directory.');
 return p;
}
async function read(p){
 const h=await fs.open(p,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
 try{
  const s=await h.stat();
  assert(s.isFile() && s.size<=LIMIT,'Evidence is not a regular file or exceeds the 96 KiB limit.');
  const b=Buffer.alloc(s.size+1);let n=0;
  while(n<b.length){const v=await h.read(b,n,b.length-n,n);if(!v.bytesRead)break;n+=v.bytesRead;}
  const after=await h.stat();
  assert(n===s.size && s.size===after.size && s.mtimeMs===after.mtimeMs,'File changed while it was read.');
  return b.subarray(0,n);
 } finally {await h.close();}
}
async function checkpoint(root){
 if(abort.signal.aborted)throw new Cancelled('Signal received.');
 try{await fs.lstat(path.join(root,'STOP'));throw new Cancelled('STOP switch present.');}
 catch(e){if(!enoent(e))throw e;}
}
function manifest(b){
 const m=decode(b);
 assert(record(m)&&m.version===1&&typeof m.run==='string'&&ID.test(m.run),'Invalid manifest version or run ID.');
 assert(Array.isArray(m.evidence)&&m.evidence.length>0&&m.evidence.length<=40,'Expected between 1 and 40 evidence requests.');
 const files=new Set(),keys=new Set();
 for(const o of m.evidence){
  assert(record(o)&&typeof o.id==='string'&&ID.test(o.id),'Invalid evidence ID.');
  assert(typeof o.file==='string'&&NAME.test(o.file),'Evidence must be a single safe JSON filename.');
  assert(typeof o.sha256==='string'&&HEX.test(o.sha256),'Each request needs a lowercase SHA-256 digest.');
  assert(!files.has(o.file)&&!keys.has(o.id),'Duplicate evidence filename or ID.');
  files.add(o.file);keys.add(o.id);
 }
 return m;
}
function inspect(b,request,run){
 const observed=sha(b);let d;
 try{d=decode(b);}catch{return {status:'invalid',reason:'Evidence is not valid UTF-8 JSON.',observedSha256:observed};}
 if(!record(d)||d.version!==1||typeof d.run!=='string'||!ID.test(d.run)||typeof d.id!=='string'||!ID.test(d.id)||!record(d.result))
  return {status:'invalid',reason:'Record does not match receipt schema.',observedSha256:observed};
 if(d.id!==request.id)return {status:'invalid',reason:'Receipt ID does not match.',observedSha256:observed,observedRun:d.run};
 if(d.run!==run)return {status:'stale',reason:'Valid-looking receipt belongs to an earlier or different run.',observedSha256:observed,observedRun:d.run};
 if(observed!==request.sha256)return {status:'invalid',reason:'Receipt claims the correct run, but its bytes do not match the expected digest.',observedSha256:observed,observedRun:d.run};
 return {status:'valid',reason:'Run, receipt ID and expected digest all match.',observedSha256:observed,observedRun:d.run};
}
async function atomic(dir,name,data){
 const tmp=path.join(dir,'.'+randomUUID()+'.tmp');
 try{await fs.writeFile(tmp,data,{flag:'wx',mode:0o600});await fs.rename(tmp,path.join(dir,name));}
 finally{await fs.unlink(tmp).catch(e=>{if(!enoent(e))throw e;});}
}
async function pass(root){
 const trace=[], traceId=randomUUID();
 const emit=(event,data={})=>{
  trace.push({seq:trace.length+1,event,...data});
  if(event==='plan') console.log('  [live] intake → evidence checks → local handoff · cost $0');
  if(event==='manifest_verified') console.log('  [live] checked manifest: '+data.run+', '+data.count+' requested receipts');
  if(event==='evidence_checked') console.log('  [live] '+data.id+': '+data.status+' · '+data.reason);
  if(event==='stopped'||event==='input_refused') console.log('  [live] '+event+': '+data.reason);
 };
 let dir;
 try{dir=await directory(root,'out',true);}catch(e){throw new Error('Output directory unavailable: '+e.message);}
 const started=new Date().toISOString();
 let run=null,inputSha=null,items=[],decision='blocked';
 emit('plan',{actions:['read trusted manifest','bind each requested receipt to run and expected bytes','commit local handoff']});
 try{
   await checkpoint(root);
   const bytes=await read(path.join(root,'manifest.json'));
   inputSha=sha(bytes);const m=manifest(bytes);run=m.run;
   const input=await directory(root,'intake');
   emit('manifest_verified',{run,sha256:inputSha,count:m.evidence.length});
   for(const r of m.evidence){
    await checkpoint(root);
    let item;
    try{item=inspect(await read(path.join(input,r.file)),r,run);}
    catch(e){item=enoent(e)?{status:'absent',reason:'No receipt at the requested filename.'}:{status:'invalid',reason:e?.code==='ELOOP'?'Symbolic links are not accepted.':'Receipt could not be read as a bounded regular file.'};}
    const q={id:r.id,file:r.file,expectedSha256:r.sha256,...item};items.push(q);
    emit('evidence_checked',q);
   }
   await checkpoint(root);
   decision=items.every(x=>x.status==='valid')?'ready':'blocked';
 }catch(e){
  if(e instanceof Cancelled){decision='cancelled';emit('stopped',{reason:e.message});}
  else {decision='blocked';emit('input_refused',{reason:e.message.replaceAll(root,'[workspace]')});}
 }
 const summary={valid:0,stale:0,absent:0,invalid:0};
 for(const x of items)summary[x.status]++;
 const traceName='trace-'+traceId+'.ndjson';
 const handoff={schema:1,run,manifestSha256:inputSha,decision,summary,items,started,trace:traceName};
 emit('handoff_prepared',{run,decision,summary});
 await atomic(dir,traceName,trace.map(x=>JSON.stringify(x)).join('\n')+'\n');
 await atomic(dir,'handoff.json',JSON.stringify(handoff,null,2)+'\n');
 console.log('PROOFSHIFT  '+(run??'unknown')+'  '+decision.toUpperCase());
 console.log('  handoff: out/handoff.json  trace: out/'+traceName);
 return decision;
}
async function signature(root){
 const r=[];
 for(const name of ['manifest.json','STOP']){
   const s=await fs.lstat(path.join(root,name)).catch(e=>{if(!enoent(e))throw e;});
   r.push(s&&[s.ino,s.size,s.mtimeMs,s.ctimeMs]);
 }
 try{
   const p=await directory(root,'intake'), names=(await fs.readdir(p)).sort();
   assert(names.length<=200,'Intake exceeds 200 files.');
   for(const name of names){const s=await fs.lstat(path.join(p,name)).catch(e=>{if(!enoent(e))throw e;});r.push([name,s?.ino,s?.size,s?.mtimeMs,s?.ctimeMs]);}
 }catch(e){r.push(e.code??e.message);}
 return JSON.stringify(r);
}
async function main(){
 const args=process.argv.slice(2);
 assert(args.length===2||args.length===3,'Usage: node src/cli.mjs --workspace DIR [--watch]');
 assert(args[0]==='--workspace'&&(args.length===2||args[2]==='--watch'),'Usage: node src/cli.mjs --workspace DIR [--watch]');
 const root=await fs.realpath(args[1]);assert((await fs.stat(root)).isDirectory(),'Workspace not a directory.');
 if(args.length===2){const r=await pass(root);process.exitCode=r==='ready'?0:r==='cancelled'?3:2;return;}
 let prev='';
 while(!abort.signal.aborted){
   const s=await signature(root);
   if(s!==prev){prev=s;if(await pass(root)==='cancelled'){process.exitCode=3;return;}}
   await sleep(350,undefined,{signal:abort.signal}).catch(e=>{if(e.name!=='AbortError')throw e;});
 }
 await pass(root);
 process.exitCode=3;
}
main().catch(e=>{console.error('Proofshift:',e.message);process.exitCode=1;});
