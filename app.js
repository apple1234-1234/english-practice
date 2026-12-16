/* English Supply Detective - offline-first classroom web app.
   No external libraries, no fetch() for the core question bank.
   Optional Gemini backend (/api/hint) is NEVER required to start or finish a mission. */
(() => {
  'use strict';
  const PROGRESS_KEY = 'supply-detective-progress-v1';
  const BANK_KEY = 'supply-detective-bank-v1';
  const DEFAULT_BANK = Object.freeze({
    letters: [{id:'a',en:'A',zh:'字母 A'},{id:'b',en:'B',zh:'字母 B'},{id:'c',en:'C',zh:'字母 C'},{id:'d',en:'D',zh:'字母 D'}],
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
  });
  const DEFAULT_PROGRESS = () => ({total:0, first:0, assisted:0, sessions:0, byCategory:{}, bySkill:{}, history:[]});
  const $ = id => document.getElementById(id);
  const pick = items => items[Math.floor(Math.random()*items.length)];
  const shuffle = values => { const arr=[...values]; for(let i=arr.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[arr[i],arr[j]]=[arr[j],arr[i]];} return arr; };
  const save = (key,value) => {try {localStorage.setItem(key,JSON.stringify(value));} catch(err){console.info('Local storage unavailable',err);} };
  const read = key => {try {const v=localStorage.getItem(key);return v?JSON.parse(v):null;}catch(_){return null;} };
  const normalize = text => String(text).toLowerCase().replace(/[^a-z\s]/g,'').replace(/\s+/g,' ').trim();
  const escapeId = text => String(text).toLowerCase().replace(/[^a-z0-9-]/g,'').slice(0,24);
  const bankHas = b => b && Array.isArray(b.letters) && Array.isArray(b.stationery) && Array.isArray(b.colors);
  function validateBank(b){
    if(!bankHas(b)) throw new Error('題庫需包含 letters、stationery、colors 三個清單。');
    const check = (arr,name) => {
      if(arr.length<4 || arr.length>30)throw new Error(`${name} 需要 4–30 筆資料。`);
      const ids = new Set();
      return arr.map(raw=>{
        if(!raw || typeof raw!=='object') throw new Error(`${name} 格式錯誤。`);
        const id=escapeId(raw.id),en=String(raw.en||'').trim().slice(0,30),zh=String(raw.zh||'').trim().slice(0,18);
        if(!id || ids.has(id) || !/^[a-z][a-z ]{0,29}$/i.test(en) || !zh) throw new Error(`${name} 的 id 或單字格式不正確或重複。`);
        ids.add(id);
        return {...raw,id,en,zh};
      });
    };
    const letters=check(b.letters,'letters');
    const stationery=check(b.stationery,'stationery').map(x=>({...x,emoji:String(x.emoji||'📦').slice(0,6)}));
    const colors=check(b.colors,'colors').map(x=>{
      if(!/^#[0-9a-fA-F]{6}$/.test(x.hex))throw new Error('每個顏色的 hex 必須是 #RRGGBB。');
      return {...x,hex:x.hex};
    });
    return {letters,stationery,colors};
  }
  let bank=DEFAULT_BANK;
  try{const imported=read(BANK_KEY);if(imported)bank=validateBank(imported);}catch(_){bank=DEFAULT_BANK;}
  let progress={...DEFAULT_PROGRESS(),...read(PROGRESS_KEY)};
  let selectedMode='mixed';
  let session=null;
  let aiPending=false;
  const modeNames={mixed:'全能小偵探',letters:'字母挑戰',stationery:'文具挑戰',colors:'顏色挑戰',combo:'顏色＋文具'};
  const catLabels={letters:'字母',stationery:'文具',colors:'顏色',combo:'綜合'};

  function showPage(page){
    for(const el of document.querySelectorAll('.page')) el.classList.remove('active');
    const target=$(page+'Page');if(target)target.classList.add('active');
    document.querySelectorAll('.nav-btn').forEach(b=>b.classList.toggle('active',b.dataset.page===page || (page==='game'&&b.dataset.page==='home') || (page==='result'&&b.dataset.page==='progress')));
    if(page==='progress')renderProgress();
    if(page==='teacher')refreshBankLabel();
    window.scrollTo({top:0,behavior:'instant'});
  }
  document.querySelectorAll('[data-page]').forEach(b=>b.addEventListener('click',()=>showPage(b.dataset.page)));
  $('homeLink').addEventListener('click',e=>{e.preventDefault();showPage('home');});
  document.querySelectorAll('.mode-card').forEach(card=>card.addEventListener('click',()=>{
    selectedMode=card.dataset.mode;
    document.querySelectorAll('.mode-card').forEach(b=>{const yes=b===card;b.classList.toggle('selected',yes);b.setAttribute('aria-pressed',String(yes));});
  }));

  function skillKey(kind,object){return kind+':'+object.id;}
  function makeQuestion(kind,used){
    let pool;
    if(kind==='letters') pool=bank.letters.map(x=>({id:x.id,item:x}));
    if(kind==='stationery')pool=bank.stationery.map(x=>({id:x.id,item:x}));
    if(kind==='colors')pool=bank.colors.map(x=>({id:x.id,item:x}));
    if(kind==='combo')pool=bank.colors.flatMap(color=>bank.stationery.map(item=>({id:color.id+'-'+item.id,item,color})));
    const candidates=pool.map(x=>{
      const stat=progress.bySkill[skillKey(kind,x)]||{total:0,first:0};
      const prior=stat.total===0?0.5:stat.first/stat.total;
      const seen=used.has(kind+':'+x.id)?1:0;
      return {x,rank:seen*5+prior*1.2+Math.random()*.6};
    }).sort((a,b)=>a.rank-b.rank);
    const chosen=pick(candidates.slice(0,Math.min(3,candidates.length))).x;
    used.add(kind+':'+chosen.id);
    const q={kind,id:chosen.id, item:chosen.item, color:chosen.color||null};
    if(kind==='letters')q.prompt=`Find the letter ${q.item.en}!`;
    if(kind==='stationery')q.prompt=`Find the ${q.item.en}!`;
    if(kind==='colors')q.prompt=`Find ${q.item.en}!`;
    if(kind==='combo')q.prompt=`Find the ${q.color.en} ${q.item.en}!`;
    q.answerId=q.id;
    const choices=[{id:q.id,item:q.item,color:q.color}];
    if(kind==='letters'||kind==='stationery'||kind==='colors'){
      const data=kind==='letters'?bank.letters:kind==='stationery'?bank.stationery:bank.colors;
      const others=shuffle(data.filter(x=>x.id!==q.id)).slice(0,3);
      choices.push(...others.map(x=>({id:x.id,item:x})));
    }else{
      const altColor=pick(bank.colors.filter(c=>c.id!==q.color.id));
      const altItem=pick(bank.stationery.filter(s=>s.id!==q.item.id));
      choices.push({id:altColor.id+'-'+q.item.id,item:q.item,color:altColor});
      choices.push({id:q.color.id+'-'+altItem.id,item:altItem,color:q.color});
      choices.push({id:altColor.id+'-'+altItem.id,item:altItem,color:altColor});
    }
    q.choices=shuffle(choices);
    return q;
  }
  function createMission(mode){
    const kinds=mode==='mixed'?shuffle(['letters','letters','stationery','stationery','colors','colors','combo','combo']):Array(8).fill(mode);
    const used=new Set(); return kinds.map(kind=>makeQuestion(kind,used));
  }
  function start(){
    session={mode:selectedMode,questions:createMission(selectedMode),index:0,score:0,assisted:0,hints:0,missed:[],results:[],attempts:0,hintLevel:0,done:false,answered:false};
    showPage('game');renderQuestion();
  }
  $('startBtn').addEventListener('click',start);
  $('exitGame').addEventListener('click',()=>showPage('home'));
  function getQuestion(){return session?.questions[session.index];}
  function labelOf(q){return q.kind==='combo'?`${q.color.en} ${q.item.en}`:q.item.en;}
  function chineseOf(q){return q.kind==='combo'?`${q.color.zh}${q.item.zh}`:q.item.zh;}
  function renderQuestion(){
    const q=getQuestion();if(!q)return finishMission();
    session.attempts=0;session.hintLevel=0;session.answered=false;session.done=false;
    $('roundLabel').textContent=modeNames[session.mode]+' · '+(session.index+1);
    $('questionIndex').textContent=`第 ${session.index+1} 題 / 共 ${session.questions.length} 題`;
    $('pointsLabel').textContent=`⭐ ${session.score} 題獨立答對`;
    $('progressFill').style.width=`${session.index/session.questions.length*100}%`;
    $('categoryBadge').textContent=catLabels[q.kind]+'任務';
    $('gameTitle').textContent=q.prompt;
    $('chinesePrompt').textContent='請聽英文並選出正確答案';
    $('hintBox').hidden=true;$('hintBox').textContent='';
    $('nextBtn').hidden=true;$('feedback').className='feedback';$('feedback').textContent='';
    $('hintBtn').disabled=false;$('aiHintBtn').disabled=false;
    $('aiHintStatus').textContent='AI 是選用功能；不設定也能正常玩。';
    const grid=$('choiceGrid');grid.replaceChildren();
    q.choices.forEach((choice,index)=>grid.appendChild(makeChoiceButton(q,choice,index)));
    $('speakText').textContent='播放英文題目';$('voiceStatus').textContent='';$('voiceBtn').disabled=false;
  }
  function makeChoiceButton(q,choice,index){
    const b=document.createElement('button');b.type='button';b.className='choice';b.dataset.answer=choice.id;
    const visual=document.createElement('span');visual.setAttribute('aria-hidden','true');
    if(q.kind==='letters'){visual.className='letter-symbol';visual.textContent=choice.item.en;}
    else if(q.kind==='colors'){visual.className='color-symbol';visual.style.background=choice.item.hex;}
    else if(q.kind==='stationery'){visual.className='answer-symbol';visual.textContent=choice.item.emoji;}
    else {visual.className='combo-symbol';visual.style.background=choice.color.hex;visual.textContent=choice.item.emoji;}
    b.appendChild(visual);
    const number=document.createElement('span');number.className='choice-caption';number.textContent=`選項 ${index+1}`;b.appendChild(number);
    const aria=q.kind==='combo'?`${choice.color.zh}${choice.item.zh}`:choice.item.zh;
    b.setAttribute('aria-label',`選項 ${index+1}，${aria}`);
    b.addEventListener('click',()=>choose(choice.id,b));return b;
  }
  function speak(text){
    if(!('speechSynthesis' in window)){
      $('feedback').className='feedback error';$('feedback').textContent='這個瀏覽器沒有語音播放功能，但仍可閱讀題目作答。';return;
    }
    try{
      speechSynthesis.cancel();const utterance=new SpeechSynthesisUtterance(text);
      utterance.lang='en-US';utterance.rate=.82;utterance.pitch=1.03;
      speechSynthesis.speak(utterance);
    }catch(_){$('feedback').className='feedback error';$('feedback').textContent='語音暫時無法播放，請直接看英文題目作答。';}
  }
  $('speakBtn').addEventListener('click',()=>{if(getQuestion())speak(getQuestion().prompt);});
  // Optional browser speech recognition. Does not run a heavy ML model in this tab.
  const SpeechRecognitionCtor=window.SpeechRecognition||window.webkitSpeechRecognition;
  let currentRecognition=null;
  $('voiceBtn').addEventListener('click',()=>{
    if(!session||session.done)return;
    if(!SpeechRecognitionCtor){$('voiceStatus').textContent='此瀏覽器不支援語音辨識，請改用點選圖片作答。';return;}
    if(currentRecognition){try{currentRecognition.stop();}catch(_){}return;}
    try{
      const rec=new SpeechRecognitionCtor();currentRecognition=rec;rec.lang='en-US';rec.interimResults=false;rec.maxAlternatives=1;
      $('voiceBtn').classList.add('listening');$('voiceBtn').textContent='🎙 聆聽中…（點我停止）';$('voiceStatus').textContent='請說出題目的英文答案，例如 blue pen。';
      rec.onresult=event=>{
        const heard=String(event.results?.[0]?.[0]?.transcript||'').trim();
        const q=getQuestion();if(!q||session.done)return;
        const target=normalize(labelOf(q));const said=normalize(heard);
        let match=said===target||said.includes(' '+target+' ')||said.endsWith(' '+target)||said.startsWith(target+' ');
        if(q.kind==='letters') {
          const letter=q.item.en.toLowerCase();
          const variants={a:['a','ay','hey'],b:['b','bee','be'],c:['c','see','sea'],d:['d','dee']}[letter]||[letter];
          match=variants.includes(said);
        }
        $('voiceStatus').textContent=`我聽到：「${heard||'（沒有聲音）'}」`+(match?'，辨識成功！':'。如果辨識不清楚，可以改用點選。');
        if(match){const choice=[...document.querySelectorAll('.choice')].find(b=>b.dataset.answer===q.answerId);if(choice)choose(q.answerId,choice);}
      };
      rec.onerror=()=>{$('voiceStatus').textContent='語音辨識沒有成功，請確認麥克風權限，或直接點選圖片。';};
      rec.onend=()=>{currentRecognition=null;$('voiceBtn').classList.remove('listening');$('voiceBtn').textContent='🎙 用英文回答（選用）';};
      rec.start();
    }catch(_){currentRecognition=null;$('voiceBtn').classList.remove('listening');$('voiceBtn').textContent='🎙 用英文回答（選用）';$('voiceStatus').textContent='無法啟動麥克風，請直接點選圖片作答。';}
  });
  function markChoiceButtons(q,wrongButton){
    document.querySelectorAll('.choice').forEach(b=>{
      b.disabled=true;
      if(b.dataset.answer===q.answerId){b.classList.add('correct');const mark=document.createElement('span');mark.className='choice-indicator';mark.textContent='✓';b.appendChild(mark);}
      else if(b===wrongButton)b.classList.add('wrong');
    });
  }
  function choose(id,button){
    if(!session||session.done||session.answered)return;
    const q=getQuestion();session.attempts++;
    if(id===q.answerId){
      const independent=session.attempts===1&&session.hintLevel===0;
      session.answered=true;session.done=true;
      if(independent)session.score++;else session.assisted++;
      $('feedback').className='feedback success';
      $('feedback').textContent=independent?`太棒了！${labelOf(q)}（${chineseOf(q)}），第一次就找到了！`:`找到了！${labelOf(q)}（${chineseOf(q)}）。你願意再試一次，很棒！`;
      markChoiceButtons(q);finishQuestion(independent,true);
    }else{
      button.classList.add('wrong');
      setTimeout(()=>{if(!session?.done)button.classList.remove('wrong');},700);
      if(session.attempts>=3){
        session.answered=true;session.done=true;
        $('feedback').className='feedback error';
        $('feedback').textContent=`沒關係！正確答案是 ${labelOf(q)}（${chineseOf(q)}）。下次再試試看。`;
        markChoiceButtons(q,button);finishQuestion(false,false);
      }else{
        $('feedback').className='feedback error';
        $('feedback').textContent='再想一想！你可以重聽英文，或按右邊的提示按鈕。';
      }
    }
  }
  function finishQuestion(independent,wasCorrect){
    const q=getQuestion();
    session.results.push({kind:q.kind,id:q.id,label:labelOf(q),zh:chineseOf(q),independent,wasCorrect,hints:session.hintLevel,errors:session.attempts-(wasCorrect?1:0)});
    session.hints+=session.hintLevel;
    if(!wasCorrect)session.missed.push(labelOf(q));
    $('nextBtn').hidden=false;
    $('nextBtn').textContent=session.index===session.questions.length-1?'查看任務成果 →':'下一題 →';
    $('hintBtn').disabled=true;$('aiHintBtn').disabled=true;$('voiceBtn').disabled=true;
  }
  function hintText(level,q){
    if(level===1)return `提示 1 / 3：再聽一次「${q.prompt}」，注意聽關鍵字。`;
    if(level===2){
      if(q.kind==='letters')return `提示 2 / 3：請找英文字母 ${q.item.en}，注意它的形狀。`;
      if(q.kind==='stationery')return `提示 2 / 3：「${q.item.en}」是「${q.item.zh}」。請看圖片。`;
      if(q.kind==='colors')return `提示 2 / 3：「${q.item.en}」是「${q.item.zh}」，想想它的顏色。`;
      return `提示 2 / 3：${q.color.en} 是${q.color.zh}，${q.item.en} 是${q.item.zh}。兩個條件都要對喔！`;
    }
    return `提示 3 / 3：正確答案是 ${labelOf(q)}（${chineseOf(q)}）。這題先看示範，下一次再自己試試看！`;
  }
  $('hintBtn').addEventListener('click',()=>{
    if(!session||session.done)return;
    session.hintLevel=Math.min(3,session.hintLevel+1);
    const q=getQuestion();$('hintBox').hidden=false;
    $('hintBox').textContent=hintText(session.hintLevel,q);
    if(session.hintLevel===1)speak(q.prompt);
    if(session.hintLevel===3){
      session.done=true;session.answered=true;
      markChoiceButtons(q);finishQuestion(false,false);
      $('feedback').className='feedback error';$('feedback').textContent='先看看正確答案，下次就有機會獨立完成！';
    }
  });
  $('aiHintBtn').addEventListener('click',async()=>{
    if(!session||session.done||aiPending)return;
    const q=getQuestion(); aiPending=true;$('aiHintBtn').disabled=true;$('aiHintStatus').textContent='正在確認 AI 學習教練…';
    const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),6500);
    try{
      if(location.protocol==='file:')throw new Error('local-file');
      const response=await fetch('./api/hint',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({kind:q.kind,english:labelOf(q),chinese:chineseOf(q)}),signal:controller.signal});
      if(!response.ok)throw new Error('unavailable');
      const data=await response.json();
      if(data.mode!=='ai'||typeof data.hint!=='string')throw new Error('unavailable');
      $('hintBox').hidden=false;$('hintBox').textContent='✦ AI 學習提示：'+data.hint.slice(0,180);
      session.hintLevel=Math.max(session.hintLevel,2);
      $('aiHintStatus').textContent='已使用 Gemini 產生提示。';
    }catch(_){
      $('hintBox').hidden=false;$('hintBox').textContent=hintText(2,q);
      session.hintLevel=Math.max(session.hintLevel,2);
      $('aiHintStatus').textContent='AI 尚未啟用或連線失敗，已改用內建提示，遊戲不受影響。';
    }finally{clearTimeout(timer);aiPending=false;if(session&&!session.done)$('aiHintBtn').disabled=false;}
  });
  $('nextBtn').addEventListener('click',()=>{
    if(!session||!session.done)return;
    session.index++;if(session.index>=session.questions.length)finishMission();else renderQuestion();
  });
  function finishMission(){
    if(!session)return;
    for(const r of session.results){
      progress.total++;
      if(r.independent)progress.first++;
      else if(r.wasCorrect)progress.assisted++;
      const cat=progress.byCategory[r.kind]||(progress.byCategory[r.kind]={total:0,first:0});
      cat.total++; if(r.independent)cat.first++;
      const skill=progress.bySkill[skillKey(r.kind,r)]||(progress.bySkill[skillKey(r.kind,r)]={total:0,first:0,label:r.label});
      skill.total++;if(r.independent)skill.first++;
      skill.label=r.label;
    }
    progress.sessions++;
    progress.history.unshift({date:new Date().toISOString(),mode:session.mode,first:session.score,assisted:session.assisted,total:session.questions.length});
    progress.history=progress.history.slice(0,50);
    save(PROGRESS_KEY,progress);
    $('resultCorrect').textContent=String(session.score);
    $('resultAssisted').textContent=String(session.assisted);
    $('resultHints').textContent=String(session.hints);
    const needs=session.results.filter(r=>!r.independent).map(r=>r.label);
    $('reviewText').textContent=needs.length?`再練習：${[...new Set(needs)].slice(0,5).join('、')}。慢慢來，你一定會越來越熟悉！`:'太好了！這回合每題都獨立完成，可以再挑戰其他任務！';
    showPage('result');
  }
  $('againBtn').addEventListener('click',start);
  $('viewProgressBtn').addEventListener('click',()=>showPage('progress'));
  function renderProgress(){
    $('totalAnswers').textContent=String(progress.total);
    $('firstAccuracy').textContent=progress.total?Math.round(progress.first/progress.total*100)+'%':'—';
    $('sessionCount').textContent=String(progress.sessions);
    const stats=$('categoryStats');stats.replaceChildren();
    for(const kind of ['letters','stationery','colors','combo']){
      const st=progress.byCategory[kind]||{total:0,first:0};const pct=st.total?Math.round(st.first/st.total*100):0;
      const row=document.createElement('div');row.className='chart-row';
      const label=document.createElement('div');label.className='chart-head';
      const name=document.createElement('span');name.textContent=catLabels[kind];
      const num=document.createElement('span');num.textContent=st.total?pct+'%':'尚未挑戰';label.append(name,num);
      const bar=document.createElement('div');bar.className='chart-track';const inner=document.createElement('div');inner.className='chart-bar';inner.style.width=pct+'%';bar.appendChild(inner);row.append(label,bar);stats.appendChild(row);
    }
    const list=$('reviewList');list.replaceChildren();
    const needs=Object.values(progress.bySkill).filter(x=>x.total>0&&x.first/x.total<.8).sort((a,b)=>a.first/a.total-b.first/b.total).slice(0,7);
    if(!needs.length){const el=document.createElement('p');el.textContent=progress.total?'目前沒有特別需要加強的單字，試試其他任務吧！':'先完成一次挑戰，這裡就會顯示複習建議。';list.appendChild(el);}
    else for(const skill of needs){const el=document.createElement('span');el.className='review-pill';el.textContent=skill.label;list.appendChild(el);}
  }
  $('practiceWeakBtn').addEventListener('click',()=>{showPage('home');$('startBtn').focus();});
  function refreshBankLabel(){ $('bankStatus').textContent=read(BANK_KEY)?`已套用自訂題庫：${bank.letters.length} 個字母、${bank.stationery.length} 個文具、${bank.colors.length} 個顏色。`:'目前使用內建題庫（4 個字母、6 個文具、6 個顏色）。';}
  $('downloadBankBtn').addEventListener('click',()=>{
    const blob=new Blob([JSON.stringify(DEFAULT_BANK,null,2)],{type:'application/json;charset=utf-8'});
    const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='question-bank-template.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),200);
  });
  $('bankUpload').addEventListener('change',async event=>{
    const f=event.target.files?.[0];if(!f)return;
    try{if(f.size>150000)throw new Error('檔案過大，請縮減至 150 KB 以內。');
      const json=JSON.parse(await f.text());bank=validateBank(json);save(BANK_KEY,bank);refreshBankLabel();$('bankStatus').textContent+=' 題庫讀取成功！';
    }catch(err){$('bankStatus').textContent='題庫匯入失敗：'+err.message;}
    event.target.value='';
  });
  $('resetBankBtn').addEventListener('click',()=>{bank=DEFAULT_BANK;try{localStorage.removeItem(BANK_KEY);}catch(_){}refreshBankLabel();});
  $('clearProgressBtn').addEventListener('click',()=>{
    if(!confirm('確定要清除這台裝置所有學習紀錄嗎？此操作無法復原。'))return;
    progress=DEFAULT_PROGRESS();save(PROGRESS_KEY,progress);$('clearProgressBtn').textContent='學習紀錄已清除';setTimeout(()=>$('clearProgressBtn').textContent='清除這台裝置的學習紀錄',2300);
  });
  // Initialize application; no network call is required to start.
  refreshBankLabel();
})();
