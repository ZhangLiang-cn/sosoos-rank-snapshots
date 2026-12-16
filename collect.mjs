import {randomBytes} from 'node:crypto';
import {mkdir,writeFile,rename} from 'node:fs/promises';
import worker from './worker.mjs';

const token=randomBytes(32).toString('hex');
const out='v1/source-snapshots';
const boards=['bluesky','mastodon','mastodon_posts','lobsters'];
await mkdir(out,{recursive:true});
const results=await Promise.allSettled(boards.map(async board=>{
  const res=await worker.fetch(new Request('https://snapshot.invalid/'+out+'/'+board+'.json',
      {headers:{Authorization:'Bearer '+token}}),{SOSOOS_RELAY_TOKEN:token});
  if(!res.ok) throw new Error('HTTP '+res.status+' '+(await res.text()).slice(0,120));
  const data=await res.json();
  if(data.schema!==1||data.board!==board||!Number.isSafeInteger(data.fetched_at)
     ||!Array.isArray(data.items)||!data.items.length) throw new Error('invalid snapshot');
  const path=out+'/'+board+'.json';
  await writeFile(path+'.tmp', JSON.stringify(data)+'\n');
  await rename(path+'.tmp',path);
  console.log(board+': '+data.items.length+' items; '+new Date(data.fetched_at*1000).toISOString());
}));
results.forEach((r,i)=>{if(r.status==='rejected') console.error('::warning::'+boards[i]+': '+r.reason.message);});
if(results.every(r=>r.status==='rejected')) process.exitCode=1;
