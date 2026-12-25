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
  $("on").disabled = !live || on;
  $("off").disabled = !on;
  $("test").disabled = !!tone;
  show("mode",on ? ($("mute").checked ? "ミュート" : "ON") : "OFF");
  $("warning").className = on ? "warn" : "";
  show("warning",on ? "iPhone本体のスピーカーとマイクを同時に使用すると、ハウリングが発生する可能性があります。音量を低くしてお試しください。"
    : "イヤホンを使い、低音量からお試しください。入力から再生までに遅延が生じます。");
  report();
}
table("apis",{
  "HTMLMediaElement.setSinkId":support(sink),
  "AudioContext.setSinkId":support(webSink),
  "navigator.mediaDevices.selectAudioOutput":support(typeof media?.selectAudioOutput === "function"),
  "出力先の指定":webSink ? "Web Audioで指定可能（権限依存）" : sink ? "メディア要素のみ対応" : "指定不可"
});
show("route", !webSink && ios ? "iOSが音声出力先を自動決定しています" : "このツールはシステムの既定の出力先を使います。");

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
  const total = parts.every(Number.isFinite) ? ms(parts.reduce((a,b) => a+b)) : na;
  if (session?.track && result.推定遅延 !== total) {
    result.推定遅延 = total;
    report();
  }
  show("delay",total);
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
  show("counts","入力 " + result.audioinput + " / 出力 " + result.audiooutput);
  log("デバイス一覧再取得 " + (issue || $("counts").textContent));
  inspect();
}
media?.addEventListener?.("devicechange",() => {
  const message = "音声デバイスの変更を検知しました";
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
    const rms=Math.sqrt(sum/data.length);
    if (max>=peak) { peak=max; until=now+900; }
    else if (now>until) peak=Math.max(max,peak*Math.exp(-dt/700));
    bar+=(scale(rms)-bar)*(1-Math.exp(-dt/85));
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
  session=null;
  stopped=true;
  if (s.on) log("モニター出力OFF");
  cancelAnimationFrame(s.frame);
  s.stream?.getTracks().forEach(t => t.stop());
  for (const node of [s.source,s.analyser,s.gain]) node?.disconnect();
  if (s.ready && result.入力レベル検出===unknown) result.入力レベル検出=fail;
  if (s.track) show("error","");
  show("name","マイクは停止しています");
  show("rate","— Hz");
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
    const stream=await media.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true}});
    if (session!==s) { stream.getTracks().forEach(t=>t.stop()); return; }
    s.stream=stream;
    s.track=stream.getAudioTracks()[0];
    if (!s.track || s.track.readyState==="ended") throw new DOMException("入力なし","NotFoundError");
    log("マイク許可成功");
    result.マイク取得=ok;
    s.track.onended=() => { if(session===s) { stop(); error("マイク",new Error("入力が終了しました")); } };
    s.track.onmute=s.track.onunmute=() => { if(session===s) inspect(); };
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
function volume() {
  const value=Number($("volume").value);
  show("amount",value+"%");
  if (session?.gain) session.gain.gain.value=$("mute").checked ? 0 : value/100;
}
$("volume").oninput=volume;
$("mute").onchange=() => { volume(); controls(); };
$("on").onclick=async () => {
  const s=session;
  if (!s?.ready || s.on) return;
  try {
    await resume(ctx);
    if (session!==s || s.on) return;
    s.gain.connect(ctx.destination);
    s.on=true;
    result.モニター出力=ok;
    log("モニター出力ON");
    controls();
  } catch(e) {
    if (session!==s) return;
    result.モニター出力=fail;
    error("モニター出力",e);
  }
};
$("off").onclick=() => {
  if (!session?.on) return;
  session.gain.disconnect();
  session.on=false;
  log("モニター出力OFF");
  controls();
};
function endTone() {
  if (!tone) return;
  tone.osc?.disconnect();
  tone.gain?.disconnect();
  clearTimeout(tone.timer);
  tone=null;
  controls();
}
$("test").onclick=async () => {
  if (tone) return;
  const job=tone={};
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
    await resume(c);
    if (job!==tone) return;
    const osc=job.osc=c.createOscillator(), gain=job.gain=c.createGain();
    osc.frequency.value=440;
    const t=c.currentTime;
    gain.gain.setValueAtTime(0,t);
    gain.gain.linearRampToValueAtTime(0.035,t+0.025);
    gain.gain.setValueAtTime(0.035,t+0.25);
    gain.gain.linearRampToValueAtTime(0,t+0.3);
    osc.connect(gain);
    gain.connect(c.destination);
    osc.onended=() => {
      if (job!==tone) return;
      $("answers").hidden=false;
      endTone();
    };
    osc.start(t);
    osc.stop(t+0.3);
    log("テスト音再生 440 Hz / 0.3 秒");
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
  ctx?.close?.().catch(e=>log(e.message));
});
setInterval(()=>{
  if (ctx && $("context").parentElement.open) contextInfo();
},500);
draw();
controls();
inspect();
refresh();
})();
