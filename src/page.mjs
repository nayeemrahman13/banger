import { QR_LIBRARY } from './qrcode-lib.mjs';

export function renderSetupPage(origin) {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content">
  <meta name="theme-color" content="#171419">
  <meta name="color-scheme" content="light">
  <title>Banger — songs from texts</title>
  <link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E%3Crect width='64' height='64' rx='16' fill='%23ff4d67'/%3E%3Cpath d='M40 16v24.5a8.5 8.5 0 1 1-4-7.2V22l14-3v19.5' fill='none' stroke='white' stroke-width='5' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E">
  <meta name="mobile-web-app-capable" content="yes">
  <meta name="apple-mobile-web-app-capable" content="yes">
  <style>
    :root{
      color-scheme:light;
      --bg:#171419;
      --surface:#fffdf9;
      --ink:#241821;
      --muted:#71616c;
      --line:rgba(36,24,33,.12);
      --blue:#ff4d67;
      --blue-soft:#fff0f3;
      --hero:#fffaf5;
      --hero-muted:#b9adb8;
      --hero-line:rgba(255,255,255,.13);
      --green:#1db954;
      --pink:#fa2d48;
      --fill:#f3e7df;
      --ease-out:cubic-bezier(.23,1,.32,1);
    }
    *{box-sizing:border-box}
    html{
      -webkit-tap-highlight-color:transparent;
      -webkit-text-size-adjust:100%;
      background:var(--bg);
    }
    body{
      margin:0;
      min-height:100svh;
      background:var(--bg);
      color:var(--hero);
      font:16px/1.47 -apple-system,BlinkMacSystemFont,"SF Pro Text",system-ui,sans-serif;
      font-optical-sizing:auto;
      text-rendering:optimizeLegibility;
    }
    main{
      width:min(100% - 32px,600px);
      margin:0 auto;
      padding:calc(20px + env(safe-area-inset-top,0px)) 0 calc(44px + env(safe-area-inset-bottom,0px));
    }
    .topbar{display:flex;align-items:center;justify-content:space-between;min-height:34px;margin-bottom:36px}
    .brand{display:flex;align-items:center;gap:9px;font-weight:700;letter-spacing:-.01em}
    .mark{display:grid;place-items:center;width:28px;height:28px;border-radius:9px;background:var(--blue);color:white;font-size:15px;line-height:1;box-shadow:0 4px 14px rgba(255,77,103,.3)}
    .step-label{color:var(--hero-muted);font-size:13px;font-weight:600;font-variant-numeric:tabular-nums}
    .progress{height:3px;border-radius:99px;background:var(--hero-line);overflow:hidden;margin:10px 0 28px}
    .progress span{display:block;width:100%;height:100%;background:var(--blue);border-radius:inherit;transform:scaleX(.25);transform-origin:left;transition:transform 220ms var(--ease-out)}
    h1{font-size:clamp(40px,8vw,58px);line-height:.98;letter-spacing:-.045em;margin:0 0 16px;font-weight:800;color:var(--hero)}
    h1 em{font-style:normal;color:var(--blue);letter-spacing:-.05em}
    .story{display:grid;grid-template-columns:minmax(0,1fr) 32px minmax(0,1fr);align-items:center;gap:10px;margin:30px 0 28px;max-width:560px}
    .story-card{min-height:96px;border-radius:16px;padding:13px;display:flex;flex-direction:column;justify-content:space-between}
    .story-message{background:#241d26;border:1px solid var(--hero-line);color:var(--hero);transform:rotate(-1deg)}
    .story-playlist{background:var(--surface);color:var(--ink);box-shadow:0 14px 34px rgba(0,0,0,.24);transform:rotate(1deg)}
    .story-label{font-size:11px;letter-spacing:.09em;text-transform:uppercase;font-weight:750}
    .story-message .story-label{color:#a99eaa}.story-playlist .story-label{color:var(--muted)}
    .story-card b{font-size:15px;letter-spacing:-.01em;line-height:1.25}
    .story-link{display:block;color:#9d8ea0;font-size:11px;font-weight:500;line-height:1.25;margin-top:5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .story-arrow{color:var(--blue);font-size:25px;text-align:center;font-weight:800}
    .story-status{color:#008a45;font-size:12px;font-weight:700}
    .lede{font-size:20px;line-height:1.38;letter-spacing:-.01em;color:var(--hero-muted);margin:0;max-width:34rem}
    .lede b{color:var(--hero);font-weight:650}
    .panel{
      background:var(--surface);
      color:var(--ink);
      border:1px solid var(--line);
      border-radius:20px;
      padding:24px;
      box-shadow:0 24px 80px rgba(0,0,0,.34);
    }
    .panel:not(.hidden){animation:panel-in 180ms var(--ease-out) both}
    @keyframes panel-in{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:translateY(0)}}
    .kicker{color:var(--muted);font-size:13px;font-weight:650;margin:0 0 7px;font-variant-numeric:tabular-nums}
    .panel h2{font-size:27px;line-height:1.12;letter-spacing:-.025em;margin:0 0 10px;font-weight:700}
    .panel p{margin:8px 0}.muted{color:var(--muted)}.small{font-size:14px;line-height:1.42}.ok{color:#008a45}.warn{color:#9f5800}
    .service-grid{display:grid;gap:10px;margin-top:18px}
    .service{
      position:relative;
      display:flex;
      align-items:center;
      gap:13px;
      width:100%;
      min-height:74px;
      border:1px solid var(--line);
      border-radius:18px;
      padding:14px 44px 14px 14px;
      background:var(--surface);
      color:var(--ink);
      cursor:pointer;
      text-align:left;
      font-weight:400;
      box-shadow:none;
    }
    .service-icon{display:grid;place-items:center;flex:0 0 42px;width:42px;height:42px;border-radius:13px;color:white;font-size:19px;font-weight:700}
    .service-icon.spotify{background:var(--green)}.service-icon.apple{background:linear-gradient(135deg,#fc5c7d,var(--pink))}
    .service-copy{display:block;min-width:0}.service-copy b{display:block;font-size:17px;letter-spacing:-.01em;margin-bottom:2px}.service-copy span{display:block;color:var(--muted);font-size:14px;line-height:1.35}
    .service:after{content:"›";position:absolute;right:17px;top:50%;transform:translateY(-50%);color:#c7c7cc;font-size:25px;font-weight:400;transition:transform 140ms var(--ease-out),color 140ms}
    .service.active{border-color:var(--blue);background:var(--blue-soft);box-shadow:0 0 0 1px var(--blue) inset}
    .service.active:after{color:var(--blue);transform:translateY(-50%) translateX(2px)}
    button,.button{
      width:100%;
      min-height:52px;
      border:0;
      border-radius:999px;
      background:var(--ink);
      color:white;
      font:inherit;
      font-weight:650;
      letter-spacing:-.01em;
      padding:14px 20px;
      cursor:pointer;
      text-decoration:none;
      display:flex;
      align-items:center;
      justify-content:center;
      gap:8px;
      margin:18px 0 0;
      box-shadow:none;
      touch-action:manipulation;
      user-select:none;
      -webkit-user-select:none;
      transition:transform 120ms var(--ease-out),background 120ms,opacity 120ms;
    }
    button:active,.button:active,.service:active{transform:scale(.98)}
    button.secondary,.button.secondary{background:var(--fill);color:var(--ink)}
    button.text-button{width:auto;min-height:0;background:none;border:0;color:var(--muted);padding:8px 4px;margin:8px 0 0;font-size:14px;font-weight:500}
    button:disabled{opacity:.38;cursor:not-allowed;transform:none}
    ol{padding-left:23px;margin:14px 0 2px}.steps li{margin:11px 0;padding-left:3px}.steps li::marker{font-weight:700;color:var(--blue)}
    .hidden{display:none!important}#installPanel.unavailable ol{display:none}
    .notice{border-radius:14px;background:#fff7ef;border:1px solid rgba(36,24,33,.07);padding:12px 13px;margin-top:14px;color:var(--muted)}
    .notice b{color:var(--ink)}.success{background:#f0faf4;border-color:rgba(0,138,69,.16)}
    .input{width:100%;min-height:48px;border:1px solid var(--line);border-radius:14px;background:white;color:var(--ink);padding:12px 13px;font:inherit;font-size:16px;margin-top:10px}
    .handoff-qr{display:grid;place-items:center;background:#fff7ef;border:1px solid var(--line);border-radius:18px;padding:16px;margin:16px 0 4px}
    .handoff-qr svg{display:block;width:min(220px,58vw);height:auto}
    .handoff-url{color:var(--muted);font-size:14px;text-align:center;word-break:break-all;margin-top:10px}
    .toast{position:fixed;left:50%;bottom:calc(18px + env(safe-area-inset-bottom,0px));transform:translateX(-50%) translateY(8px);background:rgba(29,29,31,.92);backdrop-filter:blur(16px);color:white;padding:11px 15px;border-radius:999px;box-shadow:0 8px 28px rgba(0,0,0,.18);opacity:0;transition:opacity 160ms var(--ease-out),transform 160ms var(--ease-out);pointer-events:none;max-width:calc(100vw - 32px);z-index:5;font-size:14px}
    .toast.show{opacity:1;transform:translateX(-50%) translateY(0)}
    .footer{margin-top:22px;text-align:center}.footer button{width:auto;display:inline-flex;margin:0}.footer .text-button{color:var(--hero-muted)}
    @media(min-width:900px){
      main{width:min(100% - 64px,1120px);display:grid;grid-template-columns:minmax(0,1fr) 420px;column-gap:72px;align-items:start}
      .topbar,.progress{grid-column:1/-1}
      .hero{grid-column:1;padding-top:44px}
      .panel{grid-column:2;grid-row:3;margin-top:44px}
      .footer{grid-column:1/-1}
      h1{font-size:clamp(52px,5.7vw,68px)}
      .lede{font-size:21px}
      .story{margin-top:36px}
    }
    @media (hover:hover) and (pointer:fine){
      .service:hover{border-color:rgba(0,0,0,.18)}
      .service.active:hover{border-color:var(--blue)}
      button:not(:disabled):hover,.button:hover{filter:brightness(.96)}
      button.secondary:not(:disabled):hover{background:#dedee3}
      button.text-button:hover{color:var(--hero)}
    }
    @media(max-width:560px){main{width:min(100% - 28px,600px)}.topbar{margin-bottom:30px}h1{font-size:40px}.lede{font-size:19px}.panel{padding:20px;border-radius:22px}}
    .panel h2:focus{outline:none}
    @media(max-height:700px){main{padding-top:calc(12px + env(safe-area-inset-top,0px))}.topbar{margin-bottom:18px}.progress{margin-bottom:18px}h1{font-size:34px;margin-bottom:10px}.lede{font-size:17px}.story{display:none}.panel{padding:18px;border-radius:20px}.panel h2{font-size:24px}.service{min-height:64px;padding-top:10px;padding-bottom:10px}.handoff-qr svg{width:min(170px,44vw)}button,.button{margin-top:12px}}
    @media(max-height:600px){main{padding-top:calc(8px + env(safe-area-inset-top,0px))}.topbar{margin-bottom:10px}.progress{margin-bottom:10px}h1{font-size:29px;margin-bottom:6px}.lede{font-size:15.5px;line-height:1.32}.story{display:none}.panel{padding:14px;border-radius:18px}.kicker{margin-bottom:4px}.panel h2{font-size:21px;margin-bottom:6px}.service-grid{gap:8px;margin-top:10px}.service{min-height:56px;gap:10px;padding:8px 36px 8px 8px;border-radius:14px}.service-icon{flex-basis:34px;width:34px;height:34px;border-radius:10px;font-size:16px}.service-copy b{font-size:15px}.service-copy span{font-size:13px;line-height:1.25}}
    @media (prefers-reduced-motion:reduce){
      *,*:before,*:after{animation-duration:1ms!important;transition-duration:1ms!important;scroll-behavior:auto!important}
      .panel:not(.hidden){animation:none}
    }
  </style>
</head>
<body>
<main>
  <div class="topbar">
    <div class="brand"><span class="mark">♪</span><span>Banger</span></div>
    <div class="step-label" id="progressLabel">Step 1 of 4</div>
  </div>
  <div class="progress" aria-hidden="true"><span id="progressFill"></span></div>
  <div class="hero">
    <h1>Songs from <em>texts</em>, saved.</h1>
    <p class="lede">Banger finds music links in new messages and adds them to a playlist named <b>Banger</b>. Set it up once on your iPhone or iPad.</p>
    <div class="story" aria-hidden="true">
      <div class="story-card story-message"><span class="story-label">Text message</span><b>“Pink Pony Club”<span class="story-link">music.apple.com/…</span></b></div>
      <div class="story-arrow">→</div>
      <div class="story-card story-playlist"><span class="story-label">Banger playlist</span><b>Pink Pony Club</b><span class="story-status">Added</span></div>
    </div>
  </div>

  <section class="panel" id="choosePanel">
    <p class="kicker">Choose service</p>
    <h2>Where should songs go?</h2>
    <div class="service-grid">
      <button class="service" id="pickSpotify" type="button"><span class="service-icon spotify">≋</span><span class="service-copy"><b>Spotify</b><span>Connect once. Banger adds matches for you.</span></span></button>
      <button class="service" id="pickApple" type="button"><span class="service-icon apple">♪</span><span class="service-copy"><b>Apple Music</b><span>No sign-in. Your device adds songs in Music.</span></span></button>
    </div>
  </section>

  <section class="panel hidden" id="connectPanel">
    <p class="kicker">Connect</p>
    <div id="spotifyConnect">
      <h2>Connect Spotify</h2>
      <p class="muted">Sign in once; Spotify returns you here automatically. Banger creates or finds a playlist named <b>Banger</b>.</p>
      <button id="connectSpotifyBtn" type="button">Connect Spotify</button>
      <button class="text-button" id="backToServicesBtn" type="button">‹ Choose a different service</button>
      <div id="spotifyUnavailable" class="notice small hidden"><b>Spotify setup is not ready yet.</b> Check back soon; no account details are needed from you.</div>
      <div id="connectStatus" class="notice small hidden"></div>
      <div id="serverTools" class="hidden">
        <input class="input" id="clientId" placeholder="Spotify Client ID" autocomplete="off">
      </div>
    </div>
    <div id="appleConnect" class="hidden">
      <h2>Create the playlist</h2>
      <p class="muted">In Music, create a playlist named exactly <b>Banger</b>. Then come back here.</p>
      <a class="button" href="music://">Open Music</a>
      <button class="secondary" id="appleReadyBtn" type="button">I created the playlist</button>
    </div>
  </section>

  <section class="panel hidden" id="installPanel">
    <p class="kicker">Install</p>
    <h2>Add Banger to this device</h2>
    <div id="spotifyInstall">
      <ol class="steps">
        <li>Tap the button below. Your setup key copies itself and the installer downloads.</li>
        <li>Open the download. If Safari shows Files instead, tap <b>Banger</b> there.</li>
        <li>When the installer asks for the setup key, paste it, then tap <b>Add Shortcut</b>.</li>
      </ol>
    </div>
    <div id="appleInstall" class="hidden">
      <ol class="steps">
        <li>Tap the button below. The installer downloads.</li>
        <li>Open the download. If Safari shows Files instead, tap <b>Banger</b> there.</li>
        <li>Tap <b>Add Shortcut</b>.</li>
      </ol>
    </div>
    <button id="installBtn" type="button">Add Banger</button>
    <div id="installUnavailable" class="notice small hidden"><b>The iPhone installer is not ready yet.</b> Check back soon.</div>
    <div class="notice success small hidden" id="installHelp">After Banger appears in Shortcuts, continue here.</div>
    <button class="secondary hidden" id="installedBtn" type="button">Banger is in Shortcuts</button>
  </section>

  <section class="panel hidden" id="automationPanel">
    <p class="kicker">Automate</p>
    <h2>Auto-add new texts</h2>
    <ol class="steps">
      <li>In <b>Shortcuts</b>, open <b>Automation</b> and tap <b>+</b>.</li>
      <li>Choose <b>Message</b>. Tap the sender field, pick the sender, leave the message filter empty, and choose <b>Run Immediately</b>.</li>
      <li>Tap <b>New Blank Automation</b>. Add <b>Run Shortcut</b>, choose <b>Banger</b>, then set its input to the whole <b>Message</b> variable.</li>
      <li>Tap <b>Done</b>. Ordinary texts from that sender are ignored; music links are added.</li>
    </ol>
    <p class="muted small">Banger checks new messages on your iPhone first and ignores ones without a music link. When a link is present, the message text goes to Banger's server to identify the song. Screenshots or text you share on purpose are sent the same way.</p>
    <button id="doneBtn" type="button">Done</button>
  </section>

  <section class="panel hidden" id="donePanel">
    <h2>You’re set.</h2>
    <p class="muted" id="doneCopy">New matching texts will go into your <b>Banger</b> playlist.</p>
    <p class="muted small" id="doneKeyCopy">Keep the setup key private; it can add songs to that playlist.</p>
  </section>

  <section class="panel hidden" id="handoffPanel">
    <p class="kicker">Continue on iPhone</p>
    <h2>Scan this with your iPhone</h2>
    <p class="muted">Open Camera and point it at the code. Banger setup continues there.</p>
    <div class="handoff-qr" id="handoffQr" aria-label="QR code opening Banger on your iPhone"></div>
    <p class="handoff-url" id="handoffUrlText"></p>
    <button class="secondary" id="copyHandoffBtn" type="button">Copy setup link</button>
  </section>

  <div class="footer"><button class="text-button" id="startOverBtn" type="button">Start over</button></div>
</main>
<div id="toast" class="toast"></div>
<script>${QR_LIBRARY}</script>
<script>
const $=(id)=>document.getElementById(id);
const stateKey='banger:setup-state';
let state={service:null,connected:false,installStarted:false,installed:false,done:false};
try{state={...state,...JSON.parse(localStorage.getItem(stateKey)||'{}')}}catch{}
let installToken=localStorage.getItem('banger:spotify:installToken')||'';
let setupRevision=localStorage.getItem('banger:setup-revision')||'';
if(!setupRevision){
  setupRevision=crypto.randomUUID();
  localStorage.setItem('banger:setup-revision',setupRevision);
}
let serverConfig={signedShortcuts:{}};
function saveState(){localStorage.setItem(stateKey,JSON.stringify(state));}
function toast(message){const t=$('toast');t.textContent=message;t.classList.add('show');setTimeout(()=>t.classList.remove('show'),2800);}
function escapeHtml(value){return String(value).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));}
function showOnly(id){for(const panel of ['choosePanel','connectPanel','installPanel','automationPanel','donePanel','handoffPanel']) $(panel).classList.toggle('hidden',panel!==id);const heading=$(id)?.querySelector('h2');if(heading){heading.tabIndex=-1;setTimeout(()=>heading.focus({preventScroll:true}),0);}}
function currentStep(){if(state.done||state.installed)return 4;if(state.installStarted||state.connected)return 3;if(state.service)return 2;return 1;}
function currentView(){if(state.done)return 'done';if(state.installed)return 'automation';if(state.installStarted||state.connected)return 'install';if(state.service)return 'connect';return 'choose';}
function stateSnapshot(){return {...state};}
function historyEntry(depth){return {bangerView:currentView(),setupState:stateSnapshot(),bangerDepth:depth,setupRevision};}
function sameHistoryEntry(entry){return history.state?.bangerView===entry.bangerView&&JSON.stringify(history.state?.setupState)===JSON.stringify(entry.setupState);}
function pushCurrentView(){
  const entry=historyEntry((history.state?.bangerDepth||0)+1);
  if(sameHistoryEntry(entry))return;
  history.pushState(entry,'');
}
function replaceCurrentView(resetDepth=false){
  history.replaceState(historyEntry(resetDepth?0:(history.state?.bangerDepth||0)),'');
}
function applySnapshot(snapshot){
  state={service:null,connected:false,installStarted:false,installed:false,done:false,...snapshot};
  saveState();render();
}
window.addEventListener('popstate',(event)=>{
  if(!event.state?.setupState)return;
  if(event.state.setupRevision!==setupRevision){render();replaceCurrentView(true);return;}
  applySnapshot(event.state.setupState);
});
function isAppleMobile(){return /iPhone|iPad|iPod/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);}
function handoffUrl(){const base=window.location.origin+'/';return installToken?base+'#install='+encodeURIComponent(installToken)+'&handoff=1':base;}
function renderHandoff(){
  const url=handoffUrl();
  $('handoffUrlText').textContent=url.replace(/^https?:\\/\\//,'').split('#')[0];
  try{
    const qr=qrcode(0,'M');qr.addData(url);qr.make();
    $('handoffQr').innerHTML=qr.createSvgTag(5,2);
  }catch{$('handoffQr').textContent=url;}
}
function friendlyError(code){
  const messages={
    spotify_client_id_required:'Spotify setup is not ready yet.',
    token_secret_required:'Banger is still being deployed. Try again soon.',
    connect_spotify_first:'Connect Spotify first.',
    client_nonce_required:'This browser session changed. Try connecting again.',
    signed_shortcut_unavailable:'The iPhone installer is not ready yet.',
    invalid_install_token:'This setup key is no longer valid. Connect Spotify again.'
  };
  return messages[code]||'Something went wrong. Try again.';
}
function serviceName(){return state.service==='apple'?'Apple Music':'Spotify';}
function render(){
  const step=currentStep();
  $('progressLabel').textContent='Step '+step+' of 4';
  $('progressFill').style.transform='scaleX('+((state.done?4:step-1)/4)+')';
  if(!isAppleMobile()){
    renderHandoff();
    showOnly('handoffPanel');
    $('progressLabel').textContent='iPhone needed';
    $('progressFill').style.transform='scaleX(0)';
    $('startOverBtn').classList.add('hidden');
    return;
  }
  $('pickSpotify').classList.toggle('active',state.service==='spotify');
  $('pickApple').classList.toggle('active',state.service==='apple');
  $('spotifyConnect').classList.toggle('hidden',state.service!=='spotify');
  $('appleConnect').classList.toggle('hidden',state.service!=='apple');
  $('spotifyInstall').classList.toggle('hidden',state.service!=='spotify');
  $('appleInstall').classList.toggle('hidden',state.service!=='apple');
  if(state.done)showOnly('donePanel');
  else if(state.installed)showOnly('automationPanel');
  else if(state.installStarted||state.connected)showOnly('installPanel');
  else if(state.service)showOnly('connectPanel');
  else showOnly('choosePanel');
  const ready=state.service&&serverConfig.signedShortcuts&&serverConfig.signedShortcuts[state.service];
  $('installPanel').classList.toggle('unavailable',!ready);
  $('installUnavailable').classList.toggle('hidden',!!ready);
  $('installBtn').classList.toggle('hidden',!ready);
  $('installBtn').disabled=!ready;
  $('installBtn').textContent=state.service==='spotify'?'Copy key & add Banger':'Add Banger';
  $('startOverBtn').classList.toggle('hidden',!state.service);
  $('installedBtn').classList.toggle('hidden',!state.installStarted);
  $('installHelp').classList.toggle('hidden',!state.installStarted);
  $('doneKeyCopy').classList.toggle('hidden',state.service!=='spotify');
}
function choose(service){
  state.service=service;
  state.connected=service==='spotify'?!!installToken:false;
  state.installStarted=false;
  state.installed=false;
  state.done=false;
  saveState();
  render();
  pushCurrentView();
}
$('pickSpotify').onclick=()=>choose('spotify');
$('pickApple').onclick=()=>choose('apple');
$('backToServicesBtn').onclick=()=>{if((history.state?.bangerDepth||0)>0){history.back();return;}applySnapshot({});};
$('startOverBtn').onclick=()=>{localStorage.removeItem(stateKey);localStorage.removeItem('banger:spotify:installToken');localStorage.removeItem('banger:spotify:pendingNonce');installToken='';setupRevision=crypto.randomUUID();localStorage.setItem('banger:setup-revision',setupRevision);state={service:null,connected:false,installStarted:false,installed:false,done:false};saveState();render();replaceCurrentView(true);};
$('copyHandoffBtn').onclick=async()=>{const url=handoffUrl();try{await navigator.clipboard.writeText(url);toast('Setup link copied.');}catch{toast('Copy did not work. Scan the code instead.');}};
async function api(path,body){const response=await fetch(path,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body||{})});const data=await response.json().catch(()=>({}));if(!response.ok)throw new Error(data.error||'request_failed');return data;}
$('connectSpotifyBtn').onclick=async()=>{
  try{
    $('connectSpotifyBtn').disabled=true;
    const clientNonce=crypto.randomUUID()+crypto.randomUUID();
    localStorage.setItem('banger:spotify:pendingNonce',clientNonce);
    const data=await api('/api/setup/start',{service:'spotify',playlistName:'Banger',clientId:$('clientId').value.trim(),clientNonce});
    window.location.href=data.authUrl;
  }catch(error){
    localStorage.removeItem('banger:spotify:pendingNonce');
    $('connectStatus').classList.remove('hidden');
    $('connectStatus').innerHTML='<span class="warn">'+escapeHtml(friendlyError(error.message))+'</span>';
    $('connectSpotifyBtn').disabled=false;
  }
};
$('appleReadyBtn').onclick=()=>{state.connected=true;saveState();render();pushCurrentView();};
async function copySetupKey(){
  if(!installToken)return false;
  try{await navigator.clipboard.writeText(installToken);return true;}catch{
    const input=document.createElement('textarea');input.value=installToken;input.style.position='fixed';input.style.opacity='0';document.body.appendChild(input);input.focus();input.select();let copied=false;try{copied=document.execCommand('copy');}catch{}input.remove();return copied;
  }
}
$('installBtn').onclick=async()=>{
  if(state.service==='spotify'&&!installToken){
    state.connected=false;state.installStarted=false;saveState();render();replaceCurrentView();
    toast('Connect Spotify again before adding Banger.');
    return;
  }
  if(state.service==='spotify'){
    const copied=await copySetupKey();
    toast(copied?'Setup key copied. Paste it when the installer asks.':'Copy did not work. Try again, then paste when asked.');
  }
  state.installStarted=true;
  saveState();
  replaceCurrentView();
  $('installedBtn').classList.remove('hidden');
  $('installHelp').classList.remove('hidden');
  window.location.href=state.service==='spotify'?'/shortcut/spotify':'/shortcut/apple';
};
$('installedBtn').onclick=()=>{state.installed=true;saveState();render();pushCurrentView();};
$('doneBtn').onclick=()=>{state.done=true;saveState();render();pushCurrentView();};
const fragment=new URLSearchParams(window.location.hash.slice(1));
const callbackInstallToken=fragment.get('install');
const callbackNonce=fragment.get('nonce');
const pendingNonce=localStorage.getItem('banger:spotify:pendingNonce');
if(callbackInstallToken&&(fragment.get('handoff')==='1'||(callbackNonce&&callbackNonce===pendingNonce))){
  const replacingSavedKey=installToken&&installToken!==callbackInstallToken;
  const accepted=!replacingSavedKey||window.confirm('This Banger link is connected to someone else\\'s Spotify playlist. Replace your saved setup key with it?');
  if(accepted){
    installToken=callbackInstallToken;
    localStorage.setItem('banger:spotify:installToken',installToken);
    localStorage.removeItem('banger:spotify:pendingNonce');
    state.service='spotify';state.connected=true;state.installStarted=false;state.installed=false;state.done=false;saveState();
    toast('Spotify connected.');
  }
}
if(callbackInstallToken)history.replaceState(null,'',window.location.pathname+window.location.search);
if(callbackInstallToken&&!installToken){
  $('connectStatus').classList.remove('hidden');
  $('connectStatus').innerHTML='<span class="warn">Spotify connected in another browser. Connect again from this iPhone.</span>';
}
async function refreshConfig(){
  serverConfig=await fetch('/api/config').then(r=>r.json()).catch(()=>({signedShortcuts:{}}));
  $('spotifyUnavailable').classList.toggle('hidden',!!serverConfig.spotifyClientIdConfigured);
  $('connectSpotifyBtn').disabled=!serverConfig.spotifyClientIdConfigured&&!new URLSearchParams(window.location.search).has('dev');
  $('serverTools').classList.toggle('hidden',!new URLSearchParams(window.location.search).has('dev'));
  render();
}
history.replaceState(historyEntry(0),'',window.location.pathname+window.location.search+window.location.hash);
refreshConfig();
render();
</script>
</body>
</html>`;
}
