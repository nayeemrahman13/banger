export function renderSetupPage(origin) {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="theme-color" content="#fff7ef">
  <title>Banger — texts to playlists</title>
  <link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E%3Ccircle cx='32' cy='32' r='30' fill='%23ef445d'/%3E%3Ccircle cx='25' cy='32' r='7' fill='white'/%3E%3Ccircle cx='39' cy='32' r='7' fill='%23ff8a4d'/%3E%3C/svg%3E">
  <meta name="mobile-web-app-capable" content="yes">
  <meta name="apple-mobile-web-app-capable" content="yes">
  <style>
    :root{color-scheme:light;--bg:#fff7ef;--ink:#17141f;--muted:#686073;--card:#fffdfa;--line:#eadfd8;--hot:#ef445d;--hot2:#ff8a4d;--good:#087f46;--warn:#9a5b00;--soft:#fff0ea}
    *{box-sizing:border-box}body{margin:0;background:linear-gradient(180deg,#fff7ef 0%,#fff 48%,#fff7ef 100%);color:var(--ink);font:16px/1.5 -apple-system,BlinkMacSystemFont,"SF Pro Text",Inter,Segoe UI,sans-serif}main{max-width:680px;margin:0 auto;padding:34px 18px 76px}
    .eyebrow{display:inline-flex;align-items:center;gap:8px;color:var(--hot);font-weight:850;letter-spacing:.08em;text-transform:uppercase;font-size:13px}.eyebrow:before{content:"";width:10px;height:10px;border-radius:50%;background:linear-gradient(135deg,var(--hot),var(--hot2))}h1{font-size:clamp(44px,10vw,72px);line-height:.94;margin:14px 0 12px;letter-spacing:-.055em}.lede{font-size:20px;line-height:1.4;color:var(--muted);margin:0 0 26px;max-width:590px}.lede b{color:var(--ink)}
    .panel{background:var(--card);border:1px solid var(--line);border-radius:28px;padding:24px;margin:16px 0;box-shadow:0 16px 44px #9c6a4b14}.kicker{color:var(--hot);font-size:12px;font-weight:850;letter-spacing:.09em;text-transform:uppercase;margin:0 0 8px}.panel h2{font-size:28px;line-height:1.08;margin:0 0 10px;letter-spacing:-.03em}.panel p{margin:8px 0}.muted{color:var(--muted)}.small{font-size:13px}.ok{color:var(--good)}.warn{color:var(--warn)}
    .service-grid{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:16px}.service{border:2px solid var(--line);border-radius:20px;padding:17px;background:white;color:var(--ink);cursor:pointer;text-align:left;min-height:108px;box-shadow:none;font-weight:400}.service b{display:block;font-size:19px;margin-bottom:4px}.service span{display:block;color:var(--muted);font-size:14px;line-height:1.35}.service.active{border-color:var(--hot);background:var(--soft);box-shadow:0 8px 24px #ef445d16}
    button,.button{width:100%;border:0;border-radius:17px;background:linear-gradient(135deg,var(--hot),var(--hot2));color:white;font-weight:850;padding:16px 18px;font:inherit;cursor:pointer;text-decoration:none;display:flex;align-items:center;justify-content:center;gap:8px;margin:14px 0 0;box-shadow:0 10px 24px #ef445d26}button.secondary,.button.secondary{background:white;color:var(--ink);border:1px solid var(--line);box-shadow:none}button.text-button{width:auto;background:none;border:0;color:var(--hot);box-shadow:none;padding:8px 0 0;margin:8px 0 0;font-weight:750}button:disabled{opacity:.42;cursor:not-allowed;box-shadow:none}
    ol{padding-left:23px;margin:12px 0}.steps li{margin:11px 0;padding-left:2px}.steps li::marker{font-weight:850;color:var(--hot)}.hidden{display:none!important}#installPanel.unavailable ol{display:none}.notice{border-left:4px solid var(--hot2);background:#fff7ed;border-radius:13px;padding:12px 13px;margin-top:14px}.success{border-left-color:var(--good);background:#eefbf4}.input{width:100%;border:1px solid var(--line);border-radius:14px;background:white;color:var(--ink);padding:12px 13px;font:inherit;margin-top:10px}.toast{position:fixed;left:50%;bottom:18px;transform:translateX(-50%);background:#17141f;color:white;padding:12px 16px;border-radius:14px;box-shadow:0 10px 40px #0003;opacity:0;transition:.2s;pointer-events:none;max-width:calc(100vw - 32px);z-index:5}.toast.show{opacity:1}.footer{margin-top:24px;text-align:center}.footer button{width:auto;display:inline-flex;margin:0;padding:8px 12px}
    @media(max-width:560px){main{padding-top:24px}.panel{padding:19px;border-radius:23px}.service-grid{grid-template-columns:1fr}h1{font-size:48px}.lede{font-size:18px}}
  </style>
</head>
<body>
<main>
  <div class="eyebrow">Banger</div>
  <h1>Texts in.<br>Playlist out.</h1>
  <p class="lede">When a friend texts you songs, Banger adds them to a playlist named <b>Banger</b>. Set it up once on this iPhone.</p>

  <section class="panel" id="choosePanel">
    <p class="kicker">Step 1 of 4</p>
    <h2>Where should songs go?</h2>
    <div class="service-grid">
      <button class="service" id="pickSpotify" type="button"><b>Spotify</b><span>Connect once. Banger adds matches to your Spotify playlist.</span></button>
      <button class="service" id="pickApple" type="button"><b>Apple Music</b><span>No account sign-in. Your iPhone adds matches in Music.</span></button>
    </div>
  </section>

  <section class="panel hidden" id="connectPanel">
    <p class="kicker">Step 2 of 4</p>
    <div id="spotifyConnect">
      <h2>Connect Spotify</h2>
      <p class="muted">Spotify sign-in opens from the button below, then brings you straight back here. Banger creates or finds a playlist named <b>Banger</b>.</p>
      <button id="connectSpotifyBtn" type="button">Connect Spotify</button>
      <div id="spotifyUnavailable" class="notice small hidden"><b>Spotify setup is not ready yet.</b> Check back soon; no account details are needed from you.</div>
      <div id="connectStatus" class="notice small hidden"></div>
      <div id="serverTools" class="hidden">
        <input class="input" id="clientId" placeholder="Spotify Client ID" autocomplete="off">
      </div>
    </div>
    <div id="appleConnect" class="hidden">
      <h2>Create the playlist</h2>
      <p class="muted">In the Music app, create a playlist named exactly <b>Banger</b>. Then come back here.</p>
      <a class="button" href="music://">Open Music</a>
      <button class="secondary" id="appleReadyBtn" type="button">I created the playlist</button>
    </div>
  </section>

  <section class="panel hidden" id="installPanel">
    <p class="kicker">Step 3 of 4</p>
    <h2>Add Banger to this iPhone</h2>
    <div id="spotifyInstall">
      <ol class="steps">
        <li>Tap the button below. Your setup key copies itself.</li>
        <li>If the file opens in Files, tap <b>Banger for Spotify</b>.</li>
        <li>When the installer asks for the setup key, paste it.</li>
      </ol>
    </div>
    <div id="appleInstall" class="hidden">
      <ol class="steps">
        <li>Tap the button below.</li>
        <li>If the file opens in Files, tap <b>Banger for Apple Music</b>.</li>
        <li>Tap <b>Add Shortcut</b>.</li>
      </ol>
    </div>
    <button id="installBtn" type="button">Add Banger to iPhone</button>
    <div id="installUnavailable" class="notice small hidden"><b>The iPhone installer is not ready yet.</b> Check back soon.</div>
    <div class="notice success small hidden" id="installHelp">After Banger appears in Shortcuts, continue here.</div>
    <button class="secondary hidden" id="installedBtn" type="button">Banger is in Shortcuts</button>
  </section>

  <section class="panel hidden" id="automationPanel">
    <p class="kicker">Step 4 of 4</p>
    <h2>Auto-add new texts</h2>
    <ol class="steps">
      <li>In <b>Shortcuts</b>, open <b>Automation</b> and tap <b>+</b>.</li>
      <li>Choose <b>Message</b>, pick the sender, and choose <b>Run Immediately</b>.</li>
      <li>Add <b>Run Shortcut → Banger</b>. If asked for input, choose <b>Shortcut Input</b>, then <b>Content</b>.</li>
    </ol>
    <p class="muted small">This only sees new texts. For an existing conversation, copy the messages or share a screenshot to Banger once.</p>
    <button id="doneBtn" type="button">Done</button>
  </section>

  <section class="panel hidden" id="donePanel">
    <h2>You’re set.</h2>
    <p class="muted">New matching texts will go into your <b>Banger</b> playlist. Keep the setup key private; it can add songs to that playlist.</p>
  </section>

  <div class="footer"><button class="text-button" id="startOverBtn" type="button">Start over</button></div>
</main>
<div id="toast" class="toast"></div>
<script>
const $=(id)=>document.getElementById(id);
const stateKey='banger:setup-state';
let state={service:null,connected:false,installStarted:false,installed:false,done:false};
try{state={...state,...JSON.parse(localStorage.getItem(stateKey)||'{}')}}catch{}
let installToken=localStorage.getItem('banger:spotify:installToken')||'';
let serverConfig={signedShortcuts:{}};
function saveState(){localStorage.setItem(stateKey,JSON.stringify(state));}
function toast(message){const t=$('toast');t.textContent=message;t.classList.add('show');setTimeout(()=>t.classList.remove('show'),2800);}
function escapeHtml(value){return String(value).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));}
function showOnly(id){for(const panel of ['choosePanel','connectPanel','installPanel','automationPanel','donePanel']) $(panel).classList.toggle('hidden',panel!==id);const element=$(id);if(element)element.scrollIntoView({behavior:'smooth',block:'start'});}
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
  $('installBtn').textContent=state.service==='spotify'?'Copy key & add Banger':'Add Banger to iPhone';
  $('startOverBtn').classList.toggle('hidden',!state.service);
  $('installedBtn').classList.toggle('hidden',!state.installStarted);
}
function choose(service){
  state.service=service;
  state.connected=service==='spotify'?!!installToken:false;
  state.installStarted=false;
  state.installed=false;
  state.done=false;
  saveState();
  render();
}
$('pickSpotify').onclick=()=>choose('spotify');
$('pickApple').onclick=()=>choose('apple');
$('startOverBtn').onclick=()=>{localStorage.removeItem(stateKey);localStorage.removeItem('banger:spotify:installToken');localStorage.removeItem('banger:spotify:pendingNonce');installToken='';state={service:null,connected:false,installStarted:false,installed:false,done:false};saveState();render();};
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
$('appleReadyBtn').onclick=()=>{state.connected=true;saveState();render();};
async function copySetupKey(){
  if(!installToken)return true;
  try{await navigator.clipboard.writeText(installToken);return true;}catch{
    const input=document.createElement('textarea');input.value=installToken;input.style.position='fixed';input.style.opacity='0';document.body.appendChild(input);input.focus();input.select();let copied=false;try{copied=document.execCommand('copy');}catch{}input.remove();return copied;
  }
}
$('installBtn').onclick=async()=>{
  if(state.service==='spotify'){
    const copied=await copySetupKey();
    toast(copied?'Setup key copied. Paste it when the installer asks.':'Copy did not work. Try again, then paste when asked.');
  }
  state.installStarted=true;
  saveState();
  $('installedBtn').classList.remove('hidden');
  $('installHelp').classList.remove('hidden');
  window.location.href=state.service==='spotify'?'/shortcut/spotify':'/shortcut/apple';
};
$('installedBtn').onclick=()=>{state.installed=true;saveState();render();};
$('doneBtn').onclick=()=>{state.done=true;saveState();render();};
const fragment=new URLSearchParams(window.location.hash.slice(1));
const callbackInstallToken=fragment.get('install');
const callbackNonce=fragment.get('nonce');
const pendingNonce=localStorage.getItem('banger:spotify:pendingNonce');
if(callbackInstallToken&&callbackNonce&&callbackNonce===pendingNonce){
  installToken=callbackInstallToken;
  localStorage.setItem('banger:spotify:installToken',installToken);
  localStorage.removeItem('banger:spotify:pendingNonce');
  state.service='spotify';state.connected=true;state.installStarted=false;state.installed=false;state.done=false;saveState();
  toast('Spotify connected.');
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
refreshConfig();
render();
</script>
</body>
</html>`;
}
