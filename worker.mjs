const sources = Object.freeze({
  bluesky: 'https://public.api.bsky.app/xrpc/app.bsky.unspecced.getTrendingTopics?limit=20',
  mastodon: 'https://mastodon.social/api/v1/trends/tags?limit=20',
  mastodon_posts: 'https://mastodon.social/api/v1/trends/statuses?limit=20',
  lobsters: 'https://lobste.rs/hottest.json',
});
const headers={'content-type':'application/json; charset=UTF-8','cache-control':'private, no-store','x-content-type-options':'nosniff'};
const reply=(obj,status=200)=>new Response(JSON.stringify(obj),{status,headers});
function authorized(req, env){
  const k=env.SOSOOS_RELAY_TOKEN;
  if(typeof k!=='string'||!/^[a-f0-9]{64}$/.test(k))return false;
  const a=req.headers.get('Authorization') || '', b='Bearer '+k;
  if(a.length!==b.length)return false;
  let diff=0; for(let i=0;i<b.length;i++)diff|=a.charCodeAt(i)^b.charCodeAt(i);
  return diff===0;
}
function text(s){
  return typeof s==='string' ? [...s.replace(/<[^>]*>/g,' ').replace(/&(amp|lt|gt|quot|apos|nbsp|#39);/g,(_,k)=>({amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:' ','#39':"'"})[k]).replace(/[\s\p{Cc}]+/gu,' ').trim()].slice(0,140).join('') : '';
}
async function limitBody(response){
  const reader=response.body?.getReader(); if(!reader)throw Error('missing body');
  const decoder=new TextDecoder('utf-8',{fatal:true});
  let n=0,s='';
  try{
    for(;;){
      const {done,value}=await reader.read(); if(done)break;
      if((n+=value.byteLength)>1048576)throw Error('size');
      s+=decoder.decode(value,{stream:true});
    }
    s+=decoder.decode();
    return JSON.parse(s);
  }finally{await reader.cancel();}
}
function convert(id,doc){
  let entries=id==='bluesky'?doc?.topics:doc;
  if(!Array.isArray(entries))return [];
  const used=new Set();
  return entries.slice(0,40).flatMap((x,i)=>{
    if(!x||typeof x!=='object')return [];
    let label='',url='';
    if(id==='bluesky'){
      label=text(x.displayName||x.topic);
      if(typeof x.link==='string'&&/^\/(?:profile\/[\w.:-]+\/feed\/[\w.-]+|search\?q=[^#]+)$/.test(x.link))url='https://bsky.app'+x.link;
    }else if(id==='mastodon'){
      label=text(x.name); if(label)label='#'+label;
      if(typeof x.url==='string'&&/^https:\/\/mastodon\.social\/tags\/[\w.%~-]+$/u.test(x.url))url=x.url;
    }else if(id==='mastodon_posts'){
      label=text(x.content);
      const acct=x.account?.acct;
      if(x.visibility==='public'&&x.sensitive===false&&!x.spoiler_text&&typeof acct==='string'&&/^[A-Za-z0-9_.]+(?:@[A-Za-z0-9.-]+)?$/.test(acct)&&typeof x.id==='string'&&/^\d{1,30}$/.test(x.id))url='https://mastodon.social/@'+acct+'/'+x.id;
    }else if(id==='lobsters'){
      label=text(x.title);
      if(typeof x.short_id==='string'&&/^[a-z0-9]{6}$/.test(x.short_id))url='https://lobste.rs/s/'+x.short_id;
    }
    if(!label||!url||used.has(url))return [];
    used.add(url);return [{title:label,url,rank:i+1}];
  });
}
export default { async fetch(request,env){
  const url=new URL(request.url), path=url.pathname.match(/^\/v1\/source-snapshots\/([a-z_]+)\.json$/);
  if(request.method!=='GET'||!path||url.search||!Object.hasOwn(sources,path[1]))return reply({error:'not_found'},404);
  if(!authorized(request,env))return reply({error:'unauthorized'},401);
  const board=path[1], upstream=sources[board], fetched_at=Math.floor(Date.now()/1000);
  try{
    const response=await fetch(upstream,{headers:{accept:'application/json'},redirect:'error',signal:AbortSignal.timeout(7500)});
    if(!response.ok){await response.body?.cancel();return reply({error:'upstream_status'},502);}
    if(!/^application\/json\b/i.test(response.headers.get('content-type')||'')){await response.body?.cancel();return reply({error:'upstream_format'},502);}
    const items=convert(board,await limitBody(response));
    if(!items.length)return reply({error:'upstream_empty'},502);
    return reply({schema:1,board,upstream,fetched_at,items});
  }catch{return reply({error:'upstream_unavailable'},502);}
}};
