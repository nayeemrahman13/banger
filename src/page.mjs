export function renderSetupPage(origin) {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="theme-color" content="#111318">
  <title>Banger — texts to playlists</title>
  <style>
    :root{color-scheme:dark;--bg:#0c0e12;--card:#151922;--card2:#1c2230;--text:#f7f2ea;--muted:#a7adbb;--hot:#ff4d5e;--gold:#ffc65c;--line:#2c3445;--good:#4ade80}
    *{box-sizing:border-box}body{margin:0;background:radial-gradient(circle at 20% 0%,#331722 0,#0c0e12 34rem),var(--bg);color:var(--text);font:16px/1.5 -apple-system,BlinkMacSystemFont,"SF Pro Text",Inter,Segoe UI,sans-serif}
    main{max-width:980px;margin:0 auto;padding:32px 18px 80px}.eyebrow{color:var(--gold);font-weight:700;letter-spacing:.12em;text-transform:uppercase;font-size:12px}h1{font-size:clamp(44px,9vw,92px);line-height:.9;margin:10px 0 14px;letter-spacing:-.07em}h2{font-size:28px;margin:0 0 12px;letter-spacing:-.03em}h3{margin:20px 0 8px}.lede{font-size:20px;color:var(--muted);max-width:720px}.grid{display:grid;grid-template-columns:1fr 1fr;gap:18px;margin-top:28px}@media(max-width:800px){.grid{grid-template-columns:1fr}}
    section,.card{background:linear-gradient(180deg,var(--card),#111620);border:1px solid var(--line);border-radius:24px;padding:22px;box-shadow:0 20px 70px #0007}.full{margin-top:18px}.muted{color:var(--muted)}.small{font-size:13px}.pill{display:inline-flex;border:1px solid var(--line);border-radius:999px;padding:6px 10px;background:#ffffff08;color:var(--muted);font-size:13px;margin:3px 4px 3px 0}
    label{display:block;font-weight:700;margin:16px 0 6px}input,textarea,select{width:100%;border:1px solid var(--line);border-radius:14px;background:#0b0e14;color:var(--text);padding:13px 14px;font:inherit}textarea{min-height:150px;resize:vertical}.segmented{display:flex;gap:8px}.choice{flex:1;border:1px solid var(--line);border-radius:16px;padding:12px;background:#0b0e14;cursor:pointer}.choice.active{border-color:var(--hot);background:#ff4d5e18}.choice b{display:block}.choice span{color:var(--muted);font-size:13px}
    button,.button{border:0;border-radius:999px;background:linear-gradient(135deg,var(--hot),#ff8a4d);color:white;font-weight:800;padding:13px 18px;font:inherit;cursor:pointer;text-decoration:none;display:inline-flex;align-items:center;gap:8px;margin:8px 8px 0 0}button.secondary,.button.secondary{background:#252d3e;color:var(--text);border:1px solid var(--line)}button:disabled{opacity:.45;cursor:not-allowed}.ok{color:var(--good)}.warn{color:var(--gold)}
    ol,ul{padding-left:22px}.steps li{margin:9px 0}.result{margin-top:14px;border-top:1px solid var(--line);padding-top:12px}.song{display:flex;justify-content:space-between;gap:12px;border-bottom:1px solid #ffffff10;padding:8px 0}.song small{color:var(--muted)}code{background:#ffffff10;border-radius:6px;padding:2px 5px}details{border:1px solid var(--line);border-radius:14px;padding:12px;margin-top:14px;background:#ffffff05}summary{font-weight:800;cursor:pointer}.hidden{display:none!important}.toast{position:fixed;left:50%;bottom:18px;transform:translateX(-50%);background:#202737;border:1px solid var(--line);padding:12px 16px;border-radius:14px;box-shadow:0 10px 40px #000a;opacity:0;transition:.2s;pointer-events:none}.toast.show{opacity:1}
  </style>
</head>
<body>
<main>
  <div class="eyebrow">Banger</div>
  <h1>Texts in.<br>Playlist out.</h1>
  <p class="lede">Share a copied text, music link, or screenshot with the Banger shortcut. It extracts Spotify and Apple Music songs, then adds them to your Spotify or Apple Music playlist.</p>
  <div style="margin-top:16px"><span class="pill">Spotify links</span><span class="pill">Apple Music links</span><span class="pill">Screenshot OCR</span><span class="pill">Message automation</span><span class="pill">Cloudflare free tier</span></div>

  <div class="grid">
    <section>
      <h2>1. Try extraction</h2>
      <p class="muted">Paste a message or OCR text. Nothing is stored.</p>
      <textarea id="demoText">cut to the feeling - carly rae jepsen
https://open.spotify.com/track/11dFghVXANMlKmJXsNCbNl</textarea>
      <button id="tryBtn">Extract songs</button>
      <div id="demoResult" class="result hidden"></div>
    </section>

    <section>
      <h2>2. Configure</h2>
      <label>Destination</label>
      <div class="segmented">
        <div class="choice active" id="pickSpotify"><b>Spotify</b><span>Backend adds tracks automatically after one sign-in.</span></div>
        <div class="choice" id="pickApple"><b>Apple Music</b><span>Shortcut searches and adds locally; no Apple developer account.</span></div>
      </div>
      <label for="playlistName">Playlist name</label>
      <input id="playlistName" value="Banger" autocomplete="off">
      <div id="spotifyConfig">
        <div id="clientReady" class="small muted hidden">A default Spotify app is configured on this Worker.</div>
        <div id="clientMissing" class="small warn hidden">This deployment needs a Spotify Client ID before sign-in. Advanced: paste one below.</div>
        <div id="storageWarning" class="small warn hidden">This local/demo deployment uses in-memory storage; reconnect Spotify after restart. Production uses Workers KV.</div>
        <label for="clientId">Spotify Client ID <span class="muted small">(only if using your own Spotify app)</span></label>
        <input id="clientId" placeholder="Optional if configured on the server" autocomplete="off">
        <p class="small muted">Redirect URI to register: <code id="redirectUri"></code></p>
      </div>
      <div id="appleConfig" class="hidden">
        <p class="small muted">Apple Music writes happen inside the Shortcut with Apple’s built-in Find iTunes Store Items and Add to Playlist actions. Create the playlist in Music first if it does not already exist.</p>
      </div>
      <button id="setupBtn">Connect and continue</button>
      <div id="setupStatus" class="result hidden"></div>
    </section>
  </div>

  <section class="full">
    <h2>3. Install the shortcut</h2>
    <div id="downloadArea">
      <p class="muted">After setup, download a generated shortcut with your backend URL, playlist, and sign-in token prefilled. Keep it private: the shortcut can write to your playlist.</p>
      <button id="downloadBtn" disabled>Download Banger shortcut</button>
      <button class="secondary" id="copyRecipeBtn">Copy manual build recipe</button>
      <a class="button secondary" href="shortcuts://create-shortcut">Open Shortcuts</a>
    </div>
    <p class="small warn">Important iOS limitation: modern Shortcuts imports signed files, and signing requires a Mac signed into iCloud. The download is an unsigned, inspectable shortcut template. If your iPhone rejects it, use the manual recipe or sign it on a Mac with <code>shortcuts sign --mode anyone</code>.</p>
    <details>
      <summary>Manual recipe overview</summary>
      <ol class="steps">
        <li>Create a shortcut named <b>Banger</b>.</li>
        <li>Open the shortcut’s details/input settings; accept text, images, and URLs, and set “If there’s no input” to <b>Get Clipboard</b>.</li>
        <li>Add <b>Get images from input</b>, then <b>Extract Text from Image</b>.</li>
        <li>Add <b>Get text from input</b>, then <b>Combine Text</b> with the shared text and OCR text separated by new lines.</li>
        <li>Add <b>Get Contents of URL</b>: POST to this Worker as JSON with <code>text</code> set to the combined text. Spotify also uses an <code>Authorization: Bearer &lt;install token&gt;</code> header.</li>
        <li>Spotify: read <code>summary</code> from the response and show a notification.</li>
        <li>Apple Music: read <code>appleQueriesText</code>, split by new lines, repeat each line, use <b>Find iTunes Store Items</b> (Music → Songs, limit 1), take the first item, and add it to your playlist.</li>
      </ol>
    </details>
  </section>

  <section class="full">
    <h2>4. Make it read incoming texts</h2>
    <p>iOS can automate <b>new incoming messages</b>. It cannot retroactively read an existing conversation, but a Message automation can pass each new message into Banger in the background.</p>
    <ol class="steps">
      <li>In Shortcuts, create an Automation with the trigger <b>When I receive a message</b>.</li>
      <li>Choose the friend in <b>Sender</b>, or use <b>Message Contains</b> such as <code>spotify.com</code>, <code>music.apple.com</code>, or a single space for broad matching.</li>
      <li>Choose <b>Run Immediately</b>.</li>
      <li>Add <b>Run Shortcut</b> → Banger. Pass <b>Shortcut Input → Content</b> as the input if iOS asks.</li>
    </ol>
    <p class="small muted">For screenshots: share the screenshot to Banger. For copied threads: copy the messages, then run Banger manually or through Back Tap.</p>
  </section>

  <section class="full">
    <h2>Design-space notes</h2>
    <p class="muted">The easiest credible flows, ranked:</p>
    <ol class="steps">
      <li><b>Message automation → Banger</b>: closest to the requested invisible flow; works for new texts only.</li>
      <li><b>Share screenshot/link → Banger</b>: two taps, handles image OCR, best for existing threads.</li>
      <li><b>Copy text → Back Tap/run Banger</b>: no share-sheet hunting, but requires copying.</li>
      <li><b>PWA share target</b>: excellent on Android, not available in Safari/iOS, so not a viable primary flow here.</li>
      <li><b>Native iOS share extension/app</b>: best long-term UX, but no longer shortcut-only/free-tier-simple.</li>
    </ol>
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
  $('setupBtn').textContent = service==='spotify' ? 'Connect Spotify and continue' : 'Continue without sign-in';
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
  $('demoResult').innerHTML = '<span class="muted">Extracting…</span>';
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
}
refreshConfig();
if (installToken) {
  $('downloadBtn').disabled = false;
  $('setupStatus').classList.remove('hidden');
  $('setupStatus').innerHTML = '<span class="ok">A Spotify install is already saved in this browser.</span> You can download the shortcut again or reconnect.';
}

$('setupBtn').onclick = async () => {
  const playlistName = $('playlistName').value.trim() || 'Banger';
  if (service === 'apple') {
    installToken = '';
    $('downloadBtn').disabled = false;
    $('setupStatus').classList.remove('hidden');
    $('setupStatus').innerHTML = '<span class="ok">Apple Music setup is ready.</span> Create the playlist in Music if needed, then download the shortcut.';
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
        $('setupStatus').innerHTML='<span class="ok">Spotify connected.</span> Playlist: <b>'+escapeHtml(data.playlistName||'Banger')+'</b>. Download the shortcut now.';
      } else {
        $('setupStatus').innerHTML='<span class="warn">Spotify connected, but this browser does not have the one-time install token.</span> Reconnect here to download the shortcut.';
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
    toast('Shortcut downloaded');
  } catch(error) { toast(error.message); }
};

$('copyRecipeBtn').onclick = async () => {
  const playlistName = $('playlistName').value.trim() || 'Banger';
  const recipe = 'Banger manual shortcut recipe\\n\\nBackend: '+origin+'\\nPlaylist: '+playlistName+'\\n\\n1. In shortcut details, accept text/images/URLs and set no-input behavior to Get Clipboard.\\n2. Get Images from Shortcut Input → Extract Text from Image.\\n3. Get Text from Shortcut Input → Combine Text with OCR output, separated by new lines.\\n4. Get Contents of URL: POST '+origin+(service==='spotify'?'/api/add':'/api/extract')+' as JSON { text: Combined Text, source: shortcut }.\\n'+(service==='spotify'?'5. Add Authorization header Bearer '+ (installToken || '<install token>') +'. Read summary from the JSON response and Show Notification.\\n':'5. Read appleQueriesText, Split Text by New Lines, Repeat with Each, Find iTunes Store Items (Music/Songs/limit 1), Get First Item, Add to Playlist '+playlistName+'.\\n')+'\\nAutomation: create a Message automation, choose sender/content filter, Run Immediately, then Run Shortcut Banger with Shortcut Input → Content.';
  await navigator.clipboard.writeText(recipe);
  toast('Recipe copied');
};
</script>
</body>
</html>`;
}
