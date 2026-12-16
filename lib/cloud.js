/* Vercel-only secrets and validation for Google Apps Script transport.
   Never import this from frontend app.js. */
const { timingSafeEqual } = require('node:crypto');
const KINDS = ['stationery','colors','combo'];

function respond(res, status, body) {
  res.setHeader('Cache-Control','no-store, max-age=0');
  res.setHeader('Content-Type','application/json; charset=utf-8');
  res.setHeader('X-Content-Type-Options','nosniff');
  return res.status(status).json(body);
}
function safeOrigin(req) {
  const origin=req.headers.origin;
  if(!origin)return true;
  try{return new URL(origin).host===req.headers.host;}catch(_){return false;}
}
function checkCode(provided,expected) {
  if(typeof provided!=='string'||typeof expected!=='string'||expected.length<12)return false;
  const a=Buffer.from(provided,'utf8'),b=Buffer.from(expected,'utf8');
  return a.length===b.length&&timingSafeEqual(a,b);
}
const isCount=(v,max=10000)=>Number.isSafeInteger(v)&&v>=0&&v<=max;
function sanitizeSession(s) {
  if(!s||typeof s!=='object'||Array.isArray(s))return null;
  const out={};
  for(const k of ['total','first','assisted','sessions','reviewTotal','reviewIndependent']) {
    if(!isCount(s[k]))return null;
    out[k]=s[k];
  }
  if(out.total!==8||out.sessions!==1||out.first>out.total||out.assisted>out.total-out.first||
     out.reviewTotal>3||out.reviewIndependent>out.reviewTotal)return null;
  out.byCategory={};out.bySkill={};
  let catTotal=0,catFirst=0,skillTotal=0,skillFirst=0;
  for(const kind of KINDS) {
    const row=s.byCategory?.[kind];
    if(!row||!isCount(row.total,8)||!isCount(row.first,8)||row.first>row.total)return null;
    out.byCategory[kind]={total:row.total,first:row.first};
    catTotal+=row.total;catFirst+=row.first;
  }
  if(catTotal!==out.total||catFirst!==out.first)return null;
  const skills=Object.entries(s.bySkill||{});
  if(skills.length>8)return null;
  for(const [key,row] of skills){
    if(!/^(stationery|colors|combo):[a-z][a-z0-9-]{0,50}$/.test(key)||
      !row||!isCount(row.total,8)||!isCount(row.first,8)||row.first>row.total)return null;
    out.bySkill[key]={total:row.total,first:row.first,label:key.split(':')[1].replaceAll('-',' ')};
    skillTotal+=row.total;skillFirst+=row.first;
  }
  if(skillTotal!==out.total||skillFirst!==out.first)return null;
  return out;
}
function cloudConfig(){
  const url=process.env.APPS_SCRIPT_URL||'';
  const secret=process.env.APPS_SCRIPT_TOKEN||'';
  const classroom=process.env.CLASSROOM_ID||'grade3';
  if(!/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(url)||
    secret.length<32||!/^[A-Za-z0-9_-]{2,40}$/.test(classroom))return null;
  return {url,secret,classroom};
}
async function cloudRequest(config,operation,payload={}){
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),18000);
  try{
    const response=await fetch(config.url,{
      method:'POST',redirect:'follow',
      headers:{'Content-Type':'text/plain;charset=utf-8'},
      body:JSON.stringify({op:operation,token:config.secret,classroomId:config.classroom,...payload}),
      signal:controller.signal
    });
    if(!response.ok)throw new Error(`Apps Script HTTP ${response.status}`);
    const type=response.headers.get('content-type')||'';
    // Google may return an HTML login/permission page when deployment access is misconfigured.
    if(!type.toLowerCase().includes('json'))throw new Error('Apps Script 沒有回傳 JSON；請確認公開存取與部署網址');
    const data=await response.json();
    if(!data||data.ok!==true)throw new Error('Apps Script 錯誤：'+String(data?.error||'unknown').slice(0,70));
    return data;
  }finally{clearTimeout(timer);}
}
function emptySummary(){
  return {total:0,first:0,assisted:0,sessions:0,reviewTotal:0,reviewIndependent:0,
    byCategory:Object.fromEntries(KINDS.map(k=>[k,{total:0,first:0}])),bySkill:{}};
}
module.exports={respond,safeOrigin,checkCode,sanitizeSession,cloudConfig,cloudRequest,emptySummary};
