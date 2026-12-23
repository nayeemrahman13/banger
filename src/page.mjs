export function renderSetupPage(origin) {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="theme-color" content="#fff7ef">
  <title>Banger — texts to playlists</title>
  <style>
    :root{color-scheme:light;--bg:#fff7ef;--ink:#17141f;--muted:#686073;--card:#fffdfa;--line:#eadfd8;--hot:#ef445d;--hot2:#ff8a4d;--gold:#9a5b00;--good:#087f46;--soft:#fff0ea;--blue:#4f46e5}
    *{box-sizing:border-box}body{margin:0;background:linear-gradient(180deg,#fff7ef 0%,#fff 42%,#fff7ef 100%);color:var(--ink);font:16px/1.5 -apple-system,BlinkMacSystemFont,"SF Pro Text",Inter,Segoe UI,sans-serif}
    main{max-width:720px;margin:0 auto;padding:30px 18px 72px}.eyebrow{display:inline-flex;align-items:center;gap:8px;color:var(--hot);font-weight:800;letter-spacing:.08em;text-transform:uppercase;font-size:13px}.eyebrow:before{content:"";width:10px;height:10px;border-radius:50%;background:linear-gradient(135deg,var(--hot),var(--hot2))}h1{font-size:clamp(42px,10vw,72px);line-height:.94;margin:14px 0 12px;letter-spacing:-.055em}.lede{font-size:20px;line-height:1.4;color:var(--muted);margin:0 0 24px;max-width:620px}.lede b{color:var(--ink)}
    .step{background:var(--card);border:1px solid var(--line);border-radius:26px;padding:22px;margin:16px 0;box-shadow:0 16px 44px #9c6a4b14}.step-head{display:flex;align-items:center;gap:12px;margin-bottom:8px}.num{display:grid;place-items:center;flex:0 0 34px;width:34px;height:34px;border-radius:12px;background:var(--soft);color:var(--hot);font-weight:900}.step h2{font-size:23px;line-height:1.15;margin:0;letter-spacing:-.025em}.step p{margin:8px 0}.muted{color:var(--muted)}.small{font-size:13px}.ok{color:var(--good)}.warn{color:var(--gold)}
    .segmented{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:14px}.choice{border:2px solid var(--line);border-radius:18px;padding:15px;background:white;cursor:pointer;min-height:94px}.choice.active{border-color:var(--hot);background:var(--soft);box-shadow:0 8px 24px #ef445d16}.choice b{display:block;font-size:17px}.choice span{color:var(--muted);font-size:13px;line-height:1.35;display:block;margin-top:4px}
    label{display:block;font-weight:750;margin:16px 0 6px}input,textarea{width:100%;border:1px solid var(--line);border-radius:15px;background:white;color:var(--ink);padding:13px 14px;font:inherit;outline-color:#ef445d66}textarea{min-height:120px;resize:vertical}
    button,.button{width:100%;border:0;border-radius:16px;background:linear-gradient(135deg,var(--hot),var(--hot2));color:white;font-weight:850;padding:15px 18px;font:inherit;cursor:pointer;text-decoration:none;display:flex;align-items:center;justify-content:center;gap:8px;margin:10px 0 0;box-shadow:0 10px 24px #ef445d26}button.secondary,.button.secondary{background:white;color:var(--ink);border:1px solid var(--line);box-shadow:none}button:disabled{opacity:.42;cursor:not-allowed;box-shadow:none}.inline-actions{display:grid;grid-template-columns:1fr 1fr;gap:10px}.result{margin-top:14px;border-top:1px solid var(--line);padding-top:12px}.song{display:flex;justify-content:space-between;gap:12px;border-bottom:1px solid #17141f10;padding:8px 0}.song small{color:var(--muted)}
    ol{padding-left:22px;margin:10px 0}.steps li{margin:10px 0;padding-left:2px}details{border:1px solid var(--line);border-radius:16px;padding:13px 14px;margin-top:14px;background:#fff}summary{font-weight:800;cursor:pointer}code{background:#17141f0d;border-radius:6px;padding:2px 5px}.hidden{display:none!important}.note{border-left:4px solid var(--hot2);background:#fff7ed;border-radius:12px;padding:11px 12px;margin-top:12px}.toast{position:fixed;left:50%;bottom:18px;transform:translateX(-50%);background:#17141f;color:white;padding:12px 16px;border-radius:14px;box-shadow:0 10px 40px #0003;opacity:0;transition:.2s;pointer-events:none;max-width:calc(100vw - 32px)}.toast.show{opacity:1}
    @media(max-width:560px){main{padding-top:22px}.step{padding:18px;border-radius:22px}.segmented,.inline-actions{grid-template-columns:1fr}h1{font-size:46px}.lede{font-size:18px}}
  </style>
</head>
<body>
<main>
  <div class="eyebrow">Banger</div>
  <h1>Texts in.<br>Playlist out.</h1>
  <p class="lede">When a friend texts you songs, Banger can add them to your playlist. Set it up once below — <b>four steps, about three minutes.</b></p>

  <section class="step">
    <div class="step-head"><div class="num">1</div><h2>Pick your music app</h2></div>
    <p class="muted">Choose where the songs should go.</p>
    <div class="segmented">
      <div class="choice active" id="pickSpotify"><b>Spotify</b><span>Connect once. Banger adds songs for you.</span></div>
      <div class="choice" id="pickApple"><b>Apple Music</b><span>No sign-in. Your iPhone adds songs inside the shortcut.</span></div>
    </div>
  </section>

  <section class="step">
    <div class="step-head"><div class="num">2</div><h2>Create the destination</h2></div>
    <label for="playlistName">Playlist name</label>
    <input id="playlistName" value="Banger" autocomplete="off">
    <div id="spotifyConfig">
      <p class="muted small">Banger will find or create this playlist in your Spotify account.</p>
      <div id="clientReady" class="small muted hidden">Spotify sign-in is ready on this server.</div>
      <div id="clientMissing" class="small warn hidden">This server is missing its Spotify app setup. Open “Advanced Spotify setup” below before connecting.</div>
      <div id="storageWarning" class="small warn hidden">Demo mode: this local server forgets Spotify sign-in when restarted.</div>
    </div>
    <div id="appleConfig" class="hidden">
      <p class="muted small">Before continuing, create a playlist named <b>Banger</b> in the Music app, or use the name you typed above.</p>
    </div>
    <button id="setupBtn">Connect Spotify</button>
    <div id="setupStatus" class="result hidden"></div>
    <details id="advancedSpotify">
      <summary>Advanced Spotify setup</summary>
      <p class="small muted">Only needed when this deployment does not already have a Spotify app configured.</p>
      <label for="clientId">Spotify Client ID</label>
      <input id="clientId" placeholder="Paste a client ID from your Spotify app" autocomplete="off">
      <p class="small muted">Register this redirect URI in the Spotify app: <code id="redirectUri"></code></p>
      <div id="clientMissingDetail" class="small muted">After saving the client ID in Spotify, paste it above and continue.</div>
    </details>
  </section>

  <section class="step">
    <div class="step-head"><div class="num">3</div><h2>Add Banger to your iPhone</h2></div>
    <p class="muted">Open this page on your iPhone, finish step 2, then download the shortcut.</p>
    <button id="downloadBtn" disabled>Download the Banger shortcut</button>
    <div class="note small"><b>If your iPhone refuses the file:</b> Apple may require a signed shortcut. Use the guided manual setup below, or sign the file on a Mac with <code>shortcuts sign --mode anyone</code>.</div>
    <div class="inline-actions">
      <button class="secondary" id="copyRecipeBtn">Copy guided manual setup</button>
      <a class="button secondary" href="shortcuts://create-shortcut">Open Shortcuts</a>
    </div>
    <details>
      <summary>What the manual setup does</summary>
      <ol class="steps">
        <li>Creates a shortcut named <b>Banger</b> that accepts text, links, screenshots, or clipboard contents.</li>
        <li>Reads links and screenshot text, then sends only that text to Banger for song matching.</li>
        <li>Adds matches to the playlist you chose. Keep the generated shortcut private because it can write to that playlist.</li>
      </ol>
    </details>
  </section>

  <section class="step">
    <div class="step-head"><div class="num">4</div><h2>Turn on automatic capture</h2></div>
    <p class="muted">Do this once in the Shortcuts app. It works for new incoming texts; iOS cannot read old conversations retroactively.</p>
    <ol class="steps">
      <li>Open <b>Shortcuts → Automation → +</b> and choose <b>Message</b>.</li>
      <li>Choose your friend in <b>Sender</b>, or filter <b>Message Contains</b> to <code>spotify.com</code> or <code>music.apple.com</code>.</li>
      <li>Select <b>Run Immediately</b>.</li>
      <li>Add <b>Run Shortcut → Banger</b>. If asked for input, choose <b>Shortcut Input → Content</b>.</li>
    </ol>
    <button class="secondary" id="copyAutomationBtn">Copy these automation steps</button>
    <p class="small muted">For an existing thread or screenshot: share the screenshot to Banger, or copy the messages and run Banger manually.</p>
  </section>

  <section class="step">
    <details>
      <summary>Try song detection first</summary>
      <p class="muted small">Optional preview. Paste a text, link, or OCR text; nothing is stored.</p>
      <textarea id="demoText">cut to the feeling - carly rae jepsen
https://open.spotify.com/track/11dFghVXANMlKmJXsNCbNl</textarea>
      <button class="secondary" id="tryBtn">Preview detected songs</button>
      <div id="demoResult" class="result hidden"></div>
    </details>
  </section>
</main>
<div id="toast" class="toast"></div>
<script>
const origin = window.location.origin;
let service = 'spotify';
let installToken = localStorage.getItem('banger:spotify:installToken') || null;
const fragment = new URLSearchParams(window.location.hash.slice(1));
const callbackInstallToken = fragment.get('install');
const callbackNonce = fragment.get('nonce');
const pendingNonce = localStorage.getItem('banger:spotify:pendingNonce');
if (callbackInstallToken && callbackNonce && callbackNonce === pendingNonce) {
  installToken = callbackInstallToken;
  localStorage.setItem('banger:spotify:installToken', installToken);
  localStorage.removeItem('banger:spotify:pendingNonce');
}
if (callbackInstallToken) history.replaceState(null, '', window.location.pathname + window.location.search);
const $ = (id) => document.getElementById(id);
$('redirectUri').textContent = origin + '/auth/spotify/callback';
function toast(message) { const t=$('toast'); t.textContent=message; t.classList.add('show'); setTimeout(()=>t.classList.remove('show'),2800); }
function escapeHtml(value){return String(value).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));}
function setService(next) {
  service = next;
  installToken = service === 'spotify' ? (localStorage.getItem('banger:spotify:installToken') || installToken) : '';
  $('downloadBtn').disabled = service === 'spotify' ? !installToken : true;
  $('pickSpotify').classList.toggle('active', service==='spotify');
  $('pickApple').classList.toggle('active', service==='apple');
  $('spotifyConfig').classList.toggle('hidden', service!=='spotify');
  $('appleConfig').classList.toggle('hidden', service!=='apple');
  $('advancedSpotify').classList.toggle('hidden', service!=='spotify');
  $('setupBtn').textContent = service==='spotify' ? 'Connect Spotify' : 'Set up Apple Music';
}
$('pickSpotify').onclick=()=>setService('spotify');
$('pickApple').onclick=()=>setService('apple');

async function api(path, body) {
  const response = await fetch(path, {method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body||{})});
  const data = await response.json().catch(()=>({}));
  if (!response.ok) throw new Error(data.error || ('HTTP '+response.status));
  return data;
}

$('tryBtn').onclick = async () => {
  $('demoResult').classList.remove('hidden');
  $('demoResult').innerHTML = '<span class="muted">Checking…</span>';
  try {
    const data = await api('/api/extract',{text:$('demoText').value,source:'web'});
    if (!data.songs.length) $('demoResult').innerHTML='<span class="warn">No song candidates found.</span>';
    else $('demoResult').innerHTML=data.songs.map(s=>'<div class="song"><div><b>'+escapeHtml(s.title||'Unknown title')+'</b><br><small>'+escapeHtml(s.artist||'Unknown artist')+'</small></div><small>'+escapeHtml(s.service||s.source||'text')+'</small></div>').join('');
  } catch (error) { $('demoResult').innerHTML='<span class="warn">'+escapeHtml(error.message)+'</span>'; }
};

async function refreshConfig() {
  const config = await fetch('/api/config').then(r=>r.json()).catch(()=>({}));
  $('clientReady').classList.toggle('hidden',!config.spotifyClientIdConfigured);
  $('clientMissing').classList.toggle('hidden',!!config.spotifyClientIdConfigured);
  $('storageWarning').classList.toggle('hidden',config.storage !== 'memory');
  if (!config.spotifyClientIdConfigured) $('advancedSpotify').open = true;
}
refreshConfig();
setService('spotify');
if (installToken) {
  $('downloadBtn').disabled = false;
  $('setupStatus').classList.remove('hidden');
  $('setupStatus').innerHTML = '<span class="ok">Spotify is connected.</span> Download the shortcut below, or reconnect to use a different account.';
}

$('setupBtn').onclick = async () => {
  const playlistName = $('playlistName').value.trim() || 'Banger';
  if (service === 'apple') {
    installToken = '';
    $('downloadBtn').disabled = false;
    $('setupStatus').classList.remove('hidden');
    $('setupStatus').innerHTML = '<span class="ok">Apple Music is ready.</span> Now download the shortcut in step 3.';
    document.getElementById('downloadBtn').scrollIntoView({behavior:'smooth',block:'center'});
    return;
  }
  try {
    $('setupBtn').disabled = true;
    const clientNonce = crypto.randomUUID() + crypto.randomUUID();
    localStorage.setItem('banger:spotify:pendingNonce', clientNonce);
    const data = await api('/api/setup/start',{service:'spotify',playlistName,clientId:$('clientId').value.trim(),clientNonce});
    window.location.href = data.authUrl;
  } catch (error) {
    localStorage.removeItem('banger:spotify:pendingNonce');
    $('setupStatus').classList.remove('hidden');
    $('setupStatus').innerHTML='<span class="warn">'+escapeHtml(error.message)+'</span>';
  } finally { $('setupBtn').disabled=false; }
};

async function pollSetup(id) {
  for (let i=0;i<30;i++) {
    const data = await fetch('/api/setup/status?id='+encodeURIComponent(id)).then(r=>r.json()).catch(()=>null);
    if (data && data.status === 'connected') {
      $('downloadBtn').disabled = !installToken;
      $('setupStatus').classList.remove('hidden');
      if (installToken) {
        $('setupStatus').innerHTML='<span class="ok">Spotify connected.</span> Playlist: <b>'+escapeHtml(data.playlistName||'Banger')+'</b>. Now download the shortcut in step 3.';
        document.getElementById('downloadBtn').scrollIntoView({behavior:'smooth',block:'center'});
      } else {
        $('setupStatus').innerHTML='<span class="warn">Spotify connected, but this browser did not start this setup.</span> Reconnect here to download the shortcut.';
      }
      return;
    }
    await new Promise(resolve=>setTimeout(resolve,1000));
  }
}
const setupId = new URLSearchParams(window.location.search).get('setup');
if (setupId) { service='spotify'; pollSetup(setupId); }

$('downloadBtn').onclick = async () => {
  try {
    const response = await fetch('/api/shortcut',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({service,installToken,playlistName:$('playlistName').value.trim()||'Banger'})});
    if (!response.ok) throw new Error((await response.json().catch(()=>({}))).error || 'Could not build shortcut');
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href=url; a.download=(service==='spotify'?'Banger for Spotify.shortcut':'Banger for Apple Music.shortcut');
    document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
    toast('Shortcut downloaded. Open it on your iPhone to add it.');
  } catch(error) { toast(error.message); }
};

$('copyRecipeBtn').onclick = async () => {
  const playlistName = $('playlistName').value.trim() || 'Banger';
  const recipe = 'Banger manual shortcut setup\\n\\nBackend: '+origin+'\\nPlaylist: '+playlistName+'\\n\\n1. In Shortcuts, create a shortcut named Banger. In its details, accept text, images, and URLs; set “If there is no input” to Get Clipboard.\\n2. Add Get Images from Shortcut Input, then Extract Text from Image.\\n3. Add Get Text from Shortcut Input, then Combine Text with the shared text and OCR text separated by new lines.\\n4. Add Get Contents of URL: POST '+origin+(service==='spotify'?'/api/add':'/api/extract')+' as JSON with text set to Combined Text and source set to shortcut.\\n'+(service==='spotify'?'5. Add an Authorization header: Bearer '+ (installToken || '<install token>') +'. Read summary from the response and show it as a notification.\\n':'5. Read appleQueriesText, split it by new lines, repeat each line, Find iTunes Store Items (Music → Songs, limit 1), take the first item, and add it to playlist '+playlistName+'.\\n')+'\\nThen create the Message automation from step 4 on the Banger setup page.';
  await navigator.clipboard.writeText(recipe);
  toast('Manual setup copied');
};

$('copyAutomationBtn').onclick = async () => {
  await navigator.clipboard.writeText('Banger message automation\\n\\n1. Shortcuts → Automation → + → Message.\\n2. Sender: choose the friend, or Message Contains: spotify.com / music.apple.com.\\n3. Choose Run Immediately.\\n4. Add Run Shortcut → Banger. If asked for input, choose Shortcut Input → Content.');
  toast('Automation steps copied');
};
</script>
</body>
</html>`;
}
