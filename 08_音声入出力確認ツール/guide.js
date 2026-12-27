"use strict";
function initGuide(io){
  const {$,show,state,historyRows,toast}=io;
  const root=$("guide"), key="route-guide-030";
  const gears=["未接続","有線マイク付きイヤホン","有線ヘッドセット","Bluetoothイヤホン","Bluetoothヘッドセット","USBマイク","外部スピーカー","その他"];
  const outputs=["iPhone本体スピーカー","iPhone受話口","有線機器","Bluetooth機器","その他","聞こえない","分からない"];
  const inputs=["iPhone本体","ヘッドセット","外部マイク","その他","不明","音声なし"];
  const delays=["ほとんど遅延を感じない","少し遅れる","明らかに遅れる","実用が難しいほど遅れる","確認できない"];
  const methods={web:"方式01",raw:"方式02",bridge:"方式03"};
  const priority=["auto web","playback web","play-and-record web","playback raw","playback bridge","play-and-record bridge"];
  const plans=[...new Set([...priority,...Array.from($("type").options).flatMap(o=>Object.keys(methods).map(m=>o.value+" "+m))])];
  const modes={
    B:["ヘッドセット検証","イヤホンのマイクで話した声が、iPhoneの本体スピーカーから聞こえるか調べます。"],
    A:["基本動作確認","機器を外し、本体のマイクとスピーカーを確認します。"],
    C:["外付けマイク検証","USBなどの外部マイクから本体スピーカーへ声を返せるか調べます。"],
    D:["音声出力先確認","マイクを使う前と使用中で、音の出る場所を比べます。"],
    E:["前回の検証を再開","保存したステップから続けます。音声は手動で再開します。"],
    F:["成功した設定を再試行","以前の設定で同じ結果になるか確かめます。"]
  };
  const steps=[
    [],
    ["何を接続していますか？","実際につないだ機器とブラウザの認識を分けて記録します。","接続を済ませ、今の状態を選んでください。"],
    ["マイクを使う前の音","マイクを使うと音の出る場所が変わることがあります。","端末の音量を下げて短い音を鳴らし、聞こえた場所を選んでください。"],
    ["マイクを開始","声が届くか調べるために、マイクを使います。","開始を押し、Safariの確認で「許可」を選びます。音声は保存しません。"],
    ["小さな声に反応しますか？","周囲の音と話した声の差から、入力の反応を調べます。","まず3秒間静かにします。次に「声を測る」を押し、小さく話し続けてください。"],
    ["どのマイクで拾っていますか？","端末名だけでは使用中のマイクを特定できません。","マイク同士を離し、図の位置で同じ声量で3秒ずつ話します。結果を参考に入力元を選んでください。"],
    ["マイク使用中の音","開始前の音と比べて、出力先が変わったか調べます。","テスト音を鳴らし、実際に聞こえた場所を選んでください。"],
    ["自分の声はどこから？","テスト音とマイクから戻る声の経路は異なることがあります。","端末の音量を最小にしてください。開始後に小さく話し、声が聞こえた場所を選びます。異音がしたら緊急ミュートを押してください。"],
    ["声はどれくらい遅れましたか？","使いやすさは数値だけでは分かりません。","先ほどの自分の声の聞こえ方を選んでください。"],
    ["今回の検証結果","入力元と、音の種類ごとの出力先を整理しました。","下の結果と次の操作を確認してください。"]
  ];
  const fields={1:"gear",2:"before",5:"input",6:"test",7:"output",8:"delay"};
  const scope=document.querySelector(".scope"),signal=$("out").parentElement;
  const homes=[scope,signal].map(el=>{const mark=document.createComment("meter");el.before(mark);return mark;});
  function restore(){homes[0].after(scope);homes[1].after(signal);}
  const esc=x=>String(x??"未確認").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const btn=(id,title,cls="",disabled=false)=>'<button id="'+id+'" class="'+cls+'" '+(disabled?"disabled":"")+'>'+title+'</button>';
  const db=x=>x>0?(20*Math.log10(x)).toFixed(1)+" dBFS":"−∞ dBFS";
  let run,draft,trial,measurement,note="",view="easy",durable=true;
  try{draft=JSON.parse(localStorage.getItem(key));}catch{durable=false;}
  function persist(){
    if(run) draft=JSON.parse(JSON.stringify(run));
    try{
      if(draft) localStorage.setItem(key,JSON.stringify(draft));
      else localStorage.removeItem(key);
    }catch{durable=false;toast("端末保存できません。ページを閉じる前に書き出してください。");}
  }
  function bind(id,fn){if($(id)) $(id).onclick=fn;}
  function release(){
    measurement=null;
    io.shutdown();
    restore();
    if(run) persist();
    run=null;
    trial=null;
    note="";
  }
  function navigate(id){
    if(run || ["easy","results"].includes(id)) release();
    view=id;
    document.body.dataset.view=id;
    const guide=id==="easy"||id==="results";
    root.hidden=!guide;
    $("diagnostics").hidden=guide;
    if(guide) document.body.classList.remove("testing");
    else io.switchView(id==="lab");
    for(const k of ["easy","normal","lab","results"]) $(k).setAttribute("aria-pressed",k===id);
    if(id==="easy") menu();
    if(id==="results") results();
    window.scrollTo(0,0);
  }
  for(const id of ["easy","normal","lab","results"]) bind(id,()=>navigate(id));
  function menu(){
    const successes=historyRows.filter(r=>r.verdict==="成功").reverse();
    root.innerHTML='<h2>何を確認しますか？</h2><p>オレンジの枠は操作、青い枠は確認する場所です。</p><div class="menus">'+
      Object.entries(modes).map(([id,[title,detail]])=>btn("menu"+id,'<b>'+id+'</b><span>'+title+'<small>'+detail+'</small></span><i>›</i>',id==="B"?"featured":"",id==="E"?!draft:id==="F"&&!successes.length)).join("")+'</div><div id="replays"></div>';
    for(const id of "ABCD") bind("menu"+id,()=>begin(id));
    bind("menuE",()=>{run=JSON.parse(JSON.stringify(draft));prepare();});
    bind("menuF",()=>{
      $("replays").innerHTML="<h3>再試行する記録</h3>"+successes.map(r=>btn("again"+r.number,esc("#"+r.number+" "+r.gear+" · "+r.session.requested+" / "+methods[r.method]),"act")).join("");
      for(const r of successes) bind("again"+r.number,()=>begin(r.mode||"B",r));
      $("replays").scrollIntoView({block:"nearest"});
    });
  }
  function begin(mode,old){
    if(draft && !confirm("前回の途中経過を置き換えますか？ 記録済みの結果は残ります。")) return;
    run={mode,plan:old?[old.session.requested+" "+old.method]:mode==="B"?plans:[plans[0]],index:0,
      order:mode==="D"?[1,2,3,6,9]:[1,2,3,4,5,6,7,8,9],step:1,answers:{},levels:{},errors:[],
      replay:old?.number,requested:old?.requested,previousGear:old?.gear};
    prepare();
  }
  function prepare(){
    $("error").textContent="";
    if(run.step===9) return finish();
    while(run.index<run.plan.length){
      const [type,way]=run.plan[run.index].split(" ");
      let reason;
      try{reason=io.configure(type,way,run.requested);}
      catch(e){reason=e.name+" "+e.message;}
      if(!reason){
        delete run.saved;
        note=run.skipped?.length?"未対応の設定を "+run.skipped.length+" 件記録し、次の設定に進みました。":"";
        return draw();
      }
      (run.skipped??=[]).push(reason);
      save("未対応",reason);
      run.index++;
    }
    run.step=9;
    finish();
  }
  function resetTrial(){
    run.answers={gear:run.answers.gear};
    run.levels={};
    run.errors=[];
    run.step=2;
    delete run.maxOutput;
    delete run.info;
    delete run.saved;
  }
  function move(step){
    measurement=null;
    io.silence("ステップ移動");
    if(step<=2) io.shutdown();
    if(step===7 && !run.answers.output) delete run.maxOutput;
    run.step=step;
    note="";
    if(step===9) return finish();
    draw();
  }
  function options(list,field){
    return '<div class="options">'+list.map((v,i)=>'<button class="act" data-answer="'+i+'" aria-pressed="'+(run.answers[field]===v)+'">'+v+'</button>').join("")+'</div>';
  }
  function illustration(){
    return '<svg class="places" viewBox="0 0 310 106" role="img" aria-label="本体下部、ヘッドセットの口元、外部マイクの先端に近づいて話します"><g stroke="currentColor" stroke-width="2" fill="none"><rect x="34" y="9" width="34" height="61" rx="6"/><path d="M43 15h16M132 49V34a23 23 0 0 1 46 0v15M178 49q0 17-22 17"/><rect x="129" y="34" width="9" height="20" rx="4"/><rect x="172" y="34" width="9" height="20" rx="4"/><rect x="247" y="16" width="22" height="36" rx="11"/><path d="M241 37v4a17 17 0 0 0 34 0v-4m-17 21v12m-12 0h24"/></g><g fill="#f17a1b" stroke="none"><circle cx="51" cy="69" r="5"/><circle cx="155" cy="66" r="5"/><circle cx="258" cy="16" r="5"/></g><g font-size="13" text-anchor="middle" fill="currentColor" stroke="none"><text x="51" y="96">本体下部</text><text x="155" y="96">口元のマイク</text><text x="258" y="96">外部マイク</text></g></svg>';
  }
  const labels={quiet:"静かなとき",voice:"声",phone:"本体側",head:"ヘッドセット側",external:"外部マイク側"};
  function measures(keys){
    return keys.map(k=>btn("measure"+k,labels[k]+(run.levels[k]?"を再測定":"を測る")+"（3秒）","act")).join("");
  }
  function levels(){
    const m=run.levels;
    const list=run.step===4?["quiet","voice"]:["phone","head","external"];
    const measured=list.filter(k=>m[k]);
    let hint="測定ボタンを押してください。";
    if(run.step===4 && m.quiet && m.voice){
      hint=m.voice.mean>Math.max(0.001,m.quiet.mean*1.6)?"発声に反応しました。":"変化が小さいため、静かな場所で再測定してください。";
    }else if(run.step===5 && measured.length>=2){
      measured.sort((a,b)=>m[b].mean-m[a].mean);
      const [a,b]=measured;
      hint=m[a].mean>Math.max(.001,m[b].mean*2)?"参考候補　"+labels[a]+"が強く反応しました。":"差が小さいため候補は不明です。";
    }
    return measured.map(k=>'<p>'+labels[k]+'　平均 '+db(m[k].mean)+'<br>ピーク '+db(m[k].peak)+'</p>').join("")+'<p>'+hint+'</p>';
  }
  function draw(scroll=true){
    restore();
    trial=null;
    const {order,step:s,mode,answers:a}=run;
    const [title,why,how]=steps[s], pos=order.indexOf(s)+1;
    const list={1:gears,2:outputs,5:inputs,6:outputs,7:outputs,8:delays}[s];
    const field=fields[s];
    let content="";
    if(s===1) content='<p>'+({A:"機器を外して「未接続」を選びます。",B:"マイク付きイヤホンかヘッドセットをつなぎます。",C:"外付けマイクをつなぎます。",D:"調べたい機器をつなぎます。"}[mode])+(run.previousGear?" 前回は "+esc(run.previousGear):"")+'</p>';
    if(s===3) content='<p>HTTPSで開いてください。拒否した場合はSafariのサイト設定でマイクを許可し、再試行してください。</p>';
    if(s===2||s===6) content=btn("beep","▶　テスト音を再生","act")+(s===6?'<p>マイク開始前　'+esc(a.before)+'</p>':"");
    if(s===4||s===5) content=(s===5?illustration():"")+'<div id="meters"></div><div id="readings" class="check">'+levels()+'</div>'+
      measures(s===4?["quiet","voice"]:["phone","head","external"]);
    if(s===7) content='<div id="meters"></div><div id="signal"></div>'+
      '<label class="act"><input id="confirmLow" type="checkbox">'+(method()==="raw"&&io.systemVolume?"直結のためアプリで音量を下げられません。":"")+'端末音量を最小にしました</label>'+
      btn("listen","モニター開始","act",true)+btn("quiet","声の再生を停止");
    if(s===8) content='<div class="check">機器が返した遅延の参考値　'+esc(run.info?.latency||"取得不可")+'<p>実測時間ではありません。回答には耳で感じた遅れを使います。</p></div>';
    root.innerHTML='<section class="wizard"><div class="row"><b>STEP '+pos+' / '+order.length+'</b><small>'+modes[mode][0]+(run.plan.length>1?"　設定 "+(run.index+1)+" / "+run.plan.length:"")+'</small></div>'+
      '<progress max="'+order.length+'" value="'+pos+'"></progress><h2>'+title+'</h2><p>'+why+'</p><div class="how">'+how+'</div>'+
      '<div id="live" class="check" role="status"></div>'+btn("getMic","マイクを開始","act")+
      '<div id="actions">'+content+'</div>'+
      (list?'<h3>'+(s===1?"接続機器":s===5?"実際の入力元":s===8?"感じた遅れ":"聞こえた場所")+'</h3>'+options(list,field):"")+
      '<div class="pair">'+btn("back","戻る","",pos===1)+btn("next",pos===order.length-1?"結果を見る":"次へ","primary")+'</div>'+
      '<div class="tools">'+btn("retry","もう一度確認")+btn("skip","スキップ","",s===1)+btn("pause","検証中断")+'</div></section>';
    if($("meters")) $("meters").append(scope);
    if($("signal")) $("signal").append(signal);
    const guard=run;
    bind("getMic",async()=>{
      note="";
      if(state().track && state().suspended) await $("resume").onclick();
      if(!state().mic && !state().pending && guard===run && run.step===s){
        if(state().track) $("stop").click();
        await $("start").onclick();
      }
      if(!run || run!==guard || run.step!==s) return;
      if(state().mic) run.info=io.snapshot();
      sync();
    });
    bind("beep",()=>{note="";trial=null;delete a[field];$("test").click();draw(false);});
    if($("confirmLow")) $("confirmLow").onchange=sync;
    bind("listen",()=>{
      if(!$("confirmLow").checked || !state().mic) return;
      note="";
      $("low").checked=true;
      $("volume").value=5;
      $("mute").checked=false;
      $("on").click();
      sync();
    });
    bind("quiet",()=>{io.silence("手動");sync();});
    for(const k of Object.keys(labels)) bind("measure"+k,()=>{
      measurement={k,start:performance.now(),sum:0,count:0,peak:0};
      sync();
    });
    for(const b of root.querySelectorAll("[data-answer]")) b.onclick=()=>{
      if(s===1 && a.gear && a.gear!==list[Number(b.dataset.answer)]) resetTrial();
      if(s===1) run.step=1;
      run.answers[field]=list[Number(b.dataset.answer)];
      if(s===7) {io.silence("回答済み");$("confirmLow").checked=false;}
      for(const opt of root.querySelectorAll("[data-answer]")) opt.setAttribute("aria-pressed",opt===b);
      persist();sync();
      $("next").scrollIntoView({block:"nearest"});
    };
    bind("pause",()=>navigate("easy"));
    bind("back",()=>move(order[pos-2]));
    bind("retry",()=>{
      if(s===3) io.shutdown();
      if(field) delete a[field];
      if(s===4) {delete run.levels.quiet;delete run.levels.voice;}
      if(s===5) for(const k of ["phone","head","external"]) delete run.levels[k];
      if(s===7) delete run.maxOutput;
      move(s);
    });
    const advance=skip=>{
      if(skip && field) delete run.answers[field];
      if(state().mic) run.info=io.snapshot();
      move(order[pos]);
    };
    bind("skip",()=>advance(true));
    bind("next",()=>advance(false));
    persist();
    sync();
    if(scroll) root.scrollIntoView({block:"start"});
  }
  function method(){return run.plan[run.index]?.split(" ")[1];}
  function sync(){
    if(!run || !$("live") || run.step===9) return;
    const s=run.step, st=state(), requires=s>=3&&s<=7;
    if(!st.mic) measurement=null;
    if(s===7 && !st.mic) $("confirmLow").checked=false;
    if(s===7 && st.monitor) trial="heard";
    let message=requires&&!st.mic?(st.pending?"許可を待っています。":st.track?"入力が中断されました。再開してください。":"マイクは停止中です。開始してから確認します。"):
      s===1?"接続先はご自身で選択してください。":s===8?"声の再生を停止しました。":st.playing?"テスト音を再生中":s===7?(st.monitor?"声を再生中です。小さく話してください。":"モニター停止中"):s===2||s===6?(trial?"音の出た場所を選んでください。":"テスト音を再生してください。"):
      "マイク入力中　"+($("peak").textContent==="0%"?"信号待ち":"信号あり");
    if(measurement) message=labels[measurement.k]+"　残り "+Math.max(0,3-(performance.now()-measurement.start)/1000).toFixed(1)+" 秒";
    message=[note,message].filter(Boolean).join("　");
    if($("live").textContent!==message) show("live",message);
    $("getMic").hidden=!requires||st.mic;
    $("getMic").disabled=st.pending;
    show("getMic",st.track?"マイクを再開":"マイクを開始");
    $("actions").hidden=requires&&!st.mic;
    if($("beep")) $("beep").disabled=st.playing;
    if($("listen")){
      $("listen").disabled=st.busy||!$("confirmLow").checked;
      $("quiet").disabled=!st.busy;
      $("confirmLow").disabled=st.busy;
    }
    const locked=!!measurement || (requires&&!st.mic);
    for(const b of root.querySelectorAll("[data-answer]")) b.disabled=locked || ([2,6,7].includes(s)&&!trial&&!run.answers[fields[s]]);
    for(const b of root.querySelectorAll('[id^="measure"]')) b.disabled=locked;
    $("next").disabled=locked || (s===4?!(run.levels.voice&&run.levels.quiet):s!==3&&!run.answers[fields[s]]);
  }
  function sample(rms,peak,now){
    if(!run || !measurement) return;
    const m=measurement;
    m.sum+=rms;
    m.count++;
    m.peak=Math.max(peak,m.peak);
    if(now-m.start>=3000){
      run.levels[m.k]={mean:m.sum/m.count,peak:m.peak};
      measurement=null;
      $("readings").innerHTML=levels();
      persist();
      sync();
    }
  }
  function verdict(){
    const {mode,answers:a}=run;
    const known=x=>x && !["不明","分からない"].includes(x);
    if(mode==="D") return !known(a.test)||!known(a.before)?"未確認":[a.test,a.before].includes("聞こえない")?"失敗":"成功";
    if(!known(a.input)||!known(a.output)) return "未確認";
    const desired={A:inputs[0],B:inputs[1],C:inputs[2]}[mode];
    if(a.input!==desired||a.output!==outputs[0]) return "失敗";
    if(mode==="A" && a.gear!==gears[0] || mode==="B" && !gears.slice(1,5).includes(a.gear) || mode==="C" && a.gear===gears[0]) return "未確認";
    return "成功";
  }
  function save(status,reason){
    const [type,way]=run.plan[run.index].split(" ");
    const info=run.info||{...io.snapshot(),settings:{},microphone:"未確認",latency:"取得不可"};
    const row={...info,number:historyRows.length+1,date:new Date().toISOString(),version:"0.4.0",
      session:{...info.session,requested:type},method:way,mode:run.mode,replay:run.replay,
      ...run.answers,levels:run.levels,outputDb:run.maxOutput,verdict:status,errors:[...run.errors,...(reason?[reason]:[])]};
    io.record(row);
    run.saved=row.number;
    if(status==="成功") run.success=true;
    return row;
  }
  function routeText(r){
    const confirmed=x=>x&&!["不明","分からない","聞こえない","音声なし"].includes(x);
    if(r.mode==="D") return "テスト音 → "+(r.test||"未確認");
    return (confirmed(r.input)&&confirmed(r.output)?"本人確認　":"経路未確認　")+(r.input||"不明")+" → iPhone → "+(r.output||"不明");
  }
  function config(r){return r.session.requested+" / "+methods[r.method];}
  function finish(){
    const row=historyRows.find(r=>r.number===run.saved)||save(verdict());
    io.shutdown();
    restore();
    run.step=9;
    const more=run.index+1<run.plan.length, count=run.order.length;
    const end=!more&&!run.success&&run.plan.length===18;
    const before=row.before,after=row.test;
    const comparison=before&&after&&![before,after].includes("分からない")?(before===after?"回答は同じ":"回答が変化"):"比較できません";
    const next=end?"今回の端末・ブラウザ・接続機器・検証条件では実現できませんでした":
      row.verdict==="成功"?"確認できました。終了して記録を確認するか、同じ設定で再現性を調べましょう。":
      more?"次の設定を自動で適用します。マイクと音の出る場所をもう一度確認してください。":"接続と音量を見直し、必要に応じて再試行してください。";
    const details={"接続機器":row.gear,"入力元":row.input,"マイク停止中":before,"使用中のテスト音":after,"開始前後":comparison,
      "自分の声":row.output,"発声時の平均":row.levels?.voice?db(row.levels.voice.mean):null,
      "出力信号の最大値":row.outputDb!=null?row.outputDb.toFixed(1)+" dBFS":null,"体感遅延":row.delay,"遅延の参考値":row.latency,
      "設定":config(row),"エラー":row.errors.join(" / ")||"なし"};
    root.innerHTML='<section class="wizard"><div class="row"><b>STEP '+count+' / '+count+'</b>実験 #'+row.number+'</div><progress value="1"></progress><h2>今回の検証結果　'+esc(row.verdict)+'</h2><div class="check">'+esc(routeText(row))+'</div><p>'+next+'</p>'+
      (more?btn("another",run.index===5?"残りの設定も試す":"次の設定で試す","act"):"")+btn("done","終了して検証結果を見る","primary")+
      '<dl>'+Object.entries(details).map(([k,v])=>'<dt>'+k+'</dt><dd>'+esc(v)+'</dd>').join("")+'</dl></section>';
    bind("another",()=>{run.index++;resetTrial();prepare();});
    bind("done",()=>{run=null;draft=null;persist();navigate("results");});
    persist();
    root.scrollIntoView({block:"start"});
  }
  function reportText(chat){
    return (chat?"以下の音声経路の検証結果から、確認できた条件と次に試す操作を説明してください。\n":"")+"AUDIO ROUTE LAB v0.4.0\n"+
      historyRows.map(r=>["#"+r.number,r.date,r.gear,config(r),"入力 "+(r.input||"未確認"),"停止中 "+(r.before||"未確認"),
        "テスト "+(r.test||"未確認"),"原音 "+(r.output||"未確認"),"体感 "+(r.delay||"未確認"),"遅延参考 "+r.latency,r.verdict,
        "設定取得 "+r.session.actual,"補正 "+JSON.stringify(r.requested, (k,v)=>k==="deviceId"?undefined:v),
        "エラー "+(r.errors.join(" / ")||"なし"),r.os,r.browser].filter(Boolean).join(" ｜ ")).join("\n");
  }
  function results(){
    const rows=historyRows.slice().reverse();
    const columns=["番号","接続機器","セッション","再生方式","入力元","停止中","テスト音","原音","体感遅延","判定","エラー"];
    root.innerHTML='<section><h2>検証結果　'+rows.length+' 件</h2>'+
      (!rows.length?'<p>かんたん検証を終えると、ここに記録が並びます。</p>':
      '<p>入力元と出力先は本人の回答です。測定からの推測は含みません。表は左右に動かせます。</p>'+
      '<div class="compare"><table><thead><tr>'+columns.map(c=>'<th>'+c+'</th>').join("")+'</tr></thead><tbody>'+
      rows.map(r=>'<tr class="'+(r.verdict==="成功"?"won":"")+'">'+[r.number,r.gear,r.session.requested,methods[r.method],r.input,r.before,r.test,r.output,r.delay,r.verdict,r.errors.join(" / ")||"なし"].map(v=>'<td>'+esc(v)+'</td>').join("")+'</tr>').join("")+'</tbody></table></div>'+
      btn("copyAll","検証結果をまとめてコピー")+btn("chat","ChatGPTへの報告用テキストをコピー","primary")+
      '<div class="pair">'+btn("asJson","JSONを保存")+btn("asCsv","CSVを保存")+'</div><p>ファイルには機器名やIDが含まれます。共有前に内容をご確認ください。</p>'+
      rows.map(r=>'<details class="'+(r.verdict==="成功"?"won":"")+'"><summary>#'+r.number+'　'+esc(r.verdict)+'　'+esc(config(r))+'</summary><div class="check">'+esc(routeText(r))+'</div><pre>'+esc(JSON.stringify(r,null,2))+'</pre></details>').join(""))+'</section>';
    bind("copyAll",()=>io.copy(reportText(false)));
    bind("chat",()=>io.copy(reportText(true)));
    bind("asJson",()=>io.download("json"));
    bind("asCsv",()=>io.download("csv"));
  }
  menu();
  setInterval(sync,200);
  return {
    active:()=>!!run,
    fault(message){if(run && run.step!==9){note=message;run.errors.push(message);persist();}},
    sample,
    output(level){if(run?.step===7 && Number.isFinite(level)) run.maxOutput=Math.max(run.maxOutput??-Infinity,level);},
    played(){if(run && [2,6].includes(run.step)){trial="heard";sync();}},
    interrupt(message){
      if(!run || run.step===9) return;
      measurement=null;
      note=message;
      run.errors.push(message);
      if($("confirmLow")) $("confirmLow").checked=false;
      persist();
      sync();
    }
  };
}
