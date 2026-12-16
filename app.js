/* English Supply Detective - offline-first, listening-first.
   No external question-bank fetch, no AI coach button, no mission picker.
   Student activities are rule-based; Gemini is available only for teacher advice. */
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const STORE = 'esd-simple-progress-v2';
  const BANK_STORE = 'esd-simple-bank-v2';
  const CONSENT_STORE = 'esd-classroom-sync-v1';
  const OUTBOX_STORE = 'esd-classroom-outbox-v1';
  const syncPreference = loadSyncPreference();
  function loadSyncPreference(){
    try{const data=JSON.parse(localStorage.getItem(CONSENT_STORE)||'null');return {enabled:data?.enabled===true,classCode:typeof data?.classCode==='string'?data.classCode.slice(0,48):''};}
    catch(_){return {enabled:false,classCode:''};}
  }
  const syncStatus = () => document.getElementById('syncStatus');
  function updateSyncStatus(text){if(syncStatus())syncStatus().textContent=text;}
  function syncConfig(){return {enabled:document.getElementById('syncConsent').checked, classCode:document.getElementById('classCodeInput').value.trim()};}
  function saveSyncConfig(){
    const x=syncConfig();
    try{localStorage.setItem(CONSENT_STORE,JSON.stringify(x));}catch(_){}
    if(!x.enabled)updateSyncStatus('雲端同步已關閉；之前已上傳的紀錄不會自動刪除，未傳送的待同步項目將保留在本機。');
    else if(!/^[A-Za-z0-9_-]{8,48}$/.test(x.classCode))updateSyncStatus('請輸入老師提供的有效班級代碼（8–48 字元）。');
    else {updateSyncStatus('匿名同步已開啟：每次完成任務會自動上傳本次統計。');flushOutbox();}
  }
  // Send only one completed mission, never the browser's cumulative progress.
  function sessionCloudStats(base,rev){
    const cats=Object.fromEntries(['stationery','colors','combo'].map(k=>[k,{total:0,first:0}]));
    const skills={};
    for(const r of base){
      cats[r.kind].total++;if(r.independent)cats[r.kind].first++;
      const key=`${r.kind}:${r.id}`;
      const s=skills[key]||(skills[key]={total:0,first:0});
      s.total++;if(r.independent)s.first++;
    }
    return {total:base.length,first:base.filter(r=>r.independent).length,
      assisted:base.filter(r=>r.wasCorrect&&!r.independent).length,sessions:1,
      reviewTotal:rev.length,reviewIndependent:rev.filter(r=>r.independent).length,
      byCategory:cats,bySkill:skills};
  }
  function newSessionId(){
    if(crypto?.randomUUID)return crypto.randomUUID();
    const a=new Uint8Array(16);crypto.getRandomValues(a);a[6]=(a[6]&15)|64;a[8]=(a[8]&63)|128;
    const s=[...a].map(x=>x.toString(16).padStart(2,'0')).join('');
    return `${s.slice(0,8)}-${s.slice(8,12)}-${s.slice(12,16)}-${s.slice(16,20)}-${s.slice(20)}`;
  }
  function currentOutbox(){try{const x=JSON.parse(localStorage.getItem(OUTBOX_STORE)||'[]');return Array.isArray(x)?x.slice(0,30):[];}catch(_){return [];}}
  function saveOutbox(rows){try{localStorage.setItem(OUTBOX_STORE,JSON.stringify(rows.slice(-30)));}catch(_){}}
  let flushing = false;
  function queueCloudSession(base,rev){
    const x=syncConfig();
    if(!x.enabled)return;
    if(!/^[A-Za-z0-9_-]{8,48}$/.test(x.classCode)){updateSyncStatus('尚未設定有效班級代碼，這次沒有上傳。');return;}
    const q=currentOutbox();
    // Drop earlier pending entries if the cap is reached: user sees the warning.
    if(q.length>=30)updateSyncStatus('離線待同步已達 30 筆；最舊的未上傳紀錄會被移除。');
    q.push({sessionId:newSessionId(),classCode:x.classCode,summary:sessionCloudStats(base,rev)});
    saveOutbox(q);flushOutbox();
  }
  async function flushOutbox(){
    if(flushing || !syncConfig().enabled || location.protocol==='file:')return;
    const code=syncConfig().classCode;
    if(!/^[A-Za-z0-9_-]{8,48}$/.test(code))return;
    flushing=true;
    try{
      let q=currentOutbox();
      for(const entry of [...q]){
        if(entry.classCode!==code){updateSyncStatus('班級代碼已更換，舊班級待同步資料未上傳。');continue;}
        const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),18000);
        try{
          const r=await fetch('/api/submit-session',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(entry),signal:controller.signal});
          const response=await r.json().catch(()=>({}));
          if(!r.ok)throw Error(response.error||`HTTP ${r.status}`);
          q=q.filter(x=>x.sessionId!==entry.sessionId);saveOutbox(q);
          updateSyncStatus('✅ 已自動同步本次匿名答題統計。');
        }finally{clearTimeout(timer);}
      }
    }catch(err){updateSyncStatus(`暫時無法同步，已保存匿名待同步資料；下次使用時會重試。${err.message?'（'+String(err.message).slice(0,70)+'）':''}`);}
    finally{flushing=false;}
  }

  const DEFAULT_BANK = {
    stationery: [
      {id:'pen',en:'pen',zh:'原子筆',emoji:'🖊️'},
      {id:'pencil',en:'pencil',zh:'鉛筆',emoji:'✏️'},
      {id:'book',en:'book',zh:'書本',emoji:'📘'},
      {id:'ruler',en:'ruler',zh:'尺',emoji:'📏'},
      {id:'eraser',en:'eraser',zh:'橡皮擦',emoji:'🧽'},
      {id:'bag',en:'school bag',zh:'書包',emoji:'🎒'}
    ],
    colors: [
      {id:'red',en:'red',zh:'紅色',hex:'#ed6960'},
      {id:'blue',en:'blue',zh:'藍色',hex:'#4c91dc'},
      {id:'yellow',en:'yellow',zh:'黃色',hex:'#f1c453'},
      {id:'green',en:'green',zh:'綠色',hex:'#63ae81'},
      {id:'purple',en:'purple',zh:'紫色',hex:'#9f7bc6'},
      {id:'orange',en:'orange',zh:'橘色',hex:'#f0a45d'}
    ]
  };
  const NEW_PROGRESS = () => ({total:0,first:0,assisted:0,sessions:0,reviewTotal:0,reviewIndependent:0,byCategory:{},bySkill:{},history:[]});
  const load = key => { try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch (_) { return null; } };
  const save = (key,val) => { try { localStorage.setItem(key, JSON.stringify(val)); } catch (_) {} };
  const pick = a => a[Math.floor(Math.random()*a.length)];
  const shuffle = a => { const x=[...a];for(let i=x.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[x[i],x[j]]=[x[j],x[i]];}return x; };
  const normalize = x => String(x||'').toLowerCase().replace(/[^a-z\s]/g,'').replace(/\s+/g,' ').trim();
  const labels = {stationery:'文具',colors:'顏色',combo:'綜合'};
  let bank = DEFAULT_BANK;
  let progress = {...NEW_PROGRESS(),...(load(STORE)||{})};
  let game = null;
  let recognition = null;
  try { const existing = load(BANK_STORE); if(existing)bank = validateBank(existing); } catch (_) {}

  function validateBank(raw) {
    if(!raw || !Array.isArray(raw.stationery) || !Array.isArray(raw.colors)) throw Error('必須有 stationery 和 colors 清單。');
    const valid = (arr,name) => {
      if(arr.length<4 || arr.length>30) throw Error(`${name} 需有 4–30 筆資料。`);
      const ids = new Set();
      return arr.map(row => {
        if(!row || typeof row !== 'object')throw Error('題庫項目有誤。');
        const id=String(row.id||'').trim().toLowerCase(), en=String(row.en||'').trim(), zh=String(row.zh||'').trim();
        if(!/^[a-z][a-z0-9-]{0,24}$/.test(id) || ids.has(id) || !/^[a-z ]{1,30}$/i.test(en) || !zh || zh.length>18)throw Error(`${name} 有重複或不合法資料。`);
        ids.add(id);
        return {id,en,zh,...(name==='stationery'?{emoji:String(row.emoji||'📦').slice(0,6)}:{hex:String(row.hex||'')})};
      });
    };
    const stationery=valid(raw.stationery,'stationery'),colors=valid(raw.colors,'colors');
    if(colors.some(c=>!/^#[0-9a-fA-F]{6}$/.test(c.hex))) throw Error('顏色請使用 #RRGGBB 格式。');
    return {stationery,colors};
  }
  function show(page){
    document.querySelectorAll('.page').forEach(el=>el.classList.toggle('active',el.id===page+'Page'));
    document.querySelectorAll('.nav-btn').forEach(el=>el.classList.toggle('active',el.dataset.page===page || (page==='game'&&el.dataset.page==='home') || (page==='result'&&el.dataset.page==='progress')));
    if(page==='progress')renderProgress();
    if(page==='teacher'){refreshBankLabel();renderTeacherDashboard();}else $('teacherCodeInput').value='';
    window.scrollTo({top:0,behavior:'instant'});
  }
  document.querySelectorAll('[data-page]').forEach(el=>el.addEventListener('click',()=>{stopVoice();cancelSpeech();show(el.dataset.page); }));
  $('homeLink').addEventListener('click',e=>{e.preventDefault();stopVoice();cancelSpeech();show('home');});
  $('exitGame').addEventListener('click',()=>{stopVoice();cancelSpeech();show('home');});

  function itemScore(kind,id){
    const s = progress.bySkill[`${kind}:${id}`];
    if(!s||!s.total)return 0.5;
    return s.first/s.total;
  }
  function makeQuestion(kind,used=new Set(),targetId=null){
    const pool=kind==='stationery'?bank.stationery.map(item=>({id:item.id,item,color:null})):
      kind==='colors'?bank.colors.map(item=>({id:item.id,item,color:null})):
      bank.colors.flatMap(color=>bank.stationery.map(item=>({id:`${color.id}-${item.id}`,item,color})));
    let target;
    if(targetId)target=pool.find(x=>x.id===targetId);
    if(!target){
      const ranked=pool.map(x=>({x,priority:(used.has(`${kind}:${x.id}`)?4:0)+itemScore(kind,x.id)*1.3+Math.random()*0.4})).sort((a,b)=>a.priority-b.priority);
      target=pick(ranked.slice(0,Math.min(3,ranked.length))).x;
    }
    used.add(`${kind}:${target.id}`);
    const q={kind,id:target.id,item:target.item,color:target.color,answerId:target.id};
    q.prompt=kind==='stationery'?`Find the ${q.item.en}!`:
      kind==='colors'?`Find ${q.item.en}!`:
      `Find the ${q.color.en} ${q.item.en}!`;
    const choices=[{id:q.id,item:q.item,color:q.color}];
    if(kind==='stationery'||kind==='colors'){
      const others=shuffle((kind==='stationery'?bank.stationery:bank.colors).filter(x=>x.id!==target.id)).slice(0,3);
      choices.push(...others.map(item=>({id:item.id,item,color:null})));
    }else{
      const altColor=pick(bank.colors.filter(c=>c.id!==q.color.id));
      const altItem=pick(bank.stationery.filter(s=>s.id!==q.item.id));
      choices.push({id:`${altColor.id}-${q.item.id}`,item:q.item,color:altColor});
      choices.push({id:`${q.color.id}-${altItem.id}`,item:altItem,color:q.color});
      choices.push({id:`${altColor.id}-${altItem.id}`,item:altItem,color:altColor});
    }
    q.choices=shuffle(choices);
    return q;
  }
  function standardQuestions(){
    const used=new Set();
    // Fixed learning progression; randomized targets/positions, not selectable 'levels'.
    return [...shuffle(['stationery','stationery','stationery']).map(k=>makeQuestion(k,used)),
      ...shuffle(['colors','colors']).map(k=>makeQuestion(k,used)),
      ...shuffle(['combo','combo','combo']).map(k=>makeQuestion(k,used))];
  }
  function weakQuestions(){
    const records=Object.entries(progress.bySkill||{}).filter(([key,s])=>s?.total>0&&s.first/s.total<0.85)
      .sort((a,b)=>(a[1].first/a[1].total)-(b[1].first/b[1].total)).slice(0,8);
    const used=new Set();
    if(!records.length)return standardQuestions();
    return [...records.map(([key])=>{
      const split=key.indexOf(':');return makeQuestion(key.slice(0,split),used,key.slice(split+1));
    }), ...standardQuestions()].slice(0,8);
  }
  function start(practiceWeak=false){
    stopVoice();cancelSpeech();
    game={phase:'main',questions:practiceWeak?weakQuestions():standardQuestions(),index:0,
      baseResults:[],reviewResults:[],reviewQuestions:[],attempts:0,hintLevel:0,textHelp:false,
      answered:false,disabled:false,questionToken:0};
    show('game');renderQuestion();
  }
  $('startBtn').addEventListener('click',()=>start(false));
  $('againBtn').addEventListener('click',()=>start(false));
  $('practiceWeakBtn').addEventListener('click',()=>start(true));
  $('viewProgressBtn').addEventListener('click',()=>show('progress'));
  const current=()=>game?.questions[game.index];
  const enOf=q=>q.kind==='combo'?`${q.color.en} ${q.item.en}`:q.item.en;
  const zhOf=q=>q.kind==='combo'?`${q.color.zh}${q.item.zh}`:q.item.zh;
  const supportsSpeech='speechSynthesis' in window && typeof SpeechSynthesisUtterance!=='undefined';
  function cancelSpeech(){ if(supportsSpeech){try{speechSynthesis.cancel();}catch(_){}} }
  function speak(text){
    if(!supportsSpeech){showText('目前瀏覽器不支援語音，已改用文字協助。');return;}
    try{
      cancelSpeech();const u=new SpeechSynthesisUtterance(text);
      u.lang='en-US';u.rate=.78;u.pitch=1.02;
      u.onerror=()=>{if(!game?.answered)showText('語音無法播放，已改用文字協助。');};
      speechSynthesis.speak(u);
    }catch(_){showText('語音無法播放，已改用文字協助。');}
  }
  function showText(message='已顯示文字題目；這題會記為使用協助。'){
    if(!game||game.answered)return;
    game.textHelp=true;
    $('promptAid').hidden=false;$('promptAid').textContent=current().prompt;
    $('revealPromptBtn').hidden=true;$('chinesePrompt').textContent=message;
  }
  $('revealPromptBtn').addEventListener('click',()=>showText());
  $('speakBtn').addEventListener('click',()=>{if(current()&&!game.answered)speak(current().prompt);});
  function renderChoice(q,ch,index){
    const b=document.createElement('button');b.type='button';b.className='choice';b.dataset.answer=ch.id;
    const visual=document.createElement('span');visual.setAttribute('aria-hidden','true');
    if(q.kind==='colors'){
      visual.className='color-symbol';visual.style.background=ch.item.hex;
    }else if(q.kind==='stationery'){
      visual.className='answer-symbol';visual.textContent=ch.item.emoji;
    }else{
      visual.className='combo-symbol';visual.style.background=ch.color.hex;visual.textContent=ch.item.emoji;
    }
    b.appendChild(visual);
    const num=document.createElement('span');num.className='choice-caption';num.textContent=`選項 ${index+1}`;b.appendChild(num);
    const optionZh=q.kind==='combo'?`${ch.color.zh}${ch.item.zh}`:ch.item.zh;
    b.setAttribute('aria-label',`選項 ${index+1}：${optionZh}`);
    b.addEventListener('click',()=>choose(ch.id,b));
    return b;
  }
  function renderQuestion(){
    stopVoice();cancelSpeech();
    const q=current();if(!q){completeMission();return;}
    game.questionToken++;game.attempts=0;game.hintLevel=0;game.textHelp=false;game.answered=false;
    $('roundLabel').textContent=game.phase==='review'?'REVIEW · 弱點複習':'DETECTIVE MISSION';
    $('questionIndex').textContent=`${game.phase==='review'?'複習':'正式'}第 ${game.index+1} 題 / 共 ${game.questions.length} 題`;
    $('pointsLabel').textContent=`⭐ 首次答對 ${game.baseResults.filter(r=>r.independent).length} 題`;
    $('progressFill').style.width=`${game.index/game.questions.length*100}%`;
    $('categoryBadge').textContent=labels[q.kind]+'聽辨';
    $('gameTitle').textContent='Listen and choose!'; // no answer-leaking text
    $('chinesePrompt').textContent='先按播放英文，再選出你聽到的圖片或顏色。';
    $('promptAid').hidden=true;$('promptAid').textContent='';$('revealPromptBtn').hidden=false;
    $('nextBtn').hidden=true;$('hintBox').hidden=true;$('hintBox').textContent='';
    $('hintBtn').disabled=false;$('feedback').textContent='';$('feedback').className='feedback';
    $('voiceStatus').textContent='';$('voiceBtn').disabled=false;
    const grid=$('choiceGrid');grid.replaceChildren();q.choices.forEach((c,i)=>grid.appendChild(renderChoice(q,c,i)));
    if(!supportsSpeech)showText('裝置不支援語音播放，已改用文字題目。');
  }
  function markAnswers(q,wrong=null){
    document.querySelectorAll('#choiceGrid .choice').forEach(b=>{
      b.disabled=true;
      if(b.dataset.answer===q.answerId){b.classList.add('correct');const mark=document.createElement('span');mark.className='choice-indicator';mark.textContent='✓';b.appendChild(mark);}
      else if(wrong===b)b.classList.add('wrong');
    });
  }
  function recordAnswer(wasCorrect){
    const q=current();if(!q||game.answered)return;
    game.answered=true;
    const independent=wasCorrect&&game.attempts===1&&game.hintLevel===0&&!game.textHelp;
    const result={kind:q.kind,id:q.id,label:enOf(q),zh:zhOf(q),independent,wasCorrect,
      hints:game.hintLevel,textHelp:game.textHelp,wrongCount:game.attempts-(wasCorrect?1:0)};
    (game.phase==='main'?game.baseResults:game.reviewResults).push(result);
    $('hintBtn').disabled=true;$('voiceBtn').disabled=true;
    $('nextBtn').hidden=false;
    $('nextBtn').textContent=game.index===game.questions.length-1?(game.phase==='main'?'完成本輪 →':'查看學習成果 →'):'下一題 →';
    return result;
  }
  function choose(id,btn){
    if(!game||game.answered)return;
    const q=current();game.attempts++;
    if(id===q.answerId){
      const r=recordAnswer(true);markAnswers(q);
      $('feedback').className='feedback success';
      $('feedback').textContent=r.independent?`Great! 第一次就找到了 ${enOf(q)}！`:`找到了 ${enOf(q)}（${zhOf(q)}）。願意再試很棒！`;
    }else{
      btn.classList.add('wrong');
      window.setTimeout(()=>btn.classList.remove('wrong'),600);
      if(game.attempts>=3){
        recordAnswer(false);markAnswers(q,btn);
        $('feedback').className='feedback error';
        $('feedback').textContent=`我們一起看答案：${enOf(q)}（${zhOf(q)}）。待會再練習一次！`;
      }else{
        $('feedback').className='feedback error';
        $('feedback').textContent='再試一次！可以重播英文，或使用提示。';
      }
    }
  }
  function eliminateWrong(q){
    const wrong=[...document.querySelectorAll('#choiceGrid .choice')].filter(b=>b.dataset.answer!==q.answerId&&!b.disabled);
    if(!wrong.length)return;
    const b=pick(wrong);b.disabled=true;b.classList.add('eliminated');
  }
  $('hintBtn').addEventListener('click',()=>{
    if(!game||game.answered)return;
    const q=current();game.hintLevel=Math.min(3,game.hintLevel+1);
    $('hintBox').hidden=false;
    if(game.hintLevel===1){
      $('hintBox').textContent='提示 1 / 3：再聽一次英文題目，這裡不會直接顯示答案。';
      speak(q.prompt);
    }else if(game.hintLevel===2){
      eliminateWrong(q);
      $('hintBox').textContent='提示 2 / 3：已幫你排除一個錯誤選項。再聽一遍、看看剩下的圖片！';
    }else{
      recordAnswer(false);markAnswers(q);
      $('hintBox').textContent=`提示 3 / 3：正確答案是 ${enOf(q)}（${zhOf(q)}）。先看示範，複習時再自己試！`;
      $('feedback').className='feedback error';$('feedback').textContent='找到線索了！下一次會再試著自己完成。';
    }
  });
  $('nextBtn').addEventListener('click',()=>{
    if(!game||!game.answered)return;
    game.index++;
    if(game.index<game.questions.length){renderQuestion();return;}
    if(game.phase==='main'){
      const missed=game.baseResults.filter(r=>!r.independent)
        .sort((a,b)=>(b.wrongCount+b.hints)-(a.wrongCount+a.hints)).slice(0,3);
      if(missed.length){
        const used=new Set();game.questions=missed.map(r=>makeQuestion(r.kind,used,r.id));
        game.phase='review';game.index=0;renderQuestion();
        $('chinesePrompt').textContent='現在是自動複習：看看能不能不用提示，就自己答對！';
        return;
      }
    }
    completeMission();
  });
  function completeMission(){
    if(!game)return;
    const base=game.baseResults, rev=game.reviewResults;
    for(const r of base){
      progress.total++;
      if(r.independent)progress.first++;
      else if(r.wasCorrect)progress.assisted++;
      const cat=progress.byCategory[r.kind]||(progress.byCategory[r.kind]={total:0,first:0});
      cat.total++;if(r.independent)cat.first++;
      const key=`${r.kind}:${r.id}`,stat=progress.bySkill[key]||(progress.bySkill[key]={total:0,first:0,label:r.label});
      stat.total++;if(r.independent)stat.first++;stat.label=r.label;
    }
    progress.sessions++;
    progress.reviewTotal+=rev.length;
    progress.reviewIndependent+=rev.filter(r=>r.independent).length;
    progress.history.unshift({date:new Date().toISOString(),first:base.filter(r=>r.independent).length,total:base.length,reviewTotal:rev.length,reviewFirst:rev.filter(r=>r.independent).length});
    progress.history=progress.history.slice(0,50);save(STORE,progress);
    queueCloudSession(base,rev);
    $('resultCorrect').textContent=`${base.filter(r=>r.independent).length} / ${base.length}`;
    $('resultAssisted').textContent=String(base.filter(r=>r.wasCorrect&&!r.independent).length);
    $('resultReview').textContent=`${rev.filter(r=>r.independent).length} / ${rev.length}`;
    $('resultLead').textContent=rev.length?'你完成了正式任務，也挑戰了弱點複習！':'正式題全部獨立答對，今天不需要額外複習！';
    const toPractice=new Set(base.filter(r=>!r.independent).map(r=>r.label));
    for(const r of rev.filter(r=>r.independent))toPractice.delete(r.label);
    $('reviewText').textContent=toPractice.size?`下一次可以再練習：${[...toPractice].join('、')}。`:'這次沒有未掌握的詞彙，真棒！';
    stopVoice();cancelSpeech();show('result');
  }
  function renderProgress(){
    $('totalAnswers').textContent=String(progress.total);
    $('firstAccuracy').textContent=progress.total?Math.round(progress.first/progress.total*100)+'%':'—';
    $('sessionCount').textContent=String(progress.sessions);
    const stats=$('categoryStats');stats.replaceChildren();
    for(const kind of ['stationery','colors','combo']){
      const s=progress.byCategory[kind]||{total:0,first:0},pct=s.total?Math.round(s.first/s.total*100):0;
      const row=document.createElement('div');row.className='chart-row';
      const head=document.createElement('div');head.className='chart-head';
      const name=document.createElement('span');name.textContent=labels[kind];
      const val=document.createElement('span');val.textContent=s.total?`${pct}%`:'尚未挑戰';head.append(name,val);
      const track=document.createElement('div');track.className='chart-track';
      const bar=document.createElement('div');bar.className='chart-bar';bar.style.width=pct+'%';track.append(bar);
      row.append(head,track);stats.append(row);
    }
    const list=$('reviewList');list.replaceChildren();
    const needs=Object.values(progress.bySkill).filter(s=>s?.total>0&&s.first/s.total<.85)
      .sort((a,b)=>a.first/a.total-b.first/b.total).slice(0,8);
    if(!needs.length){const p=document.createElement('p');p.textContent=progress.total?'目前沒有特別需要加強的單字，繼續保持！':'先完成一次任務，這裡就會顯示複習建議。';list.append(p);}
    else needs.forEach(s=>{const item=document.createElement('span');item.className='review-pill';item.textContent=s.label;list.append(item);});
  }
  function refreshBankLabel(){ $('bankStatus').textContent=load(BANK_STORE)?`已匯入自訂題庫：${bank.stationery.length} 種文具、${bank.colors.length} 種顏色。`:`目前使用內建題庫：${bank.stationery.length} 種文具、${bank.colors.length} 種顏色。`; }
  $('downloadBankBtn').addEventListener('click',()=>{
    const blob=new Blob([JSON.stringify(DEFAULT_BANK,null,2)],{type:'application/json;charset=utf-8'});
    const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='supply-detective-bank.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),500);
  });
  $('bankUpload').addEventListener('change',async e=>{
    const f=e.target.files?.[0];if(!f)return;
    try{if(f.size>120000)throw Error('題庫超過 120 KB。');const raw=JSON.parse(await f.text());bank=validateBank(raw);save(BANK_STORE,bank);refreshBankLabel();$('bankStatus').textContent+=' 匯入成功！';}
    catch(err){$('bankStatus').textContent='匯入失敗：'+err.message;}
    e.target.value='';
  });
  $('resetBankBtn').addEventListener('click',()=>{bank=DEFAULT_BANK;try{localStorage.removeItem(BANK_STORE)}catch(_){}refreshBankLabel();});
  $('clearProgressBtn').addEventListener('click',()=>{
    if(!confirm('確定要清除這個瀏覽器的學習紀錄嗎？'))return;
    progress=NEW_PROGRESS();save(STORE,progress);$('clearProgressBtn').textContent='已清除紀錄';
    setTimeout(()=>$('clearProgressBtn').textContent='清除這台裝置的學習紀錄',1800);
  });
  const SpeechRecognitionAPI=window.SpeechRecognition||window.webkitSpeechRecognition;
  function stopVoice(){if(recognition){try{recognition.abort()}catch(_){}recognition=null;}const b=$('voiceBtn');if(b){b.classList.remove('listening');b.textContent='🎙 用英文回答（選用）';}}
  $('voiceBtn').addEventListener('click',()=>{
    if(!game||game.answered)return;
    if(!SpeechRecognitionAPI){$('voiceStatus').textContent='瀏覽器不支援語音辨識，請直接點選圖片。';return;}
    if(recognition){stopVoice();return;}
    try{
      const rec=new SpeechRecognitionAPI();recognition=rec;rec.lang='en-US';rec.interimResults=false;rec.maxAlternatives=1;
      $('voiceBtn').classList.add('listening');$('voiceBtn').textContent='🎙 聆聽中（點我停止）';$('voiceStatus').textContent='請說出英文答案，例如 blue pen。';
      const token=game.questionToken;
      rec.onresult=ev=>{
        if(!game||game.questionToken!==token||game.answered)return;
        const heard=String(ev.results?.[0]?.[0]?.transcript||'').trim(),q=current();
        const said=normalize(heard),target=normalize(enOf(q));
        const ok=said===target||said.includes(` ${target} `)||said.startsWith(`${target} `)||said.endsWith(` ${target}`);
        $('voiceStatus').textContent=ok?'語音辨識成功！':`聽到「${heard}」，如果不正確可以改用點選圖片。`;
        if(ok){const btn=[...document.querySelectorAll('#choiceGrid .choice')].find(b=>b.dataset.answer===q.answerId);if(btn)choose(q.answerId,btn);}
      };
      rec.onerror=()=>{$('voiceStatus').textContent='語音辨識失敗，請確認麥克風權限或直接點選圖片。';};
      rec.onend=()=>{if(recognition===rec)stopVoice();};rec.start();
    }catch(_){stopVoice();$('voiceStatus').textContent='無法開啟麥克風，請直接點選圖片。';}
  });
  // ---- Teacher dashboard: local, import, or opt-in cloud analytics. ----
  const EXPORT_SCHEMA='esd-teacher-summary-v1';
  let importedSummaries=[];
  let importedHashes=new Set();
  let teacherSource='local';
  let cloudSummary=null;
  let cloudSessionCount=0;
  let currentAdvice='';
  const safeCount=v=>Number.isSafeInteger(v)&&v>=0&&v<=1000000?v:0;
  const cleanText=v=>String(v||'').replace(/[<>\x00-\x1f]/g,'').slice(0,55);
  function normalizeTeacherSummary(src){
    if(!src||typeof src!=='object')throw Error('匿名紀錄格式不正確。');
    const x={total:safeCount(src.total),first:safeCount(src.first),assisted:safeCount(src.assisted),sessions:safeCount(src.sessions),reviewTotal:safeCount(src.reviewTotal),reviewIndependent:safeCount(src.reviewIndependent),byCategory:{},bySkill:{}};
    if(x.first>x.total||x.reviewIndependent>x.reviewTotal)throw Error('答題統計不合理。');
    for(const kind of ['stationery','colors','combo']){
      const row=src.byCategory?.[kind]||{};
      x.byCategory[kind]={total:safeCount(row.total),first:safeCount(row.first)};
      if(x.byCategory[kind].first>x.byCategory[kind].total)throw Error('類別統計不合理。');
    }
    const skillRows=Object.entries(src.bySkill||{}).slice(0,140);
    for(const [key,row] of skillRows){
      if(!/^(stationery|colors|combo):[a-z0-9\-]{1,55}$/.test(key))continue;
      const total=safeCount(row?.total),first=safeCount(row?.first);
      if(first>total)continue;
      x.bySkill[key]={total,first,label:cleanText(row?.label||key.split(':')[1])};
    }
    return x;
  }
  function anonymousExport(){
    return {schema:EXPORT_SCHEMA,exportedAt:new Date().toISOString(),summary:normalizeTeacherSummary(progress)};
  }
  function downloadJson(filename,data){
    const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json;charset=utf-8'}));
    const link=document.createElement('a');link.href=url;link.download=filename;document.body.append(link);link.click();link.remove();
    setTimeout(()=>URL.revokeObjectURL(url),1800);
  }
  $('exportProgressBtn').addEventListener('click',()=>{
    if(!progress.total){$('exportStatus').textContent='請先完成至少一輪正式題，才能匯出匿名學習紀錄。';return;}
    downloadJson('supply-detective-anonymous-summary.json',anonymousExport());
    $('exportStatus').textContent='匿名紀錄已下載。檔案內不含姓名、語音、完整答題內容。';
  });
  function mergeTeacherSummaries(items){
    const out=normalizeTeacherSummary(NEW_PROGRESS());
    for(const src of items){
      for(const k of ['total','first','assisted','sessions','reviewTotal','reviewIndependent'])out[k]+=src[k]||0;
      for(const k of ['stationery','colors','combo']){
        out.byCategory[k].total+=src.byCategory[k]?.total||0;
        out.byCategory[k].first+=src.byCategory[k]?.first||0;
      }
      for(const [k,rec] of Object.entries(src.bySkill||{})){
        const old=out.bySkill[k]||(out.bySkill[k]={total:0,first:0,label:rec.label});
        old.total+=rec.total;old.first+=rec.first;
      }
    }
    return out;
  }
  function teacherSnapshot(){
    if(teacherSource==='cloud' && cloudSummary)return cloudSummary;
    return teacherSource==='imported'&&importedSummaries.length
      ?mergeTeacherSummaries(importedSummaries.map(x=>x.summary))
      :normalizeTeacherSummary(progress);
  }
  function shortRate(first,total){return total?Math.round(first/total*100)+'%':'—';}
  function teacherWeak(summary){
    return Object.values(summary.bySkill||{}).filter(r=>r.total>0&&r.first/r.total<.8)
      .sort((a,b)=>a.first/a.total-b.first/b.total||b.total-a.total).slice(0,6);
  }
  function makeRuleSuggestion(s){
    if(s.total===0)return '尚無有效作答紀錄。先讓學生完成一輪任務，或匯入匿名統計，再觀察教學需求。';
    const types=['stationery','colors','combo'].map(k=>({name:labels[k],...s.byCategory[k]})).filter(x=>x.total>0).sort((a,b)=>a.first/a.total-b.first/b.total);
    const weakest=types[0];
    const weak=teacherWeak(s);
    const sample=s.total<20?'樣本題數偏少，先視為初步觀察；':'這些是描述性統計，還需搭配課堂觀察；';
    return `${sample}「${weakest.name}」首次答對率 ${shortRate(weakest.first,weakest.total)}，可安排約 5 分鐘圖像＋聽力配對，從單一詞彙再到組合指令。${weak.length?'可優先複習：'+weak.slice(0,3).map(x=>x.label).join('、')+'。':''}請觀察學生在不使用提示時能否獨立作答。`;
  }
  function renderTeacherDashboard(){
    const s=teacherSnapshot();
    $('teacherAttempts').textContent=String(s.total);
    $('teacherAccuracy').textContent=shortRate(s.first,s.total);
    $('teacherReviewRate').textContent=shortRate(s.reviewIndependent,s.reviewTotal);
    $('teacherDataSource').textContent=teacherSource==='cloud'&&cloudSummary?`☁️ 雲端 ${cloudSessionCount} 次任務`:(teacherSource==='imported'&&importedSummaries.length?`匯入 ${importedSummaries.length} 份紀錄`:'這台裝置');
    const chart=$('teacherCategoryStats');chart.replaceChildren();
    for(const kind of ['stationery','colors','combo']){
      const stat=s.byCategory[kind],pct=stat.total?Math.round(stat.first/stat.total*100):0;
      const row=document.createElement('div');row.className='chart-row';
      const head=document.createElement('div');head.className='chart-head';
      const name=document.createElement('span');name.textContent=labels[kind];
      const value=document.createElement('span');value.textContent=stat.total?`${pct}%（${stat.first}/${stat.total}）`:'尚無資料';
      head.append(name,value);
      const track=document.createElement('div');track.className='chart-track';
      const bar=document.createElement('div');bar.className='chart-bar';bar.style.width=pct+'%';track.append(bar);
      row.append(head,track);chart.append(row);
    }
    const list=$('teacherWeakWords');list.replaceChildren();
    const weak=teacherWeak(s);
    if(!weak.length){const n=document.createElement('p');n.textContent=s.total?'目前沒有低於 80% 首次答對率的詞彙。':'沒有資料。';list.append(n);}
    else for(const rec of weak){const chip=document.createElement('span');chip.className='review-pill';chip.textContent=`${rec.label} · ${shortRate(rec.first,rec.total)}`;list.append(chip);}
    $('teacherDataCaution').textContent=s.total<20?'目前正式題數不到 20，比例易波動，請避免直接據此評價學生。':'數據為匿名作答統計，不代表個別學生能力或因果教學成效。';
    $('ruleAdviceText').textContent=makeRuleSuggestion(s);
    $('teacherAiResult').hidden=true;
    currentAdvice='';
    $('aiTeacherStatus').textContent='如需真正的 Gemini AI 教學建議，請輸入教師存取碼。若尚未設定 Vercel 環境變數，可先參考下方本機規則分析。';
  }
  // FNV-1a used only to avoid importing an identical export twice (not an identity system).
  function contentFingerprint(s){let h=2166136261;for(let i=0;i<s.length;i++){h^=s.charCodeAt(i);h=Math.imul(h,16777619)}return (h>>>0).toString(16);}
  $('teacherImportFiles').addEventListener('change',async e=>{
    const files=[...(e.target.files||[])].slice(0,60);let ok=0,skipped=0;
    for(const file of files){
      try{
        if(file.size>180000)throw Error('檔案過大');
        const raw=JSON.parse(await file.text());
        if(raw.schema!==EXPORT_SCHEMA)throw Error('請匯入本 App 匯出的匿名紀錄');
        const summary=normalizeTeacherSummary(raw.summary);
        if(!summary.total)throw Error('沒有作答紀錄');
        const fp=contentFingerprint(JSON.stringify(raw.summary));
        if(importedHashes.has(fp)){skipped++;continue;}
        if(importedSummaries.length>=60)throw Error('最多可匯入 60 份');
        importedHashes.add(fp);importedSummaries.push({summary});ok++;
      }catch(err){skipped++;}
    }
    if(ok){teacherSource='imported';renderTeacherDashboard();}
    $('teacherImportStatus').textContent=`成功新增 ${ok} 份；忽略 ${skipped} 份（重複、無資料或格式不正確）。目前共匯入 ${importedSummaries.length} 份；匯入內容只存在此頁面記憶體，重新整理後會消失。`;
    e.target.value='';
  });

  $('teacherCloudBtn').addEventListener('click',async()=>{
    const code=$('teacherCodeInput').value.trim();
    const status=$('teacherCloudStatus');
    if(!code){status.textContent='請先在下方輸入教師存取碼。';return;}
    if(location.protocol==='file:'){status.textContent='本機可練習，但雲端統計需要部署到 Vercel。';return;}
    const btn=$('teacherCloudBtn');btn.disabled=true;status.textContent='正在讀取匿名雲端統計…';
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),25000);
    try{
      const r=await fetch('/api/class-summary',{method:'POST',headers:{'Content-Type':'application/json','x-teacher-code':code},body:'{}',signal:controller.signal});
      const data=await r.json().catch(()=>({}));
      if(!r.ok)throw Error(data.error||`HTTP ${r.status}`);
      if(!data.summary)throw Error('沒有取得有效的雲端統計。');
      cloudSummary=normalizeTeacherSummary(data.summary);
      cloudSessionCount=Number(data.sessionCount)||0;
      teacherSource='cloud';renderTeacherDashboard();
      status.textContent=`✅ 已讀取 ${cloudSessionCount} 次匿名遊戲紀錄（不是學生人數）。${data.partial?'資料筆數已達查詢上限，統計僅含較新的紀錄。':''}`;
    }catch(err){status.textContent=`無法讀取雲端統計：${err.name==='AbortError'?'請求逾時':err.message}`;}
    finally{clearTimeout(timer);btn.disabled=false;}
  });
  $('teacherLocalBtn').addEventListener('click',()=>{teacherSource='local';renderTeacherDashboard();$('teacherImportStatus').textContent='目前顯示這台裝置的資料。';});
  $('teacherClearImportsBtn').addEventListener('click',()=>{importedSummaries=[];importedHashes=new Set();teacherSource='local';renderTeacherDashboard();$('teacherImportStatus').textContent='已清除匯入的匿名統計，回到本機資料。';});
  $('teacherAiBtn').addEventListener('click',async()=>{
    const s=teacherSnapshot(),status=$('aiTeacherStatus'),b=$('teacherAiBtn');
    if(!s.total){status.textContent='目前沒有正式題作答紀錄；請先完成任務或匯入匿名紀錄。';return;}
    const accessCode=$('teacherCodeInput').value.trim();
    if(!accessCode){status.textContent='請先輸入教師存取碼。真正的 Gemini AI 建議必須經過後端驗證。';return;}
    if(location.protocol==='file:'){status.textContent='直接開啟 HTML 可以玩遊戲，但 AI 後端必須部署到 Vercel 才能使用。';return;}
    b.disabled=true;b.textContent='正在向 Gemini 產生建議…';status.textContent='僅傳送匿名統計到 AI 後端；請稍候。';
    const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),18000);
    try{
      const weak=teacherWeak(s).map(r=>({word:r.label,total:r.total,first:r.first}));
      const body={total:s.total,first:s.first,sessions:s.sessions,reviewTotal:s.reviewTotal,reviewIndependent:s.reviewIndependent,
        byCategory:Object.fromEntries(['stationery','colors','combo'].map(k=>[k,s.byCategory[k]])),weak};
      const response=await fetch('./api/teacher-advice',{method:'POST',headers:{'Content-Type':'application/json','x-teacher-code':accessCode},body:JSON.stringify(body),signal:controller.signal});
      const data=await response.json().catch(()=>({}));
      if(!response.ok)throw Error(data.error||`AI 服務錯誤（HTTP ${response.status}）`);
      if(data.mode!=='ai'||!data.advice)throw Error('沒有取得 AI 建議，請稍後重試。');
      currentAdvice=String(data.advice).slice(0,2500);
      $('teacherAdviceText').textContent=currentAdvice;
      $('teacherAiResult').hidden=false;
      status.textContent='✅ 已取得 Gemini 產生的教學建議，請結合課堂觀察審閱。';
    }catch(err){
      $('teacherAiResult').hidden=true;
      status.textContent=err.name==='AbortError'?'AI 請求逾時，請重試；下面的本機規則建議仍可參考。':`無法取得 AI 建議：${err.message}。下方是本機規則分析（非 AI）。`;
    }finally{clearTimeout(timeout);b.disabled=false;b.textContent='✨ 產生 AI 教學建議';}
  });
  $('copyAdviceBtn').addEventListener('click',async()=>{
    if(!currentAdvice)return;
    try{await navigator.clipboard.writeText(currentAdvice);$('aiTeacherStatus').textContent='已複製 AI 教學建議。';}
    catch(_){$('aiTeacherStatus').textContent='瀏覽器不允許複製，請直接選取建議文字。';}
  });
  // Opt-in is off by default on a fresh browser; persist preference locally.
  $('syncConsent').checked=syncPreference.enabled;
  $('classCodeInput').value=syncPreference.classCode;
  $('syncConsent').addEventListener('change',saveSyncConfig);
  $('classCodeInput').addEventListener('change',saveSyncConfig);
  $('classCodeInput').addEventListener('blur',saveSyncConfig);
  updateSyncStatus(syncPreference.enabled?'已記住匿名同步設定。完成任務後會自動上傳。':'預設不會上傳任何學習資料。');
  window.addEventListener('online',()=>{if(syncConfig().enabled)flushOutbox();});
  if(syncPreference.enabled)flushOutbox();
  refreshBankLabel();
})();
