const {timingSafeEqual}=require('node:crypto');
const {respond,safeOrigin,sanitizeSession,cloudConfig,cloudRequest}=require('../lib/cloud');
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
module.exports=async function handler(req,res){
  if(req.method!=='POST')return respond(res,405,{error:'只允許 POST'});
  if(!safeOrigin(req))return respond(res,403,{error:'來源不允許'});
  const cfg=cloudConfig(),expected=process.env.CLASSROOM_CODE||'';
  if(!cfg||expected.length<8)return respond(res,503,{error:'Google 試算表自動同步尚未完成設定。'});
  let body=req.body;
  if(typeof body==='string'){try{body=JSON.parse(body);}catch(_){return respond(res,400,{error:'JSON 格式不正確'});}}
  if(!body||typeof body!=='object'||JSON.stringify(body).length>6500)return respond(res,413,{error:'資料格式或大小不正確'});
  const provided=String(body.classCode||'').trim();
  const a=Buffer.from(provided,'utf8'),b=Buffer.from(expected,'utf8');
  if(a.length!==b.length||!timingSafeEqual(a,b))return respond(res,403,{error:'班級代碼不正確'});
  if(!uuid.test(body.sessionId||''))return respond(res,400,{error:'匿名任務編號不正確'});
  const summary=sanitizeSession(body.summary);
  if(!summary)return respond(res,400,{error:'任務統計格式或數值不正確'});
  try{
    const r=await cloudRequest(cfg,'append',{sessionId:body.sessionId,summary});
    return respond(res,200,{ok:true,duplicate:!!r.duplicate});
  }catch(e){
    console.error('Sheet sync unavailable',e.message);
    return respond(res,502,{error:'暫時無法同步試算表；資料已保留在此裝置，之後可重試。'});
  }
};
