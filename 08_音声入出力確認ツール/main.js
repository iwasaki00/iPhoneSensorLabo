(() => {
"use strict";
const $ = id => document.getElementById(id);
const show = (id, value) => { $(id).textContent = value; };
const na = "取得不可", unknown = "未確認", ok = "成功", fail = "失敗";
const support = value => value ? "対応" : "未対応";
const stamp = () => new Date().toLocaleString("ja-JP");
const ms = x => Number.isFinite(x) ? (x * 1000).toFixed(1) + " ms" : na;
const media = navigator.mediaDevices;
const Audio = window.AudioContext || window.webkitAudioContext;
const sink = !!window.HTMLMediaElement && "setSinkId" in HTMLMediaElement.prototype;
const webSink = !!Audio && "setSinkId" in Audio.prototype;
const ua = navigator.userAgent;
const ios = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const browser = ua.match(/(?:EdgiOS|Edg|CriOS|FxiOS|Firefox|OPR)\/[\d.]+/) ||
  ua.match(/Chrome\/[\d.]+/) || ua.match(/Version\/[\d.]+.*Safari/);
const os = ios ? "iOS / iPadOS" : navigator.userAgentData?.platform || navigator.platform || na;
const result = {
  マイク取得:unknown, マイク名:na, audioinput:na, audiooutput:na,
  入力レベル検出:unknown, モニター出力:unknown, テスト音:unknown,
  出力先指定API:support(sink || webSink), "出力先（本人回答）":unknown,
  devicechange:"未検知", 推定遅延:na, 使用ブラウザ:browser?.[0] || ua,
  OS情報:os + " " + (ua.match(/\(([^)]*)\)/)?.[1] || ""), 実行日時:stamp()
};
let ctx, session, tone, devices = [], revision = 0, toastTimer, stopped = false;
let guide,assist;
function table(id, fields) {
  const nodes = [];
  for (const [key,value] of Object.entries(fields)) {
    const dt = document.createElement("dt"), dd = document.createElement("dd");
    dt.textContent = key;
    dd.textContent = value == null || value === "" ? na : String(value);
    nodes.push(dt, dd);
  }
  $(id).replaceChildren(...nodes);
}
function report() { table("report",result); }
function log(message) {
  const line = stamp() + "  " + message;
  console.info(line);
  const box = $("log");
  box.append(document.createTextNode(line + "\n"));
  box.scrollTop = box.scrollHeight;
}
function toast(message) {
  show("toast",message);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => show("toast",""),3000);
}
function error(where,e) {
  const hints = {
    NotAllowedError:"Safariのサイトごとのマイク許可と、iPhoneの設定にあるSafariのマイク権限を確認してください。HTTPSでアクセスしているか確認し、GitHub Pages上で実行してください。",
    NotFoundError:"マイクが見つかりません。機器の接続を確認してください。",
    NotReadableError:"マイクを読み取れません。他の通話や録音を終了してください。",
    OverconstrainedError:"指定した音声条件に対応するマイクがありません。",
    AbortError:"処理が中断されました。もう一度お試しください。",
    SecurityError:"ブラウザのセキュリティ設定とHTTPS接続を確認してください。",
    TypeError:"APIの利用条件とHTTPS接続を確認してください。"
  };
  const detail = where + " エラー " + e.name + " " + e.message;
  errors.push(stamp()+" "+detail);
  guide?.fault(detail);
  log(detail);
  show("error", detail + "\n" + (hints[e.name] || "接続とブラウザの対応状況を確認してください。"));
  toast(where + " エラー");
  controls();
}
function controls() {
  const live = !!session?.ready, on = !!session?.on;
  const status = session ? (session.track ? (on ? "モニター出力中" : "入力中") : "マイク許可待ち")
    : $("error").textContent ? "エラー" : stopped ? "停止中" : "未開始";
  show("status",status);
  $("status").className = live ? "live" : status === "エラー" ? "bad" : "";
  $("start").disabled = !!session;
  $("stop").disabled = !session;
  $("on").disabled = !live || !!route || sinkBusy;
  $("off").disabled = !route || !!tone;
  $("test").disabled = !!tone || sinkBusy;
  $("method").disabled=sinkBusy;
  $("output").disabled=sinkBusy;
  $("save").disabled=sinkBusy;
  show("mode",on ? ($("mute").checked ? "ミュート" : "ON") : "OFF");
  $("warning").className = on ? "warn" : "";
  show("warning",on ? "iPhone本体のスピーカーとマイクを同時に使用すると、ハウリングが発生する可能性があります。音量を低くしてお試しください。"
    : "イヤホンを使い、低音量からお試しください。入力から再生までに遅延が生じます。");
  report();
}
const apis={
  "AudioContext":support(Audio),
  "HTMLAudioElement.srcObject":support(window.HTMLMediaElement && "srcObject" in HTMLMediaElement.prototype),
  "MediaStreamAudioDestinationNode":support(Audio?.prototype.createMediaStreamDestination),
  "MediaDevices.getUserMedia":support(media?.getUserMedia),
  "MediaDevices.enumerateDevices":support(media?.enumerateDevices),
  "HTMLMediaElement.setSinkId":support(sink),
  "AudioContext.setSinkId":support(webSink),
  "navigator.mediaDevices.selectAudioOutput":support(typeof media?.selectAudioOutput === "function"),
  "出力先の指定":webSink ? "Web Audioで指定可能（権限依存）" : sink ? "メディア要素のみ対応" : "指定不可"
};
show("route", !webSink && ios ? "iOSが音声出力先を自動決定しています" : "再生方式ごとに指定APIと権限が異なります。");

function inspect() {
  const t = session?.track;
  let settings = {};
  try { settings = t?.getSettings?.() || {}; } catch(e) { log(e.message); }
  const name = devices.find(d => d.kind === "audioinput" && d.deviceId && d.deviceId === settings.deviceId)?.label || t?.label || na;
  if (t) {
    result.マイク名 = name;
    show("name",name);
    show("rate",settings.sampleRate ? settings.sampleRate + " Hz" : "取得不可");
  }
  if(t) settingsNow=settings;
  for(const key of flags) show(key+"Value",settings[key]===undefined ? na : settings[key]?"ON":"OFF");
  const fields = {マイク名:name, label:t?.label, readyState:t?.readyState, enabled:t?.enabled, muted:t?.muted};
  for (const key of "deviceId groupId sampleRate channelCount sampleSize echoCancellation noiseSuppression autoGainControl latency volume".split(" ")) {
    fields[key] = settings[key];
  }
  table("track",{...fields,...settings});
  if (session) session.latency = settings.latency;
  contextInfo();
  report();
}
function contextInfo() {
  const parts = [session?.latency,ctx?.baseLatency,ctx?.outputLatency];
  const total = method()==="web" && parts.every(Number.isFinite) ? ms(parts.reduce((a,b) => a+b)) : na;
  if (session?.track && result.推定遅延 !== total) {
    result.推定遅延 = total;
    report();
  }
  show("delay",total);
  show("lat","推定遅延 "+(method()==="web" ? total : na));
  table("context",{state:ctx?.state, sampleRate:ctx?.sampleRate, baseLatency:ms(parts[1]),
    outputLatency:ms(parts[2]), currentTime:ctx ? ctx.currentTime.toFixed(2)+" s" : na,
    "入力 latency":ms(parts[0]), 推定合計遅延:total});
  $("resume").hidden = !ctx || !["interrupted","suspended"].includes(ctx.state);
}
async function refresh() {
  const version = ++revision;
  let issue = "";
  try {
    if (!media?.enumerateDevices) issue = "enumerateDevices 未対応";
    else {
      const entries = await media.enumerateDevices();
      if (version !== revision) return;
      devices = entries;
    }
  } catch(e) { issue = e.name + " " + e.message; }
  if (version !== revision) return;
  if (issue) devices = [];
  show("list",issue);
  const kinds = ["audioinput","audiooutput"];
  for (const group of [...kinds,"その他"]) {
    const entries = devices.filter(d => group === "その他" ? !kinds.includes(d.kind) : d.kind === group);
    if (group !== "その他") result[group] = issue ? na : entries.length;
    const title = document.createElement("h3");
    title.textContent = group + " · " + (issue ? na : entries.length);
    $("list").append(title);
    for (const {kind,label,deviceId,groupId} of entries) {
      const dl = document.createElement("dl");
      dl.id = "device-" + $("list").childElementCount;
      $("list").append(dl);
      table(dl.id,{kind,label,deviceId,groupId});
    }
  }
  deviceMenus();
  show("counts","入力 " + result.audioinput + " / 出力 " + result.audiooutput);
  log("デバイス一覧再取得 " + (issue || $("counts").textContent));
  inspect();
}
media?.addEventListener?.("devicechange",e => {
  if($("legacy").hidden) return assist?.deviceNotification(e);
  const message = "音声デバイスの変更を検知しました";
  silence("機器変更");
  guide?.interrupt("接続が変わりました。機器を確認し、必要ならマイクを再開してください。");
  resetAnswers();
  result.devicechange = "検知済み";
  log("devicechange " + message);
  show("notice",stamp()+" "+message);
  toast(message);
  refresh();
});
$("refresh").onclick = async () => { await refresh(); toast($("counts").textContent); };

function audioContext() {
  if (!Audio) throw new Error("Web Audio API 未対応");
  if (!ctx || ctx.state === "closed") {
    ctx = new Audio();
    log("AudioContext作成 " + ctx.state);
    ctx.onstatechange = () => {
      log("AudioContext 状態変更 " + ctx.state);
      if(ctx.state!=="running" && route) silence("音声処理停止");
      contextInfo();
    };
    contextInfo();
  }
  return ctx;
}
async function resume(c) {
  if (c.state !== "running") await c.resume?.();
  if (c.state !== "running") throw new Error("音声処理を再開してください");
}
$("resume").onclick = () => resume(ctx).then(() => {show("error",""); controls();}).catch(e => error("AudioContext",e));
const drawing = $("wave").getContext("2d");
function draw(data) {
  if (!drawing) return;
  drawing.clearRect(0,0,800,208);
  drawing.fillStyle = "#4b6488";
  drawing.fillRect(0,103,800,2);
  if (!data) return;
  drawing.beginPath();
  drawing.strokeStyle = "#5aefd6";
  drawing.lineWidth = 2.5;
  for (let i=0;i<data.length;i++) drawing.lineTo(i*800/(data.length-1),104-data[i]*102);
  drawing.stroke();
}
const db = x => 20*Math.log10(x);
const scale = x => Math.min(100,Math.max(0,(db(x)+60)*100/60));
function meter(rms=0,peak=0,bar=0) {
  show("level",Math.round(rms*100)+"%");
  show("peak",Math.round(peak*100)+"%");
  show("rms",rms.toFixed(4));
  show("db",(rms ? db(rms).toFixed(1) : "−∞")+" dBFS");
  $("fill").style.clipPath = "inset(0 "+(100-bar)+"% 0 0)";
  $("hold").style.left = "calc("+scale(peak)+"% - 3px)";
}
function animate(s) {
  const data = new Float32Array(s.analyser.fftSize);
  let peak=0, until=0, bar=0, last=0, frames=0;
  function tick(now) {
    if (session !== s) return;
    s.frame = requestAnimationFrame(tick);
    const dt = now-last;
    if (dt<32) return;
    last=now;
    s.analyser.getFloatTimeDomainData(data);
    let sum=0, max=0;
    for (const x of data) { sum+=x*x; max=Math.max(max,Math.abs(x)); }
    if(max>=0.99) clipping("入力");
    const rms=Math.sqrt(sum/data.length);
    if (max>=peak) { peak=max; until=now+900; }
    else if (now>until) peak=Math.max(max,peak*Math.exp(-dt/700));
    bar+=(scale(rms)-bar)*(1-Math.exp(-dt/85));
    guide?.sample(rms,max,now);
    meter(rms,peak,bar);
    draw(data);
    frames = rms>=0.00316 ? frames+1 : 0;
    if (frames>=3 && result.入力レベル検出!==ok) {
      result.入力レベル検出=ok;
      log("入力レベル検出");
      report();
    }
  }
  s.frame=requestAnimationFrame(tick);
}

function stop() {
  const s=session;
  if (!s) return;
  silence("マイク停止");
  session=null;
  stopped=true;
  cancelAnimationFrame(s.frame);
  s.stream?.getTracks().forEach(t => t.stop());
  for (const node of [s.source,s.analyser,s.gain]) node?.disconnect();
  if (s.ready && result.入力レベル検出===unknown) result.入力レベル検出=fail;
  if (s.track) show("error","");
  show("name","マイクは停止しています");
  show("rate","— Hz");
  $("low").checked=false;
  $("volume").value=10;
  volume();
  draw();
  meter();
  inspect();
  controls();
  log("マイク停止");
}
$("stop").onclick=stop;
$("start").onclick=async () => {
  if (session) return;
  silence("マイク開始");
  resetAnswers();
  const s=session={};
  Object.assign(result,{マイク取得:unknown,マイク名:na,入力レベル検出:unknown,モニター出力:unknown,推定遅延:na,実行日時:stamp()});
  show("error","");
  log("マイク開始");
  controls();
  let phase="getUserMedia";
  try {
    if (!window.isSecureContext) throw new DOMException("HTTPSで開いてください","SecurityError");
    if (!media?.getUserMedia) throw new Error("getUserMedia 未対応");
    // 許可ダイアログより先に、タップの処理内で再開を要求する。
    if (Audio) {
      try {
        const c=audioContext();
        resume(c).catch(e => log("AudioContext " + e.message));
      } catch(e) { log(e.message); }
    }
    const stream=await media.getUserMedia({audio:constraints()});
    if (session!==s) { stream.getTracks().forEach(t=>t.stop()); return; }
    s.stream=stream;
    s.track=stream.getAudioTracks()[0];
    if (!s.track || s.track.readyState==="ended") throw new DOMException("入力なし","NotFoundError");
    log("マイク許可成功");
    result.マイク取得=ok;
    s.track.onended=() => { if(session===s) { stop(); error("マイク",new Error("入力が終了しました")); } };
    s.track.onmute=s.track.onunmute=() => { if(session===s) {log("マイク muted="+s.track.muted); if(s.track.muted) silence("入力中断"); inspect();} };
    inspect();
    refresh();
    phase="Web Audio";
    if (!Audio) {
      show("error","Web Audio API 未対応のため、マイク情報のみ表示します。");
      log("Web Audio API 未対応");
      controls();
      return;
    }
    const c=audioContext();
    s.source=c.createMediaStreamSource(stream);
    s.analyser=c.createAnalyser();
    s.analyser.fftSize=1024;
    if (!s.analyser.getFloatTimeDomainData) throw new Error("波形取得に未対応です");
    s.source.connect(s.analyser);
    s.gain=c.createGain();
    volume();
    s.source.connect(s.gain);
    s.ready=true;
    animate(s);
    controls();
    contextInfo();
  } catch(e) {
    if (session!==s) return;
    if (phase==="getUserMedia") {
      result.マイク取得=fail;
      if (e.name==="NotAllowedError") log("マイク許可拒否");
    }
    stop();
    error(phase,e);
  }
};
// Route Lab shares the diagnostic stream and a single playback element.
const player = document.createElement("audio");
player.setAttribute("playsinline","");
let elementVolume=false;
try {
  player.volume=0.25;
  elementVolume=player.volume===0.25;
  player.volume=1;
} catch { elementVolume=false; }
const method = () => $("method").value;
const flags = ["echoCancellation","noiseSuppression","autoGainControl"];
const choices = ["不明","iPhone本体","有線ヘッドセット","Bluetoothヘッドセット","USBマイク","外部スピーカー","その他","音声なし"];
const errors = [];
let audioSession, settingsNow={}, route, sinkBusy=false, lastSink="未試行", picked, clipUntil=0;
try { audioSession = navigator.audioSession; } catch(e) { log(e.message); }
function sessionInfo() {
  try {
    return {requested:$("type").value, actual:audioSession?.type ?? "未対応",state:audioSession?.state ?? na};
  } catch(e) {
    return {requested:$("type").value,actual:na,state:e.message};
  }
}
function readSession() {
  const info=sessionInfo();
  show("actual","セッション取得値　"+info.actual+"　/　状態 "+info.state);
  return info;
}
$("type").disabled=!audioSession || !("type" in audioSession);
audioSession?.addEventListener?.("statechange",()=>{
  if($("legacy").hidden) return assist?.sessionChanged();
  log("AudioSession "+JSON.stringify(readSession()));
  if (sessionInfo().state==="interrupted") silence("セッション中断");
  inspect();
});
for(const id of ["gear","heardIn","heardOut"]) {
  for(const choice of choices) $(id).add(new Option(choice,choice));
}
function resetAnswers(){
  if(!session?.track) {
    settingsNow={};
    result.マイク名=na;
    result.推定遅延=na;
  }
  $("low").checked=false;
  $("heardIn").value=$("heardOut").value="不明";
  $("verdict").value=unknown;
  $("answers").hidden=true;
  result.テスト音=unknown;
  result["出力先（本人回答）"]=unknown;
  result.モニター出力=unknown;
  report();
}
function switchView(lab){
  if(!lab && method()==="raw" && !elementVolume) silence("直結の終了");
  document.body.classList.toggle("testing",lab);
  $("normal").setAttribute("aria-pressed",String(!lab));
  $("lab").setAttribute("aria-pressed",String(lab));
  if (!lab && (method()!=="web" || $("type").value!=="auto")) {
    toast("LABの設定を継続します");
  }
}
$("normal").onclick=()=>switchView(false);
$("lab").onclick=()=>switchView(true);
function constraints(){
  const values=Object.fromEntries(flags.map(key=>[key,$(key).checked]));
  if ($("input").value) values.deviceId={exact:$("input").value};
  return values;
}
function changeInput(){
  silence("入力条件変更");
  stop();
  resetAnswers();
  log("マイク要求 "+JSON.stringify(constraints()));
  toast("次のマイク開始時に適用します");
}
for(const key of flags){
  const label=document.createElement("label");
  label.innerHTML='<input type="checkbox" checked id="'+key+'">'+key+'<span id="'+key+'Value"></span>';
  $("constraints").append(label);
  $(key).onchange=changeInput;
}
$("input").onchange=changeInput;
function deviceMenus(){
  for(const id of ["input","output"]){
    const el=$(id), value=el.value;
    el.replaceChildren(new Option("システム既定",""));
    const list=devices.filter(d=>d.kind==="audio"+id && d.deviceId);
    if(id==="output" && picked && !list.some(d=>d.deviceId===picked.deviceId)) list.push(picked);
    list.forEach((d,i)=>el.add(new Option(d.label || "機器 "+(i+1),d.deviceId)));
    if(value && !list.some(d=>d.deviceId===value)) el.add(new Option("一覧外の選択機器",value));
    el.value=value;
  }
}
function updatePath(){
  const web=method()==="web";
  const systemOnly=method()==="raw" && !elementVolume;
  $("systemOnly").hidden=!systemOnly;
  $("volume").disabled=systemOnly;
  show("amount",systemOnly ? "端末側" : $("volume").value+"%");
  show("path",web ? "マイク → Gain → AudioContext.destination" :
    method()==="raw" ? "マイク → HTMLAudioElement（直結）。テスト音のみ生成用のStreamDestinationを使います。" :
    "マイク → Gain → StreamDestination → HTMLAudioElement");
  $("choose").disabled=sinkBusy || !media?.selectAudioOutput;
  $("apply").disabled=sinkBusy || !(web ? webSink : sink);
  show("sink",lastSink+"　/　sinkId 読み戻し "+sinkValue());
}
function sinkValue(){
  const target=method()==="web" ? ctx : player;
  return target?.sinkId==="" ? "既定" : target?.sinkId ?? na;
}
$("output").onchange=()=>{
  silence("出力候補変更");
  resetAnswers();
  lastSink="未適用";
  log("出力候補 "+$("output").selectedOptions[0].text);
  updatePath();
};
async function applySink(choose){
  if(sinkBusy) return;
  silence("出力先変更");
  resetAnswers();
  sinkBusy=true;
  lastSink="要求中";
  updatePath();
  controls();
  try{
    if(choose){
      picked=await media.selectAudioOutput();
      deviceMenus();
      $("output").value=picked.deviceId;
      log("selectAudioOutput "+picked.label);
    }
    const target=method()==="web" ? audioContext() : player;
    if(!target.setSinkId) throw new Error("この再生方式の指定APIは未対応です");
    await target.setSinkId($("output").value);
    lastSink="指定要求を受理（実音未確認）";
    log(method()+" "+lastSink+" "+sinkValue());
  }catch(e){
    lastSink="指定失敗 "+e.name;
    error("出力先指定",e);
  }finally{
    sinkBusy=false;
    controls();
    updatePath();
  }
}
$("apply").onclick=()=>applySink(false);
$("choose").onclick=()=>applySink(true);
for(const id of ["gear","type","method"]){
  $(id).onchange=()=>{
    silence("設定変更");
    resetAnswers();
    log($(id).labels[0].firstChild.textContent+" "+$(id).value);
    if(id==="type"){
      try{
        audioSession.type=$("type").value;
        if(readSession().actual!==$("type").value) throw new Error("要求と取得値が一致しません");
      }catch(e){error("AudioSession",e);}
      log("AudioSession "+JSON.stringify(readSession()));
      setTimeout(()=>{inspect();log("変更後 "+JSON.stringify(readSession())+" / mic "+(session?.track?.readyState||"OFF")+" / context "+ctx?.state);},700);
    }
    if(id==="method") lastSink="未試行";
    updatePath();
    contextInfo();
  };
}
$("low").onchange=()=>{if(!$("low").checked) silence("端末音量確認解除");};
function disposeRoute(){
  const r=route;
  route=null;
  if(!r) return;
  clearTimeout(r.timeout);
  cancelAnimationFrame(r.frame);
  clearInterval(r.fade);
  player.muted=true;
  player.pause();
  player.srcObject=null;
  if(r.tap) { try {r.tap.disconnect(r.meter);} catch(e){log(e.message);} }
  r.node?.disconnect();
  r.meter?.disconnect();
  r.dest?.stream.getTracks().forEach(t=>t.stop());
  show("outDb","−∞ dBFS");
  $("out").value=-60;
  if(Date.now()>=clipUntil) show("clip","出力待機中");
}
function silence(reason){
  if(route || tone) log(reason+" / 出力停止");
  if(session?.on) log("モニター出力OFF");
  if(session) session.on=false;
  disposeRoute();
  endTone();
  controls();
}
$("panic").onclick=()=>{
  $("mute").checked=true;
  silence("緊急ミュート");
  stop();
  guide?.interrupt("緊急停止しました。音量を下げてから再開してください。");
  log("緊急ミュート / 入出力停止");
  toast("全出力とマイクを停止しました");
};
function clipping(source){
  if(Date.now()<clipUntil) return;
  clipUntil=Date.now()+2000;
  const message=source+" クリップ注意";
  show("clip",message);
  $("clip").className="warn";
  log(message);
  setTimeout(()=>{
    if(Date.now()>=clipUntil){
      $("clip").className="";
      show("clip",route ? "信号出力中" : "出力待機中");
    }
  },2050);
}
function measureOutput(r){
  const data=new Float32Array(r.meter.fftSize);
  function sample(){
    if(route!==r) return;
    r.meter.getFloatTimeDomainData(data);
    let sum=0,peak=0;
    const gain=r.raw ? (player.muted ? 0 : elementVolume ? player.volume : 1) : 1;
    for(const x of data){sum+=(x*gain)**2;peak=Math.max(peak,Math.abs(x*gain));}
    const level=db(Math.sqrt(sum/data.length));
    if (!r.test) guide?.output(level);
    $("out").value=Math.max(-60,level);
    show("outDb",(Number.isFinite(level)?level.toFixed(1):"−∞")+" dBFS");
    if(peak>=0.99) clipping("出力");
    r.frame=requestAnimationFrame(sample);
  }
  sample();
}
function volume(){
  const value=Number($("volume").value);
  show("amount",$("volume").disabled ? "端末側" : value+"%");
  const target=$("mute").checked ? 0 : value/100;
  const s=session;
  if(s?.gain){
    const param=s.gain.gain;
    param.cancelScheduledValues(ctx.currentTime);
    param.setTargetAtTime(target,ctx.currentTime,0.025);
  }
  if(route?.raw){
    const r=route;
    clearInterval(r.fade);
    if(!elementVolume){
      player.muted=$("mute").checked;
      return;
    }
    player.muted=!target;
    const from=player.volume;
    let step=0;
    r.fade=setInterval(()=>{
      if(route!==r || ++step>=10) clearInterval(r.fade);
      if(route===r) player.volume=from+(target-from)*step/10;
    },12);
  }
}
// For direct monitoring the element owns the original stream. Never stop its
// tracks when tearing down the playback graph.
async function connect(r,node){
  const c=audioContext();
  r.raw=method()==="raw" && !r.test;
  r.element=method()!=="web";
  r.meter=c.createAnalyser();
  r.meter.fftSize=1024;
  if(r.raw){
    if(!elementVolume && (!$("low").checked || (!document.body.classList.contains("testing") && !guide?.active()))) {
      throw new Error("LABで端末音量の確認が必要です。方式03ではアプリの音量を使えます。");
    }
    if(elementVolume) player.volume=0;
    session.source.connect(r.meter);
    r.tap=session.source;
  }else{
    r.node=node;
    node.connect(r.meter);
    if(r.element) r.dest=c.createMediaStreamDestination();
    node.connect(r.dest || c.destination);
  }
  if(r.element){
    player.srcObject=r.raw ? session.stream : r.dest.stream;
    if(!r.raw && elementVolume) player.volume=1;
    player.muted=!r.test && $("mute").checked;
  }
  await Promise.all([resume(c),r.element ? player.play() : undefined]);
  if(route!==r) return;
  if(!r.test) volume();
  updatePath();
  measureOutput(r);
  if(Date.now()>=clipUntil) show("clip","信号出力中");
}
for(const name of ["pause","ended","error","stalled","waiting","playing"]){
  player.addEventListener(name,()=>{
    log("HTMLAudioElement "+name);
    if(route?.element && (name==="error" || name==="ended" || (name==="pause" && player.paused))){
      error("音声要素",new Error(name));
      silence("再生中断");
    }
  });
}
$("volume").oninput=volume;
$("mute").onchange=() => { volume(); controls(); };
$("on").onclick=async () => {
  const s=session;
  if (!s?.ready || route || sinkBusy) return;
  const r=route={test:false};
  r.timeout=setTimeout(()=>{if(route===r){silence("接続タイムアウト");result.モニター出力=fail;error("モニター出力",new Error("接続がタイムアウトしました"));}},6000);
  controls();
  try {
    s.gain.gain.cancelScheduledValues(ctx.currentTime);
    s.gain.gain.value=0;
    await connect(r,s.gain);
    if (route!==r) return;
    clearTimeout(r.timeout);
    s.on=true;
    result.モニター出力=ok;
    log("モニター出力ON "+method());
    controls();
  } catch(e) {
    if (route!==r) return;
    result.モニター出力=fail;
    silence("接続失敗");
    error("モニター出力",e);
  }
};
$("off").onclick=()=>silence("手動");
function endTone() {
  if (!tone) return;
  if(route===tone) disposeRoute();
  tone.osc?.disconnect();
  tone.gain?.disconnect();
  clearTimeout(tone.timer);
  tone=null;
  controls();
}
$("test").onclick=async () => {
  if (tone || sinkBusy) return;
  silence("テスト音へ切替");
  const job=route=tone={test:true};
  result.テスト音=unknown;
  result["出力先（本人回答）"]=unknown;
  $("answers").hidden=true;
  for (const b of $("answers").querySelectorAll("button")) b.setAttribute("aria-pressed","false");
  controls();
  function failed(e) {
    if (job!==tone) return;
    result.テスト音=fail;
    endTone();
    error("テスト音",e);
  }
  job.timer=setTimeout(()=>failed(new Error("再生がタイムアウトしました")),4000);
  try {
    const c=audioContext();
    const osc=job.osc=c.createOscillator(), gain=job.gain=c.createGain();
    await connect(job,gain);
    if(job!==tone) return;
    osc.frequency.value=440;
    const t=c.currentTime;
    gain.gain.setValueAtTime(0,t);
    gain.gain.linearRampToValueAtTime(0.035,t+0.025);
    gain.gain.setValueAtTime(0.035,t+0.25);
    gain.gain.linearRampToValueAtTime(0,t+0.3);
    osc.connect(gain);

    osc.onended=() => {
      if (job!==tone) return;
      setTimeout(()=>{if(job===tone){$("answers").hidden=false; endTone(); guide?.played();}},job.element ? 350 : 0);
    };
    osc.start(t);
    osc.stop(t+0.3);
    log("テスト音再生 440 Hz / 0.3 秒 "+method());
  } catch(e) { failed(e); }
};
$("answers").onclick=e => {
  if (e.target.tagName!=="BUTTON") return;
  const answer=e.target.textContent;
  for (const b of $("answers").querySelectorAll("button")) b.setAttribute("aria-pressed",String(b===e.target));
  result["出力先（本人回答）"]=answer;
  result.テスト音=answer==="音が聞こえない" ? fail : answer==="分からない" ? unknown : ok;
  log("テスト音の回答 "+answer);
  report();
};
async function copy(text) {
  $("manual").hidden=true;
  if (!text) return toast("ログは空です");
  try {
    await navigator.clipboard.writeText(text);
    toast("コピーしました");
  } catch {
    const box=$("manual");
    box.hidden=false;
    box.value=text;
    box.focus();
    box.select();
    toast("選択した文字をコピーしてください");
  }
}
$("copy").onclick=()=>copy(Object.entries(result).map(([k,v])=>k+"："+v).join("\n"));
$("copyLog").onclick=()=>copy($("log").textContent);
$("clear").onclick=()=>{show("log",""); $("manual").hidden=true; $("manual").value="";};
window.addEventListener("pagehide",()=>{
  stop();
  endTone();
  closeContext();
});
setInterval(()=>{
  readSession();
  if (ctx && $("context").parentElement.open) contextInfo();
},500);
apis["navigator.audioSession"]=support(!$("type").disabled);
table("apis",apis);
const storageKey="audio-route-lab-v020";
let historyRows=[], storageFailed=false;
try{
  historyRows=JSON.parse(localStorage.getItem(storageKey)||"[]");
  if(!Array.isArray(historyRows) || historyRows.some(row=>!row || !Number.isInteger(row.number))) throw new Error("履歴形式エラー");
}catch(e){
  historyRows=[];
  storageFailed=true;
  error("履歴読込",e);
}
function renderHistory(){
  show("history","");
  show("count",historyRows.length+" 件");
  show("number","次回 #"+(historyRows.length+1));
  for(const row of historyRows.slice().reverse()){
    const item=document.createElement("details"), title=document.createElement("summary"), data=document.createElement("pre");
    title.textContent="#"+row.number+"　"+row.gear+" / "+row.method+"　"+row.verdict;
    item.ontoggle=()=>{data.textContent=item.open ? JSON.stringify(row,null,2) : "";};
    item.append(title,data);
    $("history").append(item);
  }
  $("json").disabled=$("csv").disabled=!historyRows.length;
}
$("save").onclick=()=>{
  inspect();
  const input=$("heardIn").value, output=$("heardOut").value;
  const verdict=$("verdict").value;
  if(verdict===ok && (!choices.slice(2,4).includes(input) || output!=="iPhone本体" || result.モニター出力!==ok)){
    return toast("成功には原音モニターの接続と、ヘッドセット入力・本体出力の確認が必要です");
  }
  const entry={
    number:historyRows.length+1,date:new Date().toISOString(),version:"0.4.1",gear:$("gear").value,
    session:readSession(),method:method(),requested:constraints(),settings:settingsNow,
    microphone:session?.track?.label||result.マイク名,enabled:session?.track?.enabled??false,
    devices:devices.map(({kind,label,deviceId,groupId})=>({kind,label,deviceId,groupId})),
    sinkRequested:$("output").value,sinkRead:sinkValue(),sinkResult:lastSink,
    api:apis,latency:result.推定遅延,monitor:result.モニター出力,
    volume:$("volume").disabled ? "端末側" : $("volume").value,muted:$("mute").checked,test:result["出力先（本人回答）"],
    input,output,verdict,notes:$("notes").value,errors:errors.slice(),browser:ua
  };
  record(entry);
  errors.length=0;
  $("notes").value="";
  $("verdict").value=unknown;
};
function record(entry){
  historyRows.push(entry);
  try{
    if(storageFailed) throw new Error("履歴を読み込めません");
    localStorage.setItem(storageKey,JSON.stringify(historyRows));
    toast("実験 #"+entry.number+" を保存しました");
  }catch(e){
    error("履歴保存",e);
    toast("一時記録のみです。ページを閉じる前に書き出してください");
  }
  log("実験 #"+entry.number+" "+verdict);
  renderHistory();
}
function csvField(value){
  let text=typeof value==="object" ? JSON.stringify(value) : String(value);
  if(/^[\s]*[=+@-]/.test(text)) text="'"+text;
  return '"'+text.replaceAll('"','""')+'"';
}
function download(format){
  const keys=[...new Set(historyRows.flatMap(row=>Object.keys(row)))];
  const json=format==="json";
  const body=json ? JSON.stringify(historyRows,null,2) : "\ufeff"+[keys,...historyRows.map(row=>keys.map(k=>row[k]??""))].map(row=>row.map(csvField).join(",")).join("\r\n");
  const link=document.createElement("a");
  link.href=URL.createObjectURL(new Blob([body],{type:json?"application/json":"text/csv;charset=utf-8"}));
  link.download="route-lab-"+Date.now()+"."+format;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(()=>URL.revokeObjectURL(link.href),60000);
}
$("json").onclick=()=>download("json");
$("csv").onclick=()=>download("csv");
renderHistory();
deviceMenus();
readSession();
updatePath();

function closeContext(){
  if(!ctx) return;
  ctx.onstatechange=null;
  ctx.close?.().catch(e=>log(e.message));
  ctx=null;
  contextInfo();
}
function shutdown(){
  silence("安全停止");
  stop();
  closeContext();
  $("low").checked=false;
}
document.addEventListener("visibilitychange",e=>{
  if($("legacy").hidden) return assist?.hidden(e);
  if(document.hidden){
    shutdown();
    guide?.interrupt("画面を離れたため停止しました。音量と接続を確認してください。");
  }
});
function configure(type,way,requested){
  shutdown();
  if(sinkBusy) return "出力先の変更中です";
  if(!Audio?.prototype.createAnalyser || !Audio.prototype.createOscillator) return "Web Audio 未対応";
  if(way!=="web" && (!Audio.prototype.createMediaStreamDestination || !("srcObject" in player))) return "音声要素への出力が未対応";
  if($("type").disabled && type!=="auto") return "音声セッションの変更が未対応";
  $("type").value=type;
  $("method").value=way;
  $("volume").value=5;
  $("mute").checked=false;
  for(const key of flags) $(key).checked=requested?.[key]??true;
  const id=requested?.deviceId?.exact || "";
  $("input").value=id;
  if(id && $("input").value!==id) return "保存時のマイクが一覧にありません";
  if(!$("type").disabled){
    audioSession.type=type;
    if(readSession().actual!==type) return "セッションの取得値が要求と異なります";
  }
  updatePath();
  log("ガイド設定 "+type+" / "+way);
  return "";
}
guide=initGuide({
  $,show,log,toast,copy,download,record,historyRows,configure,shutdown,silence,switchView,
  systemVolume:!elementVolume,
  state:()=>({
    mic:!!session?.ready && session.track.readyState==="live" && !session.track.muted && ctx?.state==="running",
    pending:!!session && !session.track, track:!!session?.track,
    monitor:!!session?.on, playing:!!tone, busy:!!route, suspended:!!ctx && ctx.state!=="running"
  }),
  snapshot:()=>({
    session:sessionInfo(),requested:constraints(),settings:settingsNow,microphone:result.マイク名,
    devices:devices.map(({kind,label,deviceId,groupId})=>({kind,label,deviceId,groupId})),
    latency:result.推定遅延,api:apis,browser:ua,os:result.OS情報,sinkRead:sinkValue()
  })
});
assist=initAssist({$,show,log,copy,toast,leave(){
  $("easy").click();
  shutdown();
  show("notice","");
  show("error","");
}});
draw();
controls();
inspect();
refresh();
})();
