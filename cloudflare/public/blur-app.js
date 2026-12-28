// Standalone browser implementation of Blur-style motion frame blending.
(() => {
  const nav = document.querySelector('.top-tabs');
  const tab = document.createElement('button');
  tab.type = 'button'; tab.setAttribute('role', 'tab');
  tab.dataset.view = 'blurView'; tab.setAttribute('aria-controls', 'blurView');
  tab.setAttribute('aria-selected', 'false'); tab.textContent = 'Blur';
  nav.append(tab);
  const view = document.createElement('section');
  view.id = 'blurView'; view.hidden = true;
  view.innerHTML = `
    <div class="blur-app">
      <header class="blur-head">
        <div class="blur-brand"><h2>Blur</h2><p>Motion Blur Studio · Browser</p></div>
        <a href="https://github.com/f0e/blur" target="_blank" rel="noopener noreferrer">Open-Source-Projekt</a>
        <button id="blurImport" class="blur-primary" type="button">Video öffnen</button>
        <input id="blurFile" type="file" accept="video/*,.mp4,.webm,.mov,.m4v,.ogv" hidden>
      </header>
      <div class="blur-grid">
        <main class="blur-preview">
          <div class="blur-canvas-wrap">
            <canvas id="blurCanvas" width="960" height="540" aria-label="Blur Videovorschau"></canvas>
            <div class="blur-empty" id="blurEmpty"><strong>Video auswählen</strong>Dein Video bleibt lokal in diesem Browser.</div>
          </div>
          <div class="blur-playback">
            <button id="blurPlay" class="blur-primary" type="button" disabled>Abspielen</button>
            <button id="blurStart" type="button" disabled>Zum Anfang</button>
            <span class="blur-time" id="blurTime">00:00.0 / 00:00.0</span>
          </div>
          <input id="blurSeek" type="range" min="0" max="1" step="0.01" value="0" aria-label="Abspielposition" disabled>
          <p class="blur-hint">Frame-Blending mischt benachbarte Videoframes. Mehr Frames erzeugen stärkere Bewegungsunschärfe.</p>
        </main>
        <aside class="blur-settings">
          <h3>Blur-Einstellungen</h3>
          <label>Blur-Stärke <span id="blurAmountValue">0%</span><input id="blurAmount" type="range" min="0" max="90" value="35"></label>
          <label>Gewichtung
            <select id="blurWeight">
              <option value="gaussian">Weich</option><option value="equal">Gleichmäßig</option>
              <option value="ascending">Aktuelle Frames betonen</option><option value="descending">Frühere Frames betonen</option>
              <option value="pyramid">Mitte betonen</option>
            </select>
          </label>
          <hr>
          <h3>Export</h3>
          <label>Bildrate
            <select id="blurFps"><option value="24">24 fps</option><option value="30">30 fps</option><option value="60" selected>60 fps</option>
              <option value="120">120 fps</option>
            </select>
          </label>
          <label>Lange Kante<select id="blurResolution"><option value="720">720 px</option><option value="1080" selected>1080 px</option><option value="1440">1440 px</option></select></label>
          <label>Format<select id="blurFormat"><option value="auto">Automatisch</option><option value="webm">WebM</option><option value="mp4">MP4, falls verfügbar</option></select></label>
          <p class="blur-hint">Die Browser-Version nutzt Frame-Blending. Die RIFE/SVP-Zwischenbildberechnung des Desktop-Projekts ist hier nicht enthalten.</p>
        </aside>
      </div>
      <footer class="blur-footer">
        <button id="blurExport" class="blur-primary" type="button" disabled>Blur-Video exportieren</button>
        <button id="blurCancel" type="button" hidden>Abbrechen</button>
        <progress id="blurProgress" max="1" value="0" hidden></progress>
        <span id="blurStatus" class="blur-status" role="status">Bereit</span>
      </footer>
      <video id="blurSource" playsinline preload="auto" hidden></video>
    </div>`;
  document.querySelector('main.core-workspace').append(view);
  tabIds.push('blurView'); tabs.push(tab);
  tab.onclick = () => { showView('blurView'); toggleSidebar(false); };
  const $b = name => document.getElementById('blur' + name);
  const video = $b('Source'), canvas = $b('Canvas'), ctx = canvas.getContext('2d');
  const frame = document.createElement('canvas'), fctx = frame.getContext('2d');
  const history = Array.from({ length: 6 }, () => document.createElement('canvas'));
  let historyIndex = 0, historyCount = 0, lastTime = -1;
  let fileUrl = '', playing = false, recorder = null, stream = null, audioContext = null;
  let audioSource = null, audioDestination = null, cancelled = false, busy = false;
  let exportChunks = [], savedTime = 0, originalSize = [960, 540];
  const reset = () => { historyIndex = 0; historyCount = 0; lastTime = -1; };
  const seconds = value => {
    value = Math.max(0, Number(value) || 0);
    return String(Math.floor(value / 60)).padStart(2, '0') + ':' + (value % 60).toFixed(1).padStart(4, '0');
  };
  function status(text) { $b('Status').textContent = text; }
  function setControls() {
    const ready = Boolean(video.src && Number.isFinite(video.duration));
    for (const id of ['Play', 'Start', 'Seek', 'Export']) $b(id).disabled = !ready || busy;
    $b('Import').disabled = busy;
    $b('Play').textContent = playing ? 'Pause' : 'Abspielen';
  }
  function updateTime() {
    const current = Number.isFinite(video.currentTime) ? video.currentTime : 0;
    const duration = Number.isFinite(video.duration) ? video.duration : 0;
    $b('Time').textContent = seconds(current) + ' / ' + seconds(duration);
    $b('Seek').max = Math.max(duration, .01); $b('Seek').value = current;
  }
  function frameWeights(count) {
    const mode = $b('Weight').value, weights = [];
    for (let i = 0; i < count; i++) {
      if (mode === 'equal') weights.push(1);
      else if (mode === 'ascending') weights.push(i + 1);
      else if (mode === 'descending') weights.push(count - i);
      else if (mode === 'pyramid') weights.push(1 + Math.min(i, count - i - 1));
      else { const distance = count - i - 1; weights.push(Math.exp(-(distance * distance) / Math.max(1, count * count / 5))); }
    }
    return weights;
  }
  function render(force = false) {
    const w = canvas.width, h = canvas.height;
    ctx.fillStyle = '#08080b'; ctx.fillRect(0, 0, w, h);
    if (video.readyState < 2 || !video.videoWidth) return;
    if (force || Math.abs(video.currentTime - lastTime) > .001) {
      fctx.fillStyle = '#08080b'; fctx.fillRect(0, 0, w, h);
      const factor = Math.min(w / video.videoWidth, h / video.videoHeight);
      const drawW = video.videoWidth * factor, drawH = video.videoHeight * factor;
      fctx.drawImage(video, (w - drawW) / 2, (h - drawH) / 2, drawW, drawH);
      history[historyIndex].getContext('2d').drawImage(frame, 0, 0);
      historyIndex = (historyIndex + 1) % history.length;
      historyCount = Math.min(history.length, historyCount + 1);
      lastTime = video.currentTime;
    }
    const amount = Number($b('Amount').value);
    const count = amount && playing ? Math.min(historyCount, 1 + Math.ceil(amount / 18)) : 1;
    const weights = frameWeights(count), sum = weights.reduce((a, b) => a + b, 0) || 1;
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < count; i++) {
      const index = (historyIndex - count + i + history.length * 2) % history.length;
      ctx.globalAlpha = weights[i] / sum; ctx.drawImage(history[index], 0, 0);
    }
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  }
  function loop() {
    if (playing) render();
    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);
  function resizeOutput(longEdge) {
    const aspect = video.videoWidth / video.videoHeight;
    const w = aspect >= 1 ? longEdge : Math.round(longEdge * aspect);
    const h = aspect >= 1 ? Math.round(longEdge / aspect) : longEdge;
    canvas.width = Math.max(2, Math.round(w / 2) * 2); canvas.height = Math.max(2, Math.round(h / 2) * 2);
    frame.width = canvas.width; frame.height = canvas.height;
    for (const item of history) { item.width = canvas.width; item.height = canvas.height; }
    reset();
  }
  async function ensureAudioGraph() {
    if (!audioContext) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      audioContext = new AC(); audioSource = audioContext.createMediaElementSource(video);
      audioDestination = audioContext.createMediaStreamDestination();
      audioSource.connect(audioContext.destination); audioSource.connect(audioDestination);
    }
    if (audioContext.state === 'suspended') await audioContext.resume();
    return audioDestination;
  }
  $b('Import').onclick = () => $b('File').click();
  $b('File').onchange = () => {
    const file = $b('File').files?.[0]; $b('File').value = '';
    if (!file) return;
    if (fileUrl) URL.revokeObjectURL(fileUrl);
    playing = false; video.pause(); fileUrl = URL.createObjectURL(file); video.src = fileUrl;
    video.load(); $b('Empty').hidden = false; $b('Empty').innerHTML = '<strong>Video wird geladen</strong>Die Datei bleibt lokal in deinem Browser.';
    status('Video wird geladen …'); reset(); setControls();
  };
  video.onloadedmetadata = () => {
    originalSize = [video.videoWidth, video.videoHeight];
    resizeOutput(Math.min(960, Math.max(video.videoWidth, video.videoHeight)));
    $b('Empty').hidden = true; updateTime(); setControls(); render(true);
    status(video.videoWidth + ' × ' + video.videoHeight + ' · ' + seconds(video.duration));
  };
  video.onerror = () => { status('Video konnte nicht geöffnet werden. Prüfe das Format und versuche eine MP4- oder WebM-Datei.'); };
  video.ontimeupdate = updateTime;
  video.onplay = () => { playing = true; setControls(); };
  video.onpause = () => { playing = false; setControls(); render(); };
  video.onended = () => { playing = false; setControls(); if (recorder?.state === 'recording') recorder.stop(); };
  $b('Play').onclick = async () => {
    if (video.paused) { try { await ensureAudioGraph(); await video.play(); } catch { status('Wiedergabe konnte nicht gestartet werden.'); } }
    else video.pause();
  };
  $b('Start').onclick = () => { video.pause(); video.currentTime = 0; reset(); render(true); };
  $b('Seek').oninput = e => { video.currentTime = Number(e.target.value); reset(); render(true); };
  $b('Amount').oninput = () => { $b('AmountValue').textContent = $b('Amount').value + '%'; render(true); };
  $b('Weight').onchange = () => { reset(); render(true); };
  function setBusy(value) {
    busy = value; setControls(); $b('Cancel').hidden = !value; $b('Progress').hidden = !value;
    $b('Amount').disabled = value; $b('Weight').disabled = value;
    $b('Fps').disabled = value; $b('Resolution').disabled = value; $b('Format').disabled = value;
  }
  $b('Export').onclick = async () => {
    if (!video.src || busy || !window.MediaRecorder || !canvas.captureStream) { status('Videoexport wird von diesem Browser nicht unterstützt.'); return; }
    await ensureAudioGraph(); savedTime = video.currentTime; video.pause(); resizeOutput(Number($b('Resolution').value));
    video.currentTime = 0; reset(); render(true);
    const format = $b('Format').value;
    const mp4 = ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4'];
    const webm = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
    const mime = (format === 'mp4' ? mp4 : format === 'webm' ? webm : [...mp4, ...webm]).find(t => MediaRecorder.isTypeSupported(t));
    if (!mime) { resizeOutput(Math.min(960, Math.max(...originalSize))); video.currentTime = savedTime; render(true); status('Dieses Exportformat wird vom Browser nicht unterstützt.'); return; }
    stream = canvas.captureStream(Number($b('Fps').value));
    for (const track of audioDestination?.stream.getAudioTracks() || []) stream.addTrack(track);
    try { recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 10000000 }); }
    catch { stream.getTracks().forEach(t => t.stop()); stream = null; resizeOutput(Math.min(960, Math.max(...originalSize))); status('Export konnte nicht gestartet werden.'); return; }
    exportChunks = []; cancelled = false; setBusy(true); $b('Progress').value = 0;
    recorder.ondataavailable = e => { if (e.data.size) exportChunks.push(e.data); };
    recorder.onerror = () => { cancelled = true; status('Beim Export ist ein Fehler aufgetreten.'); };
    recorder.onstop = () => {
      const wasCancelled = cancelled, type = recorder?.mimeType || mime;
      stream?.getTracks().forEach(t => t.stop()); stream = null; recorder = null;
      video.pause(); resizeOutput(Math.min(960, Math.max(...originalSize))); video.currentTime = Math.min(savedTime, video.duration);
      setBusy(false);
      if (wasCancelled) { status('Export abgebrochen.'); return; }
      const blob = new Blob(exportChunks, { type }), url = URL.createObjectURL(blob);
      const link = document.createElement('a'); link.href = url; link.download = 'Blur-Video.' + (type.includes('mp4') ? 'mp4' : 'webm'); link.click();
      setTimeout(() => URL.revokeObjectURL(url), 30000); status('Blur-Video exportiert.');
    };
    recorder.start(1000); status('Video wird mit Blur gerendert …');
    video.play().catch(() => { cancelled = true; if (recorder?.state === 'recording') recorder.stop(); });
    const progress = () => {
      if (!recorder) return;
      $b('Progress').value = Number.isFinite(video.duration) && video.duration ? video.currentTime / video.duration : 0;
      if (recorder?.state === 'recording') requestAnimationFrame(progress);
    };
    requestAnimationFrame(progress);
  };
  $b('Cancel').onclick = () => {
    if (!recorder) return;
    cancelled = true; video.pause(); if (recorder.state === 'recording') recorder.stop();
  };
})();
