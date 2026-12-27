"use strict";
// Hearing Assist owns exactly one microphone or test-tone graph at a time.
function initAssist({$,show,log,copy,toast,leave}){
  const media=navigator.mediaDevices;
  const Audio=window.AudioContext||window.webkitAudioContext;
  const key="hearing-assist-v04";
  const gear=["マイクなし有線イヤホン","マイク付き有線イヤホン","有線ヘッドセット","Bluetoothイヤホン","Bluetoothヘッドセット","その他"];
  const inputs=["iPhone本体のマイク","イヤホン側のマイク","分からない"];
  const quality=["聞き取りやすい","音が小さい","音が大きすぎる","雑音が多い","音が遅れる","音が途切れる"];
  const profiles={"標準":[45,0,0],"会話":[150,3,-1],"テレビ":[95,1.5,2]};
  const plans=[{session:"auto",method:"web"}];
  let audioSession;
  try{audioSession=navigator.audioSession;}catch(e){log(e.message);}
  if(audioSession && "type" in audioSession) plans.push({session:"play-and-record",method:"web"});
  if(Audio?.prototype.createMediaStreamDestination && "srcObject" in document.createElement("audio"))
    plans.push({session:"auto",method:"bridge"});
  const text=v=>String(v??"未確認").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const bind=(id,fn)=>{if($(id)) $(id).onclick=fn;};
  const page=$("haPage");
  let saved={},view="home",step=0,job,record={},plan=0,selected="",candidates=[],mode="標準";
  let boost=1,volume=5,lastUp=-Infinity,notice="",invalid=false;
  try{saved=JSON.parse(localStorage.getItem(key))||{};}catch{notice="設定を読み込めません。";}
  function defaults(){
    const data=saved.good;
    plan=Math.max(0,plans.findIndex(p=>p.session===data?.session && p.method===data?.method));
    mode=Object.hasOwn(profiles,data?.mode)?data.mode:"標準";
    selected=data?.deviceId||"";
    boost=1;volume=5;
  }
  function write(){
    try{localStorage.setItem(key,JSON.stringify(saved));}
    catch{toast("端末に保存できません。結果をコピーしてください。");}
  }
  function message(value){
    notice=value;
    show("haMessage",value);
  }
  function live(){
    return !!job?.output && job.ready;
  }
  function stop(reason=""){
    const j=job;
    job=null;
    if(j){
      cancelAnimationFrame(j.frame);
      clearInterval(j.watch);
      clearTimeout(j.timer);
      if(j.out){j.out.gain.cancelScheduledValues(0);j.out.gain.value=0;}
      if(j.player){j.player.muted=true;j.player.pause();j.player.srcObject=null;}
      j.stream?.getTracks().forEach(t=>t.stop());
      j.dest?.stream.getTracks().forEach(t=>t.stop());
      for(const n of j.nodes) {try{n.disconnect();}catch{}}
      if(j.ctx){j.ctx.onstatechange=null;j.ctx.close().catch(e=>log(e.message));}
      log("集音器 停止 "+reason);
    }
    boost=1;volume=5;
    if(reason) message(reason);
  }
  function interrupt(reason,changed=false){
    const wasActive=!!job;
    stop(reason);
    if(changed){
      invalid=true;
      selected="";
      candidates=[];
      if(view==="check" && step>1 && step<6){step=2;record={gear:record.gear,errors:record.errors};}
    }
    if(view==="advanced") return;
    if(view==="check" && step===5 && wasActive) step=4;
    if(view==="check" && step<6 && step>=2){
      if(step===2) delete record.played;
      if(step===4) delete record.heard;
      record.errors?.push(reason);
    }
    render();
  }
  const routeWarning="イヤホンの接続かマイクが変わった可能性があります。停止しました。接続を確認し、動作確認をやり直してください。";
  media?.addEventListener?.("devicechange",()=>{if(view!=="advanced") interrupt(routeWarning,true);});
  document.addEventListener("visibilitychange",()=>{
    if(view==="advanced") return;
    if(document.hidden) interrupt("画面を離れたため停止しました。");
    else if(!job) interrupt("停止中です。接続と端末音量を確認してから開始してください。");
  });
  window.addEventListener("pagehide",()=>{if(view!=="advanced") interrupt("ページを離れたため停止しました。");});
  audioSession?.addEventListener?.("statechange",()=>{
    if(job && audioSession.state==="interrupted") interrupt("通話などで音声が中断されました。");
  });
  function trackInfo(j){
    const t=j.stream.getAudioTracks()[0];
    return {id:t.getSettings?.().deviceId||"",name:t.label||"",active:t.readyState==="live"&&!t.muted&&t.enabled};
  }
  const list=async()=>media?.enumerateDevices ? (await media.enumerateDevices()).filter(d=>d.kind.startsWith("audio")):[];
  const fingerprint=ds=>ds.map(d=>[d.kind,d.deviceId,d.label,d.groupId].join("|")).sort().join("\n");
  function watch(j){
    j.watch=setInterval(async()=>{
      if(j!==job||j.polling) return;
      j.polling=true;
      try{
        const t=trackInfo(j);
        if(!t.active||t.id!==j.input.id||t.name!==j.input.name||j.ctx.state!=="running"||j.player?.paused){
          interrupt(routeWarning,true);
          return;
        }
        const ds=await list();
        if(j===job && fingerprint(ds)!==j.fingerprint) interrupt(routeWarning,true);
      }catch{if(job===j) interrupt("接続を確認できないため停止しました。",true);}
      finally{j.polling=false;}
    },850);
  }
  const likely=d=>/built[ -]?in|internal mic|内蔵|本体マイク|iphone.*(mic|マイク)|(mic|マイク).*iphone/i.test(d.label);
  async function microphone(j){
    if(!media?.getUserMedia) throw new Error("HTTPSで開き、マイクを許可してください。");
    const acquire=async id=>{
      const audio={echoCancellation:false,noiseSuppression:false,autoGainControl:false,channelCount:1,latency:{ideal:0.01}};
      if(id) audio.deviceId={exact:id};
      const stream=await media.getUserMedia({audio});
      if(j!==job){stream.getTracks().forEach(t=>t.stop());return false;}
      j.stream=stream;
      return true;
    };
    // Labels may only become available after permission. No output during selection.
    if(!await acquire("")) return;
    let ds=await list();
    if(j!==job) return;
    candidates=ds.filter(d=>d.kind==="audioinput" && d.deviceId);
    const wanted=selected ? candidates.find(d=>d.deviceId===selected) : candidates.find(likely);
    if(selected&&!wanted){
      invalid=true;
      if(step===3) selected="";
      throw new Error("保存したマイクが見つかりません。接続を確認し、動作確認をやり直してください。");
    }
    if(wanted && trackInfo(j).id!==wanted.deviceId){
      j.stream.getTracks().forEach(t=>t.stop());
      if(!await acquire(wanted.deviceId)) return;
      ds=await list();
      if(j!==job) return;
    }
    j.input=trackInfo(j);
    if(!j.input.active) throw new Error("マイクが使えません。通話などを終了して再確認してください。");
    if(wanted && j.input.id && wanted.deviceId!==j.input.id) throw new Error("指定したマイクと異なるため停止しました。");
    j.fingerprint=fingerprint(ds);
    j.unavailable=!candidates.some(likely);
    if(view==="home" && saved.good && saved.good.micName!==j.input.name){
      invalid=true;
      throw new Error("前回と違うマイクです。動作確認で入力元を確認してください。");
    }
    const track=j.stream.getAudioTracks()[0];
    track.onended=track.onmute=()=>{if(job===j) interrupt(routeWarning,true);};
    if(step===3){
      record.deviceId=wanted?.deviceId||j.input.id;
      record.apiName=j.input.name;
      record.micId=j.input.id;
      record.micName=j.input.name;
    }else if(step===4 && (record.micId!==j.input.id||record.micName!==j.input.name)){
      step=3;
      throw new Error("マイクが変わりました。入力元を再確認してください。");
    }
  }
  function node(j,n){j.nodes.push(n);return n;}
  const smooth=(j,param,v)=>param.setTargetAtTime(v,j.ctx.currentTime,0.12);
  function tune(j){
    const [cut,mid,high]=profiles[mode];
    smooth(j,j.low.frequency,cut);
    smooth(j,j.mid.gain,mid);
    smooth(j,j.high.gain,high);
    smooth(j,j.amp.gain,boost);
    smooth(j,j.out.gain,volume/100);
  }
  function processor(j){
    const c=j.ctx;
    function filter(type,hz){
      const f=node(j,c.createBiquadFilter());
      f.type=type;f.frequency.value=hz;f.Q.value=.76;
      return f;
    }
    j.low=filter("highpass",45);
    j.mid=filter("peaking",2000);
    j.high=filter("highshelf",3500);
    j.amp=node(j,c.createGain());
    const comp=node(j,c.createDynamicsCompressor());
    comp.threshold.value=-24;comp.knee.value=12;comp.ratio.value=4;
    comp.attack.value=.004;comp.release.value=.2;
    // The last nonlinear stage is always bounded, even before compressor attack.
    const limit=node(j,c.createWaveShaper());
    limit.curve=Float32Array.from({length:4097},(_,i)=>.45*Math.tanh((i/2048-1)/.45));
    j.out=node(j,c.createGain());
    j.out.gain.value=0;
    j.after=node(j,c.createAnalyser());
    j.after.fftSize=1024;
    j.before.connect(j.low).connect(j.mid).connect(j.high).connect(j.amp).connect(comp).connect(limit).connect(j.out).connect(j.after);
    tune(j);
  }
  async function output(j){
    if(plans[plan].method==="web") j.after.connect(j.ctx.destination);
    else{
      j.dest=node(j,j.ctx.createMediaStreamDestination());
      j.after.connect(j.dest);
      j.player=document.createElement("audio");
      j.player.srcObject=j.dest.stream;
      j.player.onpause=j.player.onerror=j.player.onended=()=>{if(job===j) interrupt("再生が中断されました。接続を確認してください。");};
      await j.player.play();
    }
  }
  function meter(j){
    const data=new Float32Array(1024);
    function read(n,id){
      n.getFloatTimeDomainData(data);
      let sum=0,peak=0;
      for(const v of data){sum+=v*v;peak=Math.max(peak,Math.abs(v));}
      const rms=Math.sqrt(sum/data.length);
      if(!Number.isFinite(rms)) throw new Error("信号の異常を検出しました。");
      if(peak>=.99 && !j.warned){
        j.warned=true;
        message("大きすぎる音を検出しました。音量を下げ、マイクを音源から離してください。");
      }
      const value=Math.min(100,Math.max(0,Math.round((20*Math.log10(rms)+72)*100/72)));
      if($(id)){
        $(id).style.transform="scaleX("+value/100+")";
        show(id+"Val",value+"%");
      }
      return rms;
    }
    function frame(now){
      if(job!==j) return;
      try{
        const level=read(j.before,"haIn");
        if(j.after) read(j.after,"haOut");
        const m=j.measuring;
        if(m){
          m.sum+=level;m.count++;
          show("measureStatus","測定中　残り "+Math.max(0,Math.ceil((m.end-now)/1000))+" 秒");
          if(now>=m.end){
            record[m.where]=m.sum/m.count;
            j.measuring=null;
            render();
          }
        }
        j.frame=requestAnimationFrame(frame);
      }catch{interrupt("信号を測定できないため停止しました。");}
    }
    j.frame=requestAnimationFrame(frame);
  }
  async function start(kind){
    if(job || document.hidden) return;
    delete record.startError;
    message("");
    const j=job={nodes:[],kind,output:kind==="listen"};
    boost=1;volume=5;
    render();
    try{
      if(!Audio) throw new Error("このブラウザでは音声を処理できません。");
      if(audioSession && "type" in audioSession){
        audioSession.type=plans[plan].session;
        if(audioSession.type!==plans[plan].session) throw new Error("音声設定を適用できませんでした。");
      }
      const c=j.ctx=new Audio({latencyHint:"interactive"});
      c.onstatechange=()=>{if(j===job && j.ready && c.state!=="running") interrupt("音声処理が中断されました。接続を確認してください。");};
      j.timer=setTimeout(()=>{if(job===j) interrupt("開始できませんでした。許可と接続を確認してください。");},20000);
      const resume=c.resume();
      if(kind==="tone"){
        await resume;
        if(job!==j) return;
        const osc=node(j,c.createOscillator()),gain=node(j,c.createGain());
        osc.connect(gain).connect(c.destination);
        osc.frequency.value=440;
        const t=c.currentTime;
        gain.gain.setValueAtTime(0,t);
        gain.gain.linearRampToValueAtTime(.02,t+.04);
        gain.gain.linearRampToValueAtTime(0,t+.35);
        osc.onended=()=>{if(job===j){stop();record.played=true;render();}};
        osc.start(t);osc.stop(t+.36);
        return;
      }
      await Promise.all([resume,microphone(j)]);
      if(j!==job) return;
      if(c.state!=="running"||document.hidden||!trackInfo(j).active) throw new Error("音声処理を開始できませんでした。");
      j.before=node(j,c.createAnalyser());
      j.before.fftSize=1024;
      node(j,c.createMediaStreamSource(j.stream)).connect(j.before);
      if(j.output){
        processor(j);
        await output(j);
        if(job!==j) return;
      }
      clearTimeout(j.timer);
      j.ready=true;
      watch(j);
      meter(j);
      log("集音器 "+(j.output?"集音開始":"入力確認")+" "+j.input.name);
      render();
    }catch(e){
      if(job!==j) return;
      const explanation={
        NotAllowedError:"Safariのサイト設定でマイクを許可し、もう一度開始してください。",
        NotFoundError:"マイクが見つかりません。接続を確認してください。",
        NotReadableError:"通話や録音を終了してからもう一度お試しください。",
        OverconstrainedError:"選択したマイクを利用できません。接続を確認してください。"
      }[e.name]||e.message;
      if(view==="check" && step>=2 && step<=4) record.startError=true;
      interrupt(explanation);
    }
  }
  const button=(id,title,cls="answer",disabled=false)=>'<button id="'+id+'" class="'+cls+'" '+(disabled?"disabled":"")+'>'+title+'</button>';
  function bars(output=true){
    return (output?[["haIn","マイク入力"],["haOut","出力信号"]]:[["haIn","マイク入力"]]).map(([id,title])=>
      '<div class="ha-values">'+title+'<span id="'+id+'Val">0%</span></div><div class="ha-bar"><i id="'+id+'"></i></div>').join("");
  }
  function tuning(){
    return '<section class="tuning"><h3>音量増幅</h3><div class="adjust">'+button("less","− 下げる","")+'<strong id="factor"></strong>'+button("more","＋ 上げる","")+
      '</div><h3>出力レベル</h3><div class="adjust">'+button("softer","− 小さく","")+'<strong id="percent"></strong>'+button("louder","＋ 大きく","")+
      '</div><h3>聞き取りモード</h3><div class="modes">'+Object.keys(profiles).map((v,i)=>button("preset"+i,v,"")).join("")+'</div></section>';
  }
  function updateTuning(){
    if(!$("factor")) return;
    show("factor",boost.toFixed(1)+"倍");
    show("percent",volume+"%");
    for(const [id,bound] of [["less",boost<=1],["more",boost>=3],["softer",volume<=0],["louder",volume>=100]]) $(id).disabled=!live()||bound;
    Object.keys(profiles).forEach((v,i)=>$("preset"+i).setAttribute("aria-pressed",String(v===mode)));
  }
  function controls(){
    updateTuning();
    function adjust(db,dv){
      if(!live()) return;
      if(db>0 || dv>0){
        if(performance.now()-lastUp<350) return;
        lastUp=performance.now();
      }
      boost=Math.min(3,Math.max(1,Math.round((boost+db)*10)/10));
      volume=Math.min(100,Math.max(0,volume+dv));
      tune(job);
      updateTuning();
      remember();
    }
    bind("more",()=>adjust(.1,0));
    bind("less",()=>adjust(-.1,0));
    bind("louder",()=>adjust(0,2));
    bind("softer",()=>adjust(0,-2));
    Object.keys(profiles).forEach((v,i)=>bind("preset"+i,()=>{
      mode=v;
      if(live()) tune(job);
      updateTuning();
      remember();
    }));
  }
  function remember(){
    if(view==="home" && saved.good && !invalid && live() && job.input.id===saved.good.micId){
      Object.assign(saved.good,{boost,volume,mode});
      write();
    }
  }
  function microphoneMenu(){
    if(!job?.ready) return "";
    const options=candidates.map(d=>'<option value="'+text(d.deviceId)+'" '+(d.deviceId===selected?"selected":"")+'>'+text(d.label||"名前のないマイク")+'</option>').join("");
    return '<p class="hint">端末の表示　'+text(job.input.name||"名前なし")+'</p>'+
      (job.unavailable?'<p>本体マイクを名前で指定できません。声を出して確認してください。</p>':"")+
      (options?'<label>マイクを選択<select id="haSelect"><option value="">本体を優先</option>'+options+'</select></label>':"");
  }
  function home(){
    const past=invalid?null:saved.good;
    const matches=past && (!job?.input || (job.input.id===past.micId && job.input.name===past.micName));
    const active=live();
    page.innerHTML=button("toggle",active?"■　集音停止":job?"開始をキャンセル":"▶　集音開始","large"+(active?" running":""))+
      '<section>'+bars()+'<div class="ha-ports"><span>入力元</span><b>'+text(job?.input?.name||"未確認")+'</b><span>前回の確認</span><b>'+text(matches?past.input:"未確認")+'</b><span>確認した出力先</span><b>'+text(matches?past.gear+"（前回）":"未確認")+'</b></div>'+
      (job?.unavailable?'<p class="hint">本体マイクを指定できません。動作確認で入力元をお確かめください。</p>':"")+
      (active && past && !matches?'<p class="warn">以前と異なるマイクです。動作確認をやり直してください。</p>':"")+
      '</section>'+tuning()+'<p class="hint">入力元の表示は端末からの情報です。実際の音の出入りは「動作確認」で確認できます。</p>';
    bind("toggle",()=>{
      if(job){stop();message("");render();return;}
      if(confirm("イヤホンを接続し、端末の音量を最小にしましたか？\nスピーカーから音が出る場合があります。異音がしたら緊急停止を押してください。\n増幅上限の3倍や音の抑制機能は、耳元の音量の安全性を保証しません。")) start("listen");
    });
    controls();
  }
  const answerButtons=(list,disabled=false)=>list.map((v,i)=>button("reply"+i,text(v),"answer",disabled)).join("");
  function answers(list,choose){list.forEach((v,i)=>bind("reply"+i,()=>choose(v,i)));}
  function go(n){
    if(!(step===4 && n===5 && live())) stop();
    if(n<=4){delete record.finalBoost;delete record.finalVolume;delete record.quality;delete record.delay;delete record.heard;}
    if(n<=3) delete record.input;
    if(n<=2){delete record.played;delete record.ear;}
    step=n;
    message("");
    render();
    window.scrollTo(0,0);
  }
  function finish(){
    const success=record.input===inputs[0] && record.ear==="はい" && record.heard==="聞こえる";
    const result=success?"本人が経路を確認":record.startError||record.input===inputs[1]||record.ear==="いいえ"||record.heard==="聞こえない"?"失敗":"未確認";
    const row={...record,...plans[plan],result,date:new Date().toLocaleString("ja-JP"),boost:record.finalBoost??boost,volume:record.finalVolume??volume,mode};
    saved.last=row;
    if(success){saved.good={...row};invalid=false;}
    write();
    go(6);
  }
  function report(r){
    const fields={"検証日時":r.date,"使用機器":r.gear,"入力元（本人回答）":r.input,"端末のマイク名":r.apiName,
      "イヤホンでテスト音":r.ear,"声が聞こえるか":r.heard,"聞き取りやすさ":r.quality,"体感遅延":r.delay,
      "増幅・出力":r.boost.toFixed(1)+"倍 / "+r.volume+"%","聞き取りモード":r.mode,"総合結果":r.result};
    return fields;
  }
  function summary(r){
    return '<dl>'+Object.entries(report(r)).map(([k,v])=>'<dt>'+k+'</dt><dd>'+text(v)+'</dd>').join("")+'</dl>'+
      button("shareAssist","ChatGPTへの報告用テキストをコピー","back");
  }
  function share(r){
    bind("shareAssist",()=>copy(["HEARING ASSIST v0.4.0",...Object.entries(report(r)).map(([k,v])=>k+"　"+(v??"未確認")),
      "使用設定　"+r.session+" / "+r.method,"エラー　"+(r.errors.join("、")||"なし"),navigator.userAgent].join("\n")));
  }
  function wizard(){
    const titles=["","イヤホンの接続","音を聞く場所","マイクの確認","集音開始","聞き取りの確認","確認結果"];
    const ready=job?.ready;
    const yesNo=["はい","いいえ","分からない"];
    const heard=["聞こえる","聞こえない","分からない"];
    const delay=["遅れを感じない","少し遅れる","大きく遅れる","分からない"];
    let content="";
    if(step===1) content='<p>使用するイヤホンをiPhoneに接続してください。</p><p class="hint">接続した種類を選ぶと次に進みます。</p>'+answerButtons(gear)+
      (saved.last?'<details><summary>前回の確認結果・共有</summary>'+summary(saved.last)+'</details>':"");
    if(step===2) content='<p>端末の音量を最小にし、イヤホンをつけてください。</p>'+button("haTone",job?"再生中":"テスト音を再生","action",!!job)+
      '<div class="ask">イヤホンから音が聞こえましたか？</div>'+answerButtons(yesNo,!record.played||!!job)+
      (record.ear?'<p>本体から聞こえる場合は、プラグの差し込みやBluetoothの接続、コントロールセンターの再生先を確認し、もう一度音を鳴らしてください。</p>'+button("endCheck","この結果で終了","back"):"");
    if(step===3){
      const compare=record.gear!==gear[0];
      const near=record.near,far=record.far;
      const hint=near!=null&&far!=null?(Math.max(near,far)>.001 && Math.max(near,far)>Math.min(near,far)*2?(near>far?"本体側":"イヤホン側")+"で強く反応しました。":"反応に明確な差がありません。"):"";
      content='<p>iPhoneを机の上に置き、iPhoneの近くで小さな声を出してください。</p>'+
        (!ready?'<p>「マイクを使う」を押し、確認が出たら「許可」を選びます。</p>'+button("haMic",job?"許可を待っています":"マイクを使う","action",!!job):
        '<div class="ask">'+bars(false)+'</div>'+microphoneMenu()+
        (compare?'<p>本体とイヤホンのマイクを離し、同じ声量でそれぞれの近くで話します。</p>'+
        button("near","本体の近くで測る（3秒）")+button("far","イヤホンの近くで測る（3秒）")+
        '<p id="measureStatus" role="status">'+(near!=null?"本体側 測定済み ":"")+(far!=null?"イヤホン側 測定済み ":"")+hint+'</p>':"")+
        '<div class="ask">iPhone本体のマイクが周囲の音を拾っていますか？<p class="hint">反応を参考に、使われていると思うマイクを選んでください。</p></div>'+answerButtons(inputs));
    }
    if(step===4) content='<p>マイクを使うと音の出る場所が変わることがあります。端末音量を最小にしてください。増幅上限の3倍や音の抑制機能は、耳元の音量の安全性を保証しません。</p>'+
      (!live()?'<label><input type="checkbox" id="lowOK">端末の音量を下げました</label>'+button("beginListen",job?"開始中":"集音開始","action",true):
        '<div class="ask">'+bars()+'iPhoneの近くで話した声がイヤホンから聞こえますか？</div>'+answerButtons(heard));
    if(step===5) content=record.quality?'<div class="ask">声の遅れをどう感じましたか？</div>'+answerButtons(delay):
      '<p>小さな声で話し、少しずつ調整してください。大きすぎるときは緊急停止を押してください。</p>'+tuning()+
      '<div class="ask">いちばん近いものを選んでください。</div>'+answerButtons(quality);
    if(step===6){
      const r=saved.last;
      content='<div class="ask">'+text(r.result)+(r.result==="本人が経路を確認"?"。設定を保存しました。次も低音量から始まります。":"。接続と実際の入力元を再確認してください。")+'</div>'+
        (r.result==="失敗"&&plans[plan+1]?button("tryPlan","次の音声設定で試す","action"):"")+
        button("toHome","集音器に戻る","back")+summary(r);
    }
    if(record.startError && !job && step>=2 && step<=4) content+=button("endError","開始できないため結果を確認","back");
    page.innerHTML='<section><h2>'+step+' / 6　'+titles[step]+'</h2><progress max="6" value="'+step+'"></progress>'+content+
      (step>1&&step<6?button("haBack","戻る","back"):"")+'</section>';
    bind("endError",finish);
    bind("haBack",()=>{delete record.quality;go(step-1);});
    if(step===1){
      answers(gear,v=>{record={gear:v,errors:[]};go(2);});
      if(saved.last) share(saved.last);
    }
    if(step===2){
      bind("haTone",()=>{delete record.played;delete record.ear;start("tone");});
      answers(yesNo,(v,i)=>{record.ear=v;if(!i) go(3);else render();});
      bind("endCheck",finish);
    }
    if(step===3){
      bind("haMic",()=>start("input"));
      if($("haSelect")) $("haSelect").onchange=e=>{
        selected=e.target.value;
        stop();
        delete record.near;delete record.far;
        start("input");
      };
      for(const where of ["near","far"]) bind(where,()=>{
        job.measuring={where,end:performance.now()+3000,count:0,sum:0};
        $("near").disabled=$("far").disabled=true;
      });
      answers(inputs,v=>{record.input=v;go(4);});
    }
    if(step===4){
      if($("lowOK")) $("lowOK").onchange=()=>{$("beginListen").disabled=!!job||!$("lowOK").checked;};
      bind("beginListen",()=>start("listen"));
      answers(heard,(v,i)=>{record.heard=v;if(!i) go(5);else finish();});
    }
    if(step===5){
      controls();
      if(!record.quality) answers(quality,v=>{
        record.quality=v;
        record.finalBoost=boost;record.finalVolume=volume;
        stop();render();window.scrollTo(0,0);
      });
      else answers(delay,v=>{record.delay=v;finish();});
    }
    if(step===6){
      bind("tryPlan",()=>{plan++;selected="";record={gear:record.gear,errors:[]};go(2);});
      bind("toHome",()=>navigate("home"));
      share(saved.last);
    }
  }
  function render(){
    show("haState",live()?"集音中":job?.ready?"入力確認中":job?.kind==="tone"?"テスト音":job?"準備中":"停止中");
    $("haState").className=job?"active":"";
    show("haMessage",notice);
    if(view==="home") home();
    if(view==="check") wizard();
  }
  function navigate(id){
    stop();
    if(view==="advanced") leave();
    view=id;
    step=id==="check"?1:0;
    defaults();
    if(id==="check"){plan=0;selected="";record={errors:[]};}
    $("legacy").hidden=id!=="advanced";
    $("assist").hidden=id==="advanced";
    document.querySelector("main").classList.toggle("hearing",id!=="advanced");
    for(const tab of ["home","check","advanced"]) $(tab).setAttribute("aria-pressed",String(tab===id));
    message("");
    render();
    window.scrollTo(0,0);
  }
  for(const id of ["home","check","advanced"]) bind(id,()=>navigate(id));
  bind("emergency",()=>interrupt("緊急停止しました。端末の音量と接続を確認してください。"));
  navigate("home");
}
