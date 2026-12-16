const {respond,safeOrigin,checkCode,cloudConfig,cloudRequest,emptySummary}=require('../lib/cloud');
module.exports=async function handler(req,res){
  if(req.method!=='POST')return respond(res,405,{error:'只允許 POST'});
  if(!safeOrigin(req))return respond(res,403,{error:'來源不允許'});
  if(!checkCode(req.headers['x-teacher-code'],process.env.TEACHER_ACCESS_CODE))
    return respond(res,401,{error:'教師存取碼不正確'});
  const cfg=cloudConfig();if(!cfg)return respond(res,503,{error:'Google 試算表尚未完成設定'});
  try{
    const r=await cloudRequest(cfg,'summary');
    const s=r.summary||emptySummary();
    return respond(res,200,{summary:s,sessionCount:Number(r.sessionCount)||0,partial:!!r.partial});
  }catch(e){
    console.error('Sheet summary unavailable',e.message);
    return respond(res,502,{error:'無法取得試算表統計，請檢查 Apps Script 部署及設定'});
  }
};
