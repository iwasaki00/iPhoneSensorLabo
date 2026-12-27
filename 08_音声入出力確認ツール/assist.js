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
  // One owner for the stream. All asynchronous completions check this job.
  const stats={devicechange:0,micStops:0,processingStops:0};
  const events=[],stops=[],runs=[];
  let phase="停止中",serial=0,lastStop,lastError="",lastEvent="",recovery=false,revision=0;
  const reasons={
    USER_STOP:"操作で停止",EMERGENCY_STOP:"緊急停止",VIEW_CHANGE:"画面の切り替え",
    STEP_CHANGE:"確認手順の切り替え",TEST_COMPLETE:"テスト音の終了",MIC_RESELECT:"マイクの選び直し",
    DEVICE_CHANGE:"機器一覧の変更",TRACK_ENDED:"マイク入力の終了",TRACK_MUTED:"マイク入力の一時停止",
    AUDIO_CONTEXT_INTERRUPTED:"音声処理の中断",AUDIO_SESSION_INTERRUPTED:"端末の音声利用の中断",
    AUDIO_ROUTE_UNCONFIRMED:"出力先を確認できません",PAGE_HIDDEN:"画面が非表示になりました",
    INITIALIZATION_ERROR:"開始できませんでした",SIGNAL_ERROR:"信号の異常",PLAYER_STOP:"再生の中断",UNKNOWN:"原因不明"
  };
  function trace(event,extra={}){
    const entry={time:new Date().toISOString(),job:job?.id??null,phase,event,...extra};
    events.push(entry);
    if(events.length>120) events.shift();
    lastEvent=event;
    if(extra.error) lastError=extra.error;
    return entry;
  }
  function transition(next){
    phase=next;
    show("haState",next);
    $("haState").className=next==="集音中"?"active":"";
  }
  function live(){return !!job?.output && job.audible;}
  function sessionState(){
    try{return {type:audioSession?.type??null,state:audioSession?.state??null};}
    catch{return {type:null,state:null};}
  }
  function trackInfo(j){
    const t=j?.stream?.getAudioTracks()[0];
    if(!t) return null;
    let s={};
    try{s=t.getSettings?.()||{};}catch{}
    return {trackId:t.id,id:s.deviceId||"",groupId:s.groupId||"",name:t.label||"",
      readyState:t.readyState,muted:t.muted,enabled:t.enabled,active:t.readyState==="live"&&!t.muted&&t.enabled};
  }
  function sink(j){
    const id=(j?.player||j?.ctx)?.sinkId;
    return typeof id==="string"?id:null;
  }
  async function list(){
    if(!media?.enumerateDevices) return [];
    return (await media.enumerateDevices()).filter(d=>d.kind.startsWith("audio"))
      .map(({kind,deviceId,groupId,label})=>({kind,deviceId,groupId,label}));
  }
  const fingerprint=ds=>JSON.stringify(ds.map(d=>JSON.stringify(d)).sort());
  function snapshot(j,devices=j?.devices??null){
    return {devices,track:trackInfo(j),context:j?.ctx?.state??null,session:sessionState(),sinkId:sink(j),
      outputCandidates:devices?.filter(d=>d.kind==="audiooutput")??null};
  }
  function elapsed(j){return Math.round(performance.now()-j.started);}
  function levels(j){return {input:j?.haIn??0,output:j?.haOut??0};}
  function duration(r){return r?Math.round((r.end??performance.now())-r.start):0;}
  function milestones(r){
    if(!r) return;
    for(const sec of [10,30,60]){
      if(duration(r)>=sec*1000 && !r.checks[sec]){
        r.checks[sec]={time:new Date().toISOString(),...levels(job)};
        trace(sec+"秒継続");
      }
    }
  }
  function mute(j){
    if(!j) return;
    if(j.run && !j.run.end){j.run.end=performance.now();milestones(j.run);}
    j.audible=false;
    if(j.player) j.player.muted=true;
    if(j.out){j.out.gain.cancelScheduledValues(0);j.out.gain.value=0;}
    if(j.toneGain){j.toneGain.cancelScheduledValues(0);j.toneGain.value=0;}
  }
  function detach(stream){
    stream?.getTracks().forEach(t=>{
      t.onmute=t.onunmute=t.onended=null;
      t.stop();
    });
  }
  function stop(code="UNKNOWN",caller="unknown",event="unknown",reason="",error="",after){
    revision++;
    const j=job;
    const abnormal=!["USER_STOP","VIEW_CHANGE","STEP_CHANGE","TEST_COMPLETE","MIC_RESELECT"].includes(code);
    if(j || code==="EMERGENCY_STOP"){
      mute(j);
      const info=trace(event,{code,caller,reason:reason||reasons[code],elapsedMs:j?elapsed(j):0,
        sinceMicMs:j?.micAt!=null?Math.round(performance.now()-j.micAt):null,
        continuousMs:duration(j?.run),beforeInterruption:j?.originalPhase??phase,before:j?.baseline??(j?snapshot(j):null),after:after||snapshot(j),
        visibility:document.visibilityState,levels:j?.preMute??levels(j),error,kind:j?.kind,
        plan:plans[plan],mode,boost,volume});
      stops.push(info);
      if(stops.length>40) stops.shift();
      if(j?.kind!=="tone" && !(j?.kind==="input" && recovery && !abnormal) || abnormal) lastStop=info;
      // Preserve the synchronous stop snapshot. Enumeration may resolve after a new run starts.
      if(abnormal && !after && j && !document.hidden){
        list().then(devices=>{info.afterEnumeration={time:new Date().toISOString(),devices};})
          .catch(e=>{info.enumerationError=e.message;});
      }
      if(abnormal) lastError=error||info.reason;
      log("集音器 "+code+" "+caller+" / "+event+" "+info.reason);
    }
    job=null;
    if(j){
      cancelAnimationFrame(j.frame);
      clearInterval(j.watch);
      clearTimeout(j.timer);
      clearTimeout(j.debounce);
      clearTimeout(j.deadline);
      if(j.player){
        j.player.onpause=j.player.onerror=j.player.onended=null;
        j.player.pause();j.player.srcObject=null;
      }
      if(j.stream) stats.micStops++;
      if(j.ctx && j.kind!=="tone") stats.processingStops++;
      detach(j.stream);
      detach(j.dest?.stream);
      for(const n of j.nodes){try{n.disconnect();}catch{}}
      if(j.ctx){
        j.ctx.onstatechange=null;
        j.ctx.removeEventListener?.("sinkchange",deviceNotification);
        j.ctx.close().catch(e=>trace("close",{error:e.message}));
      }
    }
    transition(abnormal?(/ERROR$/.test(code)?"エラー":"安全停止"):"停止中");
    boost=1;volume=5;
    if(reason) message(reason);
  }
  function interrupt(code,caller,event,reason,error="",after){
    if(!job && code!=="EMERGENCY_STOP") return;
    const changed=["DEVICE_CHANGE","AUDIO_ROUTE_UNCONFIRMED","TRACK_ENDED"].includes(code);
    stop(code,caller,event,reason,error,after);
    recovery=true;
    if(changed){invalid=true;candidates=[];heard=false;probe=false;needTone=true;}
    if(view==="check" && step>1 && step<6){
      record.errors?.push(reason);
      if(changed){step=2;delete record.played;delete record.input;}
      if(step===5) step=4;
      if(step===4) delete record.heard;
    }
    render();
  }
  function hidden(event){
    if(view==="advanced") return;
    if(document.hidden || event.type==="pagehide"){
      interrupt("PAGE_HIDDEN","hidden",event.type,"画面を離れたため停止しました。接続を確認してから再開してください。");
    }else trace("画面復帰・自動再開なし");
  }
  window.addEventListener("pagehide",hidden);
  function sessionChanged(){
    trace("Audio Session "+sessionState().state);
    if(job && sessionState().state==="interrupted")
      interrupt("AUDIO_SESSION_INTERRUPTED","sessionChanged","statechange","通話などで音声が中断されました。");
  }
  function checkState(j,event,caller){
    if(j!==job) return false;
    const track=trackInfo(j);
    if(document.hidden) interrupt("PAGE_HIDDEN",caller,event,"画面が非表示になりました。");
    else if(!track || track.readyState!=="live" || !track.enabled)
      interrupt("TRACK_ENDED",caller,event,"マイクの入力が終了しました。");
    else if(track.muted) interrupt("TRACK_MUTED",caller,event,"マイク入力が一時停止しました。");
    else if(j.ctx.state!=="running") interrupt("AUDIO_CONTEXT_INTERRUPTED",caller,event,"音声処理が中断されました。");
    else if(sessionState().state==="interrupted") interrupt("AUDIO_SESSION_INTERRUPTED",caller,event,"通話などで音声が中断されました。");
    else if(j.player?.paused) interrupt("PLAYER_STOP",caller,event,"再生が中断されました。");
    return j===job;
  }
  function routeDifference(before,after){
    const a=before.track,b=after.track;
    if(a?.trackId!==b?.trackId || a?.id!==b?.id || a?.name!==b?.name || a?.groupId!==b?.groupId) return "使用中のマイク情報が変わりました。";
    if(before.sinkId!==after.sinkId) return "出力先の情報が変わりました。";
    if(fingerprint(before.outputCandidates||[])!==fingerprint(after.outputCandidates||[])) return "出力機器の一覧が変わりました。";
    if(fingerprint(before.devices||[])!==fingerprint(after.devices||[])) return "入力機器の一覧が変わりました。";
    return "";
  }
  function changedRoute(j,ds,event,caller){
    const after=snapshot(j,ds);
    const reason=routeDifference(j.baseline,after);
    if(!reason) return false;
    interrupt("DEVICE_CHANGE",caller,event,reason+" 接続を確認してください。","",after);
    return true;
  }
  function unresolved(j,caller,event,error=""){
    if(j===job) interrupt("AUDIO_ROUTE_UNCONFIRMED",caller,event,"イヤホンへの出力を確認できないため停止しました。端末音量を下げて再確認してください。",error);
  }
  function deviceNotification(e){
    if(view==="advanced") return;
    const event=e.type;
    if(event==="devicechange") stats.devicechange++;
    const j=job;
    if(!j){trace(event+"（停止中）");if(heard||probe){heard=false;probe=false;needTone=true;}if(view==="home") render();return;}
    // Cut output synchronously, including during the debounce window.
    j.originalPhase??=phase;
    j.preMute??=levels(j);
    mute(j);
    j.changes++;
    trace(event,{count:j.changes,elapsedMs:elapsed(j)});
    if(j.kind==="tone") return unresolved(j,"deviceNotification",event);
    if(!j.ready) return; // settle() checks live inputs and route before opening gain
    j.held=true;
    transition("デバイス状態再確認中");
    render();
    clearTimeout(j.debounce);
    j.deadline??=setTimeout(()=>unresolved(j,"deviceNotification",event,"再確認タイムアウト"),3500);
    const revision=j.changes;
    j.debounce=setTimeout(async()=>{
      try{
        const ds=await list();
        if(j!==job||revision!==j.changes) return;
        if(!checkState(j,event,"deviceNotification")||changedRoute(j,ds,event,"deviceNotification")) return;
        clearTimeout(j.deadline);j.deadline=null;
        j.devices=ds;
        trace("一覧とトラックに変化なし",{sinkId:sink(j)});
        const id=sink(j);
        if(j.output && (!id || id==="default" || !ds.some(d=>d.kind==="audiooutput"&&d.deviceId===id)))
          return unresolved(j,"deviceNotification",event);
        j.held=false;
        if(j.output) requestConfirmation(j);
        else {transition("入力確認中");render();}
      }catch(e){if(revision===j.changes) unresolved(j,"deviceNotification",event,e.message);}
    },350);
  }
  function watch(j){
    j.watch=setInterval(async()=>{
      if(j!==job || !checkState(j,"poll","watch") || j.polling || j.held) return;
      const revision=j.changes;
      j.polling=true;
      const timeout=setTimeout(()=>{if(revision===j.changes) unresolved(j,"watch","poll","機器取得タイムアウト");},3000);
      try{
        const ds=await list();
        if(j===job && revision===j.changes) changedRoute(j,ds,"poll","watch");
      }catch(e){if(revision===j.changes) unresolved(j,"watch","poll",e.message);}
      finally{clearTimeout(timeout);j.polling=false;}
    },850);
  }
  function enable(j){
    if(j!==job || j.held || !checkState(j,"enable","enable")) return;
    j.awaiting=false;
    j.audible=true;
    j.preMute=null;
    j.originalPhase=null;
    boost=1;volume=5;
    j.run={id:j.id,time:new Date().toISOString(),start:performance.now(),checks:{}};
    runs.push(j.run);
    if(runs.length>15) runs.shift();
    if(j.player) j.player.muted=false;
    tune(j);
    transition("集音中");
    trace("集音開始");
    recovery=false;
    message("");
    render();
  }
  function requestConfirmation(j){
    j.awaiting=true;
    transition("音声経路確認中");
    message("音声は止めています。イヤホンが接続され、端末音量が最小であることを確認してください。");
    render();
  }
  async function settle(j){
    transition("音声経路確認中");
    j.baseline=snapshot(j);
    // Require a quiet window after permission, selection and graph creation.
    while(j===job){
      const revision=j.changes;
      await new Promise(resolve=>setTimeout(resolve,500));
      if(j!==job) return;
      if(revision!==j.changes || trackInfo(j)?.muted) continue;
      const ds=await list();
      if(j!==job) return;
      if(revision!==j.changes) continue;
      if(!checkState(j,"initialize","settle")||changedRoute(j,ds,"initialize","settle")) return;
      j.devices=ds;
      j.baseline=snapshot(j);
      clearTimeout(j.timer);
      j.ready=true;
      watch(j);
      meter(j);
      trace("経路確認完了",{notifications:j.changes});
      if(!j.output){transition("入力確認中");render();}
      else if(j.changes || recovery) requestConfirmation(j);
      else enable(j);
      return;
    }
  }
  const likely=d=>/built[ -]?in|internal mic|内蔵|本体マイク|iphone.*(mic|マイク)|(mic|マイク).*iphone/i.test(d.label);
  async function microphone(j){
    if(!media?.getUserMedia) throw new Error("HTTPSで開き、マイクを許可してください。");
    const acquire=async id=>{
      const audio={echoCancellation:false,noiseSuppression:false,autoGainControl:false,channelCount:1,latency:{ideal:0.01}};
      if(id) audio.deviceId={exact:id};
      transition(id?"マイク取得中":"マイク許可待ち");
      trace("getUserMedia",{selected:!!id});
      const stream=await media.getUserMedia({audio});
      if(j!==job){detach(stream);trace("取得が遅れた旧マイクを解放",{retiredJob:j.id,caller:"acquire"});return false;}
      j.stream=stream;
      j.micAt=performance.now();
      transition("マイク取得中");
      const track=stream.getAudioTracks()[0];
      function trackEvent(e){
        if(job!==j||j.stream!==stream||e.target!==track) return;
        trace("track."+e.type,{track:trackInfo(j)});
        if(e.type==="ended") interrupt("TRACK_ENDED","trackEvent","ended","マイク入力が終了しました。");
        if(e.type==="mute" && j.ready) interrupt("TRACK_MUTED","trackEvent","mute","マイク入力が一時停止しました。");
      }
      track.onended=track.onmute=track.onunmute=trackEvent;
      return true;
    };
    // Labels may only become available after permission. No output during selection.
    if(!await acquire("")) return;
    let ds=await list();
    if(j!==job) return;
    j.devices=ds;
    candidates=ds.filter(d=>d.kind==="audioinput" && d.deviceId);
    const wanted=selected ? candidates.find(d=>d.deviceId===selected) : candidates.find(likely);
    if(selected&&!wanted){
      invalid=true;
      if(step===3) selected="";
      throw new Error("保存したマイクが見つかりません。接続を確認し、動作確認をやり直してください。");
    }
    if(wanted && trackInfo(j).id!==wanted.deviceId){
      trace("MIC_RESELECT",{caller:"microphone",before:snapshot(j)});
      detach(j.stream);
      if(!await acquire(wanted.deviceId)) return;
      ds=await list();
      if(j!==job) return;
    }
    j.input=trackInfo(j);
    if(!j.input || j.input.readyState!=="live" || !j.input.enabled) throw new Error("マイクが使えません。通話などを終了して再確認してください。");
    if(wanted && j.input.id && wanted.deviceId!==j.input.id) throw new Error("指定したマイクと異なるため停止しました。");
    j.devices=ds;
    j.unavailable=!candidates.some(likely);
    if(view==="home" && saved.good && !invalid && saved.good.micName!==j.input.name){
      invalid=true;
      throw new Error("前回と違うマイクです。動作確認で入力元を確認してください。");
    }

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
    smooth(j,j.out.gain,j.audible?volume/100:0);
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
      j.player.muted=true;
      j.player.srcObject=j.dest.stream;
      j.player.onpause=j.player.onerror=j.player.onended=e=>{if(job===j) interrupt("PLAYER_STOP","output",e.type,"再生が中断されました。");};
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
      j[id]=value;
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
      }catch(e){interrupt("SIGNAL_ERROR","meter","animationframe","信号を測定できないため停止しました。",e.message);}
    }
    j.frame=requestAnimationFrame(frame);
  }
  async function start(kind){
    if(job || document.hidden) return;
    probe=false;
    delete record.startError;
    message("");
    revision++;
    const j=job={id:++serial,started:performance.now(),changes:0,nodes:[],kind,output:kind==="listen"};
    transition(kind==="tone"?"テスト音":"マイク取得中");
    trace("開始要求",{kind});
    boost=1;volume=5;
    render();
    try{
      if(!Audio) throw new Error("このブラウザでは音声を処理できません。");
      if(audioSession && "type" in audioSession){
        audioSession.type=plans[plan].session;
        if(audioSession.type!==plans[plan].session) throw new Error("音声設定を適用できませんでした。");
      }
      const c=j.ctx=new Audio({latencyHint:"interactive"});
      c.addEventListener?.("sinkchange",deviceNotification);
      c.onstatechange=()=>{
        if(j!==job) return;
        trace("AudioContext "+c.state);
        if(c.state!=="running" && (j.ready||j.kind==="tone"||c.state==="interrupted"))
          interrupt("AUDIO_CONTEXT_INTERRUPTED","contextChanged","statechange","音声処理が中断されました。");
      };
      j.timer=setTimeout(()=>{
        if(job!==j) return;
        if(trackInfo(j)?.muted) interrupt("TRACK_MUTED","start","timeout","マイク入力が停止しています。");
        else interrupt("INITIALIZATION_ERROR","start","timeout","開始できませんでした。許可と接続を確認してください。","開始タイムアウト");
      },20000);
      const resume=c.resume();
      if(kind==="tone"){
        await resume;
        if(job!==j) return;
        const osc=node(j,c.createOscillator()),gain=node(j,c.createGain());
        j.toneGain=gain.gain;
        osc.connect(gain).connect(c.destination);
        osc.frequency.value=440;
        const t=c.currentTime;
        gain.gain.setValueAtTime(0,t);
        gain.gain.linearRampToValueAtTime(.02,t+.04);
        gain.gain.linearRampToValueAtTime(0,t+.35);
        osc.onended=()=>{if(job===j){stop("TEST_COMPLETE","start","oscillator.ended");record.played=true;if(view==="home") probe=true;render();}};
        osc.start(t);osc.stop(t+.36);
        return;
      }
      await Promise.all([resume,microphone(j)]);
      if(j!==job) return;
      if(c.state!=="running"||document.hidden||trackInfo(j)?.readyState!=="live") throw new Error("音声処理を開始できませんでした。");
      j.before=node(j,c.createAnalyser());
      j.before.fftSize=1024;
      node(j,c.createMediaStreamSource(j.stream)).connect(j.before);
      if(j.output){
        processor(j);
        await output(j);
        if(job!==j) return;
      }
      await settle(j);
    }catch(e){
      if(job!==j) return;
      const explanation={
        NotAllowedError:"Safariのサイト設定でマイクを許可し、もう一度開始してください。",
        NotFoundError:"マイクが見つかりません。接続を確認してください。",
        NotReadableError:"通話や録音を終了してからもう一度お試しください。",
        OverconstrainedError:"選択したマイクを利用できません。接続を確認してください。"
      }[e.name]||e.message;
      if(view==="check" && step>=2 && step<=4) record.startError=true;
      interrupt("INITIALIZATION_ERROR","start","exception",explanation,e.name+" "+e.message);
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
  function diagnostics(){
    return {version:"0.4.1",browser:navigator.userAgent,time:new Date().toISOString(),phase,stats,
      current:job?{...snapshot(job),elapsedMs:elapsed(job),levels:levels(job)}:null,
      lastError,lastStop,stops,runs:runs.map(r=>({...r,durationMs:duration(r)})),events};
  }
  const clock=ms=>[Math.floor(ms/60000),Math.floor(ms/1000)%60].map(v=>String(v).padStart(2,"0")).join(":");
  function tick(){
    const r=runs.at(-1);
    if(live()) milestones(r);
    if(view!=="home" || !$("elapsed")) return;
    show("elapsed",clock(duration(r)));
    show("micStatus",job?.stream?(trackInfo(job)?.active?"取得済み":"中断"):job?"取得中":"停止");
    show("processing",live()?"動作中":job?.ctx?"出力停止中":"停止");
    show("countsHA","通知 "+stats.devicechange+" 回 ／ マイク停止 "+stats.micStops+" 回 ／ 処理停止 "+stats.processingStops+" 回");
    show("checks",[10,30,60].map(sec=>sec+"秒 "+(r?.checks[sec]?"達成":"—")).join("　"));
    show("latestHA",lastEvent||"なし");
    show("errorHA",lastError||"なし");
    if($("haTech").open) show("haTrace",JSON.stringify(diagnostics(),null,2));
  }
  let testing=false,probe=false,heard=false,needTone=false;
  function panel(){
    return '<section class="ha-info"><div class="ha-ports"><span>集音継続時間</span><b id="elapsed"></b><span>マイク</span><b id="micStatus"></b><span>音声処理</span><b id="processing"></b><span>最新の停止理由</span><b>'+text(lastStop?.reason||"なし")+'</b></div>'+
      button("stability",testing?"簡易実機検証を閉じる":"簡易実機検証","back")+
      '<div '+(testing?"":"hidden")+'><p>① イヤホンを接続　② 音量を下げて集音開始　③ 声が聞こえ続けるか確認</p><p id="checks"></p><small id="countsHA"></small><p>最新イベント　<span id="latestHA"></span></p><p>最新エラー　<span id="errorHA"></span></p></div>'+
      button("copyDiagnostics","停止原因・診断結果をコピー","back")+
      '<details id="haTech"><summary>技術情報・停止ログ</summary><small>機器名・IDを含みます。音声は含みません。</small><pre id="haTrace"></pre></details></section>';
  }
  function recoveryUI(){
    const box=$("haRecovery");
    box.innerHTML="";
    if(job?.awaiting && !job.held){
      const pending=job;
      box.innerHTML=button("confirmRoute","接続と低音量を確認して集音を開始","action");
      bind("confirmRoute",async()=>{
        const n=pending.changes;
        $("confirmRoute").disabled=true;
        try{
          const ds=await list();
          if(job!==pending || pending.changes!==n || pending.held) return;
          if(!changedRoute(pending,ds,"click","confirmRoute")) enable(pending);
        }catch(e){unresolved(pending,"confirmRoute","click",e.message);}
      });
      return;
    }
    if(view!=="home") return;
    if(job?.kind==="input" && job.ready){
      box.innerHTML='<section>マイクを再取得しました。小さく話して入力バーを確認してください。'+button("finishProbe","入力確認を終える","action")+'</section>';
      bind("finishProbe",()=>{stop("STEP_CHANGE","finishProbe","click");message("端末音量を下げて再開してください。");render();});
      return;
    }
    if(job || !recovery) return;
    box.innerHTML='<section class="restore">'+
      (probe?'<p>イヤホンから聞こえましたか？</p>'+button("heardYes","はい","action")+button("heardNo","いいえ・不明","back"):"")+
      button("recheck","接続状態を再確認","back")+button("reacquire","マイクを再取得","back")+
      button("earCheck","イヤホン出力を再確認","back")+button("copyStop","停止理由をコピー","back")+'</section>';
    bind("copyStop",()=>copy(JSON.stringify(lastStop,null,2)));
    bind("recheck",async()=>{
      const id=++revision;
      transition("デバイス状態再確認中");
      try{
        const ds=await list();
        if(id!==revision) return;
        trace("手動再確認",{devices:ds});
        message("認識した入力 "+ds.filter(d=>d.kind==="audioinput").length+" 件、出力 "+ds.filter(d=>d.kind==="audiooutput").length+" 件。実際の出力先はテスト音でご確認ください。");
      }catch(e){if(id===revision) message("機器一覧を取得できません。接続を確認してください。");}
      if(id===revision) transition("停止中");
    });
    bind("reacquire",()=>{selected="";probe=false;start("input");});
    bind("earCheck",()=>{
      if(confirm("イヤホンを接続し、端末音量を最小にしてください。短いテスト音を鳴らします。")){
        probe=false;start("tone");
      }
    });
    bind("heardYes",()=>{probe=false;heard=true;needTone=false;trace("利用者がイヤホンでテスト音を確認");message("イヤホン出力を確認しました。マイク開始後も出力先にご注意ください。");render();});
    bind("heardNo",()=>{probe=false;heard=false;needTone=true;message("イヤホンを接続し直し、出力を再確認してください。");render();});
  }
  function home(){
    const past=saved.good;
    const matches=past && (!job?.input || (job.input.id===past.micId && job.input.name===past.micName));
    const active=live();
    page.innerHTML=button("toggle",active?"■　集音停止":job?"停止する":recovery?"▶　集音を再開":"▶　集音開始","large"+(active?" running":""))+
      '<section>'+bars()+'<div class="ha-ports"><span>入力元</span><b>'+text(job?.input?.name||"未確認")+'</b><span>前回の確認</span><b>'+text(past?.input||"未確認")+'</b><span>確認した出力先</span><b>'+text(heard?"イヤホン（テスト音）":past?past.gear+"（前回）":"未確認")+'</b></div>'+
      (job?.unavailable?'<p class="hint">本体マイクを指定できません。動作確認で入力元をお確かめください。</p>':"")+
      (active && past && !matches?'<p class="warn">以前と異なるマイクです。動作確認をやり直してください。</p>':"")+
      '</section>'+panel()+(testing?'':tuning())+'<p class="hint">入力元の表示は端末からの情報です。実際の音の出入りは「動作確認」で確認できます。</p>';
    bind("stability",()=>{testing=!testing;render();});
    bind("copyDiagnostics",()=>copy(JSON.stringify(diagnostics(),null,2)));
    tick();
    bind("toggle",()=>{
      if(job){stop("USER_STOP","home","click");recovery=false;message("");render();return;}
      if(needTone || probe){
        recovery=true;
        message("「イヤホン出力を再確認」で低音量のテスト音を聞き、イヤホンから聞こえた場合だけ「はい」を押してください。");
        render();
        $("haRecovery").scrollIntoView({block:"start"});
        return;
      }
      if(confirm("イヤホンを接続し、端末の音量を最小にしましたか？\nスピーカーから音が出る場合があります。異音がしたら緊急停止を押してください。\n増幅上限の3倍や音の抑制機能は、耳元の音量の安全性を保証しません。")) start("listen");
    });
    controls();
  }
  const answerButtons=(list,disabled=false)=>list.map((v,i)=>button("reply"+i,text(v),"answer",disabled)).join("");
  function answers(list,choose){list.forEach((v,i)=>bind("reply"+i,()=>choose(v,i)));}
  function go(n){
    if(!(step===4 && n===5 && live())) stop("STEP_CHANGE","go","step");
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
    if(success){saved.good={...row};invalid=false;needTone=false;}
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
    bind("shareAssist",()=>copy(["HEARING ASSIST v0.4.1",...Object.entries(report(r)).map(([k,v])=>k+"　"+(v??"未確認")),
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
        stop("MIC_RESELECT","wizard","change");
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
        stop("STEP_CHANGE","wizard","answer");render();window.scrollTo(0,0);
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
    transition(phase);
    show("haMessage",notice);
    recoveryUI();
    if(view==="home") home();
    if(view==="check") wizard();
  }
  function navigate(id){
    stop("VIEW_CHANGE","navigate","click");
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
  bind("emergency",()=>interrupt("EMERGENCY_STOP","emergency","click","緊急停止しました。端末の音量と接続を確認してください。"));
  setInterval(tick,250);
  navigate("home");
  return {deviceNotification,sessionChanged,hidden};
}
