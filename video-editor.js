// Browser-only, non-destructive video editing.
(() => {
  const nav = document.querySelector('.top-tabs');
  const tab = document.createElement('button');
  tab.type = 'button'; tab.setAttribute('role', 'tab'); tab.dataset.view = 'videoView';
  tab.setAttribute('aria-controls', 'videoView'); tab.setAttribute('aria-selected', 'false');
  tab.textContent = 'Video Editor'; nav.append(tab);
  const view = document.createElement('section'); view.id = 'videoView'; view.hidden = true;
  view.innerHTML = `
    <div class="video-editor">
      <header class="ve-toolbar">
        <h2>Vexon Video Studio</h2>
        <button id="veImport" class="ve-primary" type="button">Videos importieren</button>
        <button id="veMusic" type="button">Audiospur</button>
        <button id="veUndo" type="button" disabled>Rückgängig</button>
        <button id="veRedo" type="button" disabled>Wiederholen</button>
        <button id="veSave" type="button" disabled>Projekt sichern</button>
        <button id="veLoad" type="button">Projekte öffnen</button>
        <input id="veFiles" type="file" accept="video/*" multiple hidden>
        <input id="veAudioFile" type="file" accept="audio/*" hidden>
      </header>
      <div class="ve-layout">
        <div class="ve-stage">
          <div class="ve-screen">
            <canvas id="veCanvas" width="960" height="540" aria-label="Videovorschau"></canvas>
            <div class="ve-empty" id="veEmpty"><strong>Videoprojekt starten</strong>Videos hier ablegen oder importieren.</div>
          </div>
          <div class="ve-transport">
            <button id="vePlay" class="ve-primary" type="button" disabled>Abspielen</button>
            <button id="veStart" type="button" disabled>Zum Anfang</button>
            <span class="ve-time" id="veTime">00:00.0 / 00:00.0</span>
          </div>
          <input id="veSeek" type="range" min="0" max="1" step="0.01" value="0" aria-label="Abspielposition" disabled>
          <p class="ve-hint">Dateien bleiben auf deinem Gerät. Export erfolgt im Browser.</p>
        </div>
        <aside class="ve-inspector">
          <h3>Clip-Einstellungen</h3>
          <p class="ve-hint" id="veSelection">Kein Clip ausgewählt.</p>
          <p class="ve-hint">Blur-Frame-Blending im Browser. <a href="https://github.com/f0e/blur" target="_blank" rel="noopener noreferrer">Originalprojekt auf GitHub</a>. RIFE/SVP-Zwischenbildberechnung ist hier nicht enthalten.</p>
          <fieldset id="veFields" disabled>
            <label>Start (Sekunden)<input id="veIn" type="number" min="0" step="0.1"></label>
            <label>Ende (Sekunden)<input id="veOut" type="number" min="0" step="0.1"></label>
            <label>Tempo<select id="veSpeed"><option value=".5">0,5×</option><option value="1">1×</option><option value="1.5">1,5×</option><option value="2">2×</option><option value="4">4×</option></select></label>
            <label>Farblook<select id="veFilter"><option value="none">Original</option><option value="warm">Warm</option><option value="cool">Kühl</option><option value="mono">Schwarzweiß</option><option value="vivid">Kräftig</option></select></label>
            <label>Helligkeit<input id="veBright" type="range" min="50" max="150" value="100"></label>
            <label>Kontrast<input id="veContrast" type="range" min="50" max="150" value="100"></label>
            <label>Blur-Stärke<input id="veBlur" type="range" min="0" max="90" value="0"></label>
            <label>Frame-Gewichtung<select id="veBlurWeight"><option value="gaussian">Weich</option><option value="equal">Gleichmäßig</option><option value="ascending">Mehr aktuelle Frames</option><option value="descending">Mehr frühere Frames</option><option value="pyramid">Mitte betonen</option></select></label>
            <label>Einblenden<select id="veFade"><option value="0">Aus</option><option value=".25">0,25 s</option><option value=".5">0,5 s</option><option value="1">1 s</option><option value="2">2 s</option></select></label>
            <label>Ausblenden<select id="veFadeOut"><option value="0">Aus</option><option value=".25">0,25 s</option><option value=".5">0,5 s</option><option value="1">1 s</option><option value="2">2 s</option></select></label>
            <label>Clip-Lautstärke<input id="veVolume" type="range" min="0" max="100" value="100"></label>
            <hr>
            <label>Texteinblendung<input id="veTitle" type="text" maxlength="160" placeholder="Titel eingeben"></label>
            <label>Position<select id="vePosition"><option value="bottom">Unten</option><option value="center">Mitte</option><option value="top">Oben</option></select></label>
            <label>Schriftgröße<input id="veFont" type="range" min="3" max="14" value="6"></label>
          </fieldset>
          <hr>
          <h3>Projekt</h3>
          <label>Format<select id="veRatio"><option value="16:9">16:9</option><option value="9:16">9:16</option><option value="1:1">1:1</option><option value="4:5">4:5</option></select></label>
          <label>Bildfüllung<select id="veFit"><option value="cover">Füllen</option><option value="contain">Einpassen</option></select></label>
          <label>Musik-Lautstärke<input id="veMusicVolume" type="range" min="0" max="100" value="45"></label>
        </aside>
      </div>
      <section class="ve-timeline">
        <div class="ve-section-head"><h3>Timeline</h3>
          <div class="ve-tools">
            <button id="veZoomOut" type="button" aria-label="Timeline verkleinern">−</button>
            <span class="ve-zoom-value" id="veZoomValue">100 %</span>
            <button id="veZoomIn" type="button" aria-label="Timeline vergrößern">+</button>
            <button id="veZoomFit" type="button">Einpassen</button>
            <button id="veSplit" type="button" disabled>Teilen</button>
            <button id="veLeft" type="button" disabled>Nach links</button>
            <button id="veRight" type="button" disabled>Nach rechts</button>
            <button id="veRemove" type="button" disabled>Entfernen</button>
          </div>
        </div>
        <div class="ve-scroll" id="veScroll">
          <div class="ve-track" id="veTrack">
            <div class="ve-ruler" id="veRuler"></div>
            <div class="ve-clips" id="veClips"></div><div class="ve-playhead" id="veHead"></div>
          </div>
        </div>
        <div class="ve-audio-track" id="veAudioTrack" hidden>
          <span id="veAudioName"></span> <button id="veRemoveAudio" type="button">Audiospur entfernen</button>
        </div>
      </section>
      <footer class="ve-export">
        <label>Auflösung<select id="veResolution"><option value="720">720p</option><option value="1080" selected>1080p</option><option value="1440">1440p</option></select></label>
        <label>Bildrate<select id="veFps"><option value="24">24 fps</option><option value="30" selected>30 fps</option><option value="60">60 fps</option></select></label>
        <label>Format<select id="veFormat"><option value="auto">Automatisch</option><option value="webm">WebM</option><option value="mp4">MP4, falls verfügbar</option></select></label>
        <button id="veExport" class="ve-primary" type="button" disabled>Video exportieren</button>
        <button id="veCancel" type="button" hidden>Export abbrechen</button>
        <progress id="veProgress" max="1" value="0" hidden></progress>
        <p id="veMessage" class="ve-message" role="status">Export läuft in Echtzeit. Lass diesen Tab geöffnet.</p>
      </footer>
      <dialog id="veProjectDialog" class="ve-dialog">
        <form method="dialog">
          <h3 id="veDialogTitle">Projekt</h3>
          <label id="veProjectNameLabel">Projektname<input id="veProjectName" type="text" maxlength="80"></label>
          <div id="veProjectList"></div>
          <div class="ve-tools">
            <button id="veConfirmProject" class="ve-primary" type="button">Sichern</button>
            <button type="submit">Schließen</button>
          </div>
        </form>
      </dialog>
    </div>`;
  document.querySelector('main.core-workspace').append(view);
  tabIds.push('videoView'); tabs.push(tab);
  tab.onclick = () => { showView('videoView'); toggleSidebar(false); };
  const el = id => document.getElementById('ve' + id);
  const canvas = el('Canvas'), ctx = canvas.getContext('2d');
  const frame = document.createElement('canvas'), fctx = frame.getContext('2d');
  const historyFrames = Array.from({ length: 6 }, () => document.createElement('canvas'));
  let historyIndex = 0, historyCount = 0;
  const assets = new Map(), undo = [], redo = [];
  let clips = [], selected = '', position = 0, playing = false, anchor = 0, anchorPos = 0;
  let activeAsset = null, lastFrame = '', audio = null, audioUrl = '', audioFile = null, audioContext, master, streamDest;
  let exporting = null, exportChunks = [], exportCancelled = false, scale = 32, dragId = '', timelineZoom = 1;
  let ratio = '16:9', fit = 'cover', musicVolume = .45;
  const id = () => Math.random().toString(36).slice(2);
  const duration = c => (c.out - c.in) / c.speed;
  const total = () => clips.reduce((sum, c) => sum + duration(c), 0);
  const chosen = () => clips.find(c => c.id === selected);
  const clamp = (n, a, b) => Math.max(a, Math.min(b, n));
  const message = text => { el('Message').textContent = text; };
  const formatTime = n => {
    n = Math.max(0, Number(n) || 0);
    return String(Math.floor(n / 60)).padStart(2, '0') + ':' + (n % 60).toFixed(1).padStart(4, '0');
  };
  function snapshot() {
    undo.push(JSON.stringify({ clips, selected, ratio, fit, musicVolume }));
    if (undo.length > 60) undo.shift();
    redo.length = 0; updateButtons();
  }
  function restore(from, to) {
    if (!from.length || exporting) return;
    pause();
    to.push(JSON.stringify({ clips, selected, ratio, fit, musicVolume }));
    const state = JSON.parse(from.pop());
    ({ clips, selected, ratio, fit, musicVolume } = state);
    el('Ratio').value = ratio; el('Fit').value = fit; el('MusicVolume').value = musicVolume * 100;
    position = clamp(position, 0, total()); resetTrail(); refresh();
  }
  function updateButtons() {
    const index = clips.findIndex(c => c.id === selected), busy = Boolean(exporting);
    for (const name of ['Play', 'Start', 'Seek', 'Export']) el(name).disabled = !clips.length || busy;
    for (const name of ['Split', 'Remove']) el(name).disabled = index < 0 || busy;
    el('Left').disabled = index <= 0 || busy;
    el('Right').disabled = index < 0 || index >= clips.length - 1 || busy;
    el('Undo').disabled = !undo.length || busy; el('Redo').disabled = !redo.length || busy;
    el('Fields').disabled = index < 0 || busy;
    el('Import').disabled = el('Music').disabled = busy;
    el('Save').disabled = !clips.length || busy; el('Load').disabled = busy;
    el('Ratio').disabled = el('Fit').disabled = busy;
    el('Play').textContent = playing ? 'Pause' : 'Abspielen';
  }
  function locationAt(time) {
    let start = 0;
    for (let i = 0; i < clips.length; i++) {
      const clip = clips[i], end = start + duration(clip);
      if (time < end || i === clips.length - 1)
        return { clip, index: i, start, local: clamp(clip.in + (time - start) * clip.speed, clip.in, clip.out) };
      start = end;
    }
    return null;
  }
  function resetTrail() { lastFrame = ''; historyIndex = 0; historyCount = 0; }
  function dimensions(shortSide = 540) {
    const [a, b] = ratio.split(':').map(Number);
    return a >= b ? [Math.round(shortSide * a / b / 2) * 2, shortSide] :
      [shortSide, Math.round(shortSide * b / a / 2) * 2];
  }
  function resizeCanvas(shortSide = 540) {
    const [w, h] = dimensions(shortSide);
    for (const c of [canvas, frame, ...historyFrames]) { c.width = w; c.height = h; }
    resetTrail();
  }
  function filterFor(c) {
    const looks = { none: '', warm: 'sepia(.25) saturate(1.15)', cool: 'hue-rotate(15deg) saturate(.9)', mono: 'grayscale(1)', vivid: 'saturate(1.6)' };
    return 'brightness(' + c.bright + '%) contrast(' + c.contrast + '%) ' + looks[c.filter];
  }
  function draw() {
    const loc = locationAt(position);
    ctx.fillStyle = '#101015'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    if (!loc) return;
    const c = loc.clip, asset = assets.get(c.asset);
    if (!asset || asset.video.readyState < 2) return;
    const v = asset.video, w = canvas.width, h = canvas.height;
    const key = c.id + ':' + v.currentTime.toFixed(3) + ':' + w + ':' + h + ':' + c.filter + ':' + c.bright + ':' + c.contrast + ':' + fit + ':' + c.blur + ':' + c.blurWeight;
    if (key !== lastFrame) {
      fctx.fillStyle = '#101015'; fctx.fillRect(0, 0, w, h);
      const factor = (fit === 'cover' ? Math.max : Math.min)(w / v.videoWidth, h / v.videoHeight);
      const dw = v.videoWidth * factor, dh = v.videoHeight * factor;
      fctx.filter = filterFor(c); fctx.drawImage(v, (w - dw) / 2, (h - dh) / 2, dw, dh); fctx.filter = 'none';
      historyFrames[historyIndex].getContext('2d').drawImage(frame, 0, 0);
      historyIndex = (historyIndex + 1) % historyFrames.length;
      historyCount = Math.min(historyCount + 1, historyFrames.length);
      lastFrame = key;
    }
    const frameCount = c.blur && playing ? Math.min(historyCount, 1 + Math.ceil(c.blur / 18)) : 1;
    const weights = [];
    for (let i = 0; i < frameCount; i++) {
      if (c.blurWeight === 'equal') weights.push(1);
      else if (c.blurWeight === 'ascending') weights.push(i + 1);
      else if (c.blurWeight === 'descending') weights.push(frameCount - i);
      else if (c.blurWeight === 'pyramid') weights.push(1 + Math.min(i, frameCount - i - 1));
      else { const distance = frameCount - i - 1; weights.push(Math.exp(-(distance * distance) / Math.max(1, frameCount * frameCount / 5))); }
    }
    const weightTotal = weights.reduce((sum, weight) => sum + weight, 0) || 1;
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < frameCount; i++) {
      const bufferIndex = (historyIndex - frameCount + i + historyFrames.length * 2) % historyFrames.length;
      ctx.globalAlpha = weights[i] / weightTotal;
      ctx.drawImage(historyFrames[bufferIndex], 0, 0);
    }
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    const elapsed = position - loc.start;
    if (c.fade && elapsed < c.fade) {
      ctx.fillStyle = 'rgba(0,0,0,' + clamp(1 - elapsed / c.fade, 0, 1) + ')'; ctx.fillRect(0, 0, w, h);
    }
    const remaining = duration(c) - elapsed;
    if (c.fadeOut && remaining < c.fadeOut) {
      ctx.fillStyle = 'rgba(0,0,0,' + clamp(1 - remaining / c.fadeOut, 0, 1) + ')'; ctx.fillRect(0, 0, w, h);
    }
    if (c.title) {
      const size = Math.round(Math.min(w, h) * c.font / 100);
      const y = c.position === 'top' ? h * .12 : c.position === 'center' ? h / 2 : h * .88;
      ctx.font = '700 ' + size + 'px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      const words = c.title.split(/\s+/), lines = []; let line = '';
      for (const word of words) {
        const next = line ? line + ' ' + word : word;
        if (ctx.measureText(next).width > w * .88 && line) { lines.push(line); line = word; } else line = next;
      }
      if (line) lines.push(line);
      ctx.lineWidth = Math.max(2, size * .12); ctx.strokeStyle = '#181821'; ctx.fillStyle = '#fff';
      lines.forEach((text, i) => { const ly = y + (i - (lines.length - 1) / 2) * size * 1.15; ctx.strokeText(text, w / 2, ly, w * .9); ctx.fillText(text, w / 2, ly, w * .9); });
    }
  }
  function audioGraph() {
    if (!audioContext) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      audioContext = new AC(); master = audioContext.createGain(); streamDest = audioContext.createMediaStreamDestination();
      master.connect(audioContext.destination); master.connect(streamDest);
    }
    if (audioContext.state === 'suspended') audioContext.resume().catch(() => {});
    for (const a of assets.values()) if (!a.node) {
      try { a.node = audioContext.createMediaElementSource(a.video); a.gain = audioContext.createGain(); a.node.connect(a.gain); a.gain.connect(master); } catch {}
    }
    if (audio && !audio._veNode) {
      try { audio._veNode = audioContext.createMediaElementSource(audio); audio._veGain = audioContext.createGain(); audio._veNode.connect(audio._veGain); audio._veGain.connect(master); } catch {}
    }
  }
  function sync(force = false) {
    const loc = locationAt(position);
    if (!loc) { activeAsset?.video.pause(); activeAsset = null; draw(); return; }
    const a = assets.get(loc.clip.asset);
    if (!a) return;
    if (activeAsset !== a) { activeAsset?.video.pause(); activeAsset = a; force = true; resetTrail(); }
    const v = a.video; v.playbackRate = loc.clip.speed;
    if (a.gain) a.gain.gain.value = loc.clip.volume / 100; else v.volume = loc.clip.volume / 100;
    if (force || Math.abs(v.currentTime - loc.local) > .22) {
      if (Math.abs(v.currentTime - loc.local) > .015) { try { v.currentTime = loc.local; } catch {} }
    }
    if (playing && v.paused) v.play().catch(() => {});
    if (!playing && !v.paused) v.pause();
    if (audio) {
      if (audio._veGain) audio._veGain.gain.value = musicVolume; else audio.volume = musicVolume;
      if (force && Number.isFinite(audio.duration)) audio.currentTime = Math.min(position, audio.duration);
      if (playing && position < audio.duration && audio.paused) audio.play().catch(() => {});
      if (!playing || position >= audio.duration) audio.pause();
    }
    draw(); updateHead();
  }
  function updateHead() {
    el('Head').style.left = (position * scale) + 'px';
    el('Seek').value = position; el('Time').textContent = formatTime(position) + ' / ' + formatTime(total());
  }
  function pause() {
    playing = false; activeAsset?.video.pause(); audio?.pause(); updateButtons();
  }
  function seek(t) {
    position = clamp(Number(t) || 0, 0, total()); anchorPos = position; anchor = performance.now();
    resetTrail(); sync(true);
  }
  function tick(now) {
    if (!playing) return;
    position = anchorPos + (now - anchor) / 1000;
    if (position >= total()) {
      position = total(); pause(); sync(true);
      if (exporting && exporting.state === 'recording') exporting.stop();
      return;
    }
    sync(); requestAnimationFrame(tick);
  }
  function play() {
    if (!clips.length) return;
    audioGraph(); if (position >= total() - .02) seek(0);
    playing = true; anchorPos = position; anchor = performance.now(); sync(true); updateButtons(); requestAnimationFrame(tick);
  }
  function selectClip(clipId, move = true) {
    selected = clipId; const index = clips.findIndex(c => c.id === clipId);
    if (index < 0) return;
    pause();
    if (move) seek(clips.slice(0, index).reduce((s, c) => s + duration(c), 0));
    fillFields(); renderTimeline(); updateButtons();
  }
  function fillFields() {
    const c = chosen(); el('Selection').textContent = c ? assets.get(c.asset).name : 'Kein Clip ausgewählt.';
    if (!c) return;
    const values = { In: c.in.toFixed(2), Out: c.out.toFixed(2), Speed: c.speed, Filter: c.filter, Bright: c.bright,
      Contrast: c.contrast, Blur: c.blur, BlurWeight: c.blurWeight, Fade: c.fade, FadeOut: c.fadeOut || 0, Volume: c.volume, Title: c.title, Position: c.position, Font: c.font };
    for (const [k, v] of Object.entries(values)) el(k).value = String(v);
  }
  function renderTimeline() {
    const length = total(), viewport = el('Scroll').clientWidth || 500;
    scale = length ? Math.max(2, viewport / length * timelineZoom) : 32 * timelineZoom;
    const width = Math.max(viewport, length * scale, 320);
    el('ZoomValue').textContent = Math.round(timelineZoom * 100) + ' %';
    el('Track').style.width = width + 'px'; el('Ruler').replaceChildren(); el('Clips').replaceChildren();
    const step = scale > 90 ? 1 : scale > 28 ? 2 : 5;
    for (let t = 0; t <= length && t * scale < width - 18; t += step) {
      const mark = document.createElement('span'); mark.style.left = (t * scale + 3) + 'px'; mark.textContent = formatTime(t).slice(0, 5); el('Ruler').append(mark);
    }
    let start = 0;
    for (const c of clips) {
      const b = document.createElement('button'); b.type = 'button'; b.className = 've-clip';
      b.style.left = (start * scale) + 'px'; b.style.width = Math.max(3, duration(c) * scale - 2) + 'px';
      b.textContent = assets.get(c.asset).name; b.title = b.textContent;
      const thumb = assets.get(c.asset).thumb; if (thumb) b.style.backgroundImage = 'url("' + thumb + '")';
      b.setAttribute('aria-selected', String(c.id === selected)); b.dataset.id = c.id; b.draggable = true;
      b.onclick = () => selectClip(c.id);
      const startHandle = document.createElement('span'), endHandle = document.createElement('span');
      for (const [handle, side] of [[startHandle, 'start'], [endHandle, 'end']]) {
        handle.className = 've-trim ve-trim-' + side; handle.tabIndex = 0; handle.setAttribute('role', 'slider');
        handle.setAttribute('aria-label', side === 'start' ? 'Clip-Anfang trimmen' : 'Clip-Ende trimmen');
        handle.onpointerdown = e => {
          e.preventDefault(); e.stopPropagation(); if (exporting) return;
          snapshot(); pause(); selected = c.id;
          const x = e.clientX, originalIn = c.in, originalOut = c.out, max = assets.get(c.asset).video.duration;
          handle.setPointerCapture(e.pointerId);
          const move = ev => {
            const delta = (ev.clientX - x) / scale * c.speed;
            if (side === 'start') c.in = clamp(originalIn + delta, 0, c.out - .05);
            else c.out = clamp(originalOut + delta, c.in + .05, max);
            const index = clips.indexOf(c), startAt = clips.slice(0, index).reduce((sum, item) => sum + duration(item), 0);
            b.style.left = startAt * scale + 'px'; b.style.width = Math.max(3, duration(c) * scale - 2) + 'px';
            el('Seek').max = Math.max(.01, total()); fillFields(); updateHead(); draw();
          };
          const done = () => { handle.removeEventListener('pointermove', move); handle.removeEventListener('pointerup', done); handle.removeEventListener('pointercancel', done); refresh(); };
          handle.addEventListener('pointermove', move); handle.addEventListener('pointerup', done, { once: true }); handle.addEventListener('pointercancel', done, { once: true });
        };
        handle.onkeydown = e => {
          if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
          e.preventDefault(); snapshot(); const delta = (e.key === 'ArrowRight' ? 1 : -1) * (e.shiftKey ? 1 : .1);
          if (side === 'start') c.in = clamp(c.in + delta, 0, c.out - .05);
          else c.out = clamp(c.out + delta, c.in + .05, assets.get(c.asset).video.duration);
          refresh();
        };
      }
      b.append(startHandle, endHandle);
      b.ondragstart = () => { dragId = c.id; };
      b.ondragover = e => e.preventDefault();
      b.ondrop = e => { e.preventDefault(); e.stopPropagation(); if (!dragId || dragId === c.id || exporting) return;
        snapshot(); const from = clips.findIndex(x => x.id === dragId), to = clips.findIndex(x => x.id === c.id);
        if (from >= 0 && to >= 0) { const [moved] = clips.splice(from, 1); clips.splice(to, 0, moved); refresh(); } dragId = ''; };
      el('Clips').append(b); start += duration(c);
    }
    el('Seek').max = Math.max(.01, length); el('Empty').hidden = Boolean(clips.length); updateHead();
  }
  function refresh() { fillFields(); renderTimeline(); updateButtons(); sync(true); }
  function addVideo(file) {
    return new Promise(resolve => {
      const url = URL.createObjectURL(file), video = document.createElement('video');
      video.preload = 'auto'; video.playsInline = true; video.src = url;
      video.onloadeddata = () => {
        if (!Number.isFinite(video.duration) || !video.videoWidth) { URL.revokeObjectURL(url); resolve(null); return; }
        const assetId = id(), thumb = document.createElement('canvas'); thumb.width = 120; thumb.height = 68;
        try { thumb.getContext('2d').drawImage(video, 0, 0, 120, 68); } catch {}
        assets.set(assetId, { video, url, file, name: file.name, thumb: thumb.toDataURL('image/jpeg', .65) });
        video.addEventListener('seeked', draw); resolve(assetId);
      };
      video.onerror = () => { URL.revokeObjectURL(url); resolve(null); };
    });
  }
  async function importVideos(files) {
    if (exporting) return;
    const list = [...files].filter(f => f.type.startsWith('video/') || /\.(mp4|webm|mov|m4v|ogv)$/i.test(f.name));
    if (!list.length) { message('Bitte eine Videodatei auswählen.'); return; }
    message('Videos werden vorbereitet …'); const added = [];
    for (const f of list) { const asset = await addVideo(f); if (asset) added.push(asset); }
    if (!added.length) { message('Dieses Videoformat wird vom Browser nicht unterstützt.'); return; }
    pause(); snapshot();
    for (const asset of added) {
      const c = { id: id(), asset, in: 0, out: assets.get(asset).video.duration, speed: 1, filter: 'none',
        bright: 100, contrast: 100, blur: 0, blurWeight: 'gaussian', fade: 0, fadeOut: 0, volume: 100, title: '', position: 'bottom', font: 6 };
      clips.push(c);
    }
    selectClip(clips[clips.length - added.length].id); message(added.length + ' Video(s) importiert.' + (added.length < list.length ? ' Einige Formate wurden übersprungen.' : ''));
  }
  el('Import').onclick = () => el('Files').click();
  el('Files').onchange = e => { importVideos(e.target.files); e.target.value = ''; };
  const editor = view.querySelector('.video-editor');
  editor.addEventListener('dragover', e => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); editor.classList.add('ve-drop'); } });
  editor.addEventListener('dragleave', e => { if (!editor.contains(e.relatedTarget)) editor.classList.remove('ve-drop'); });
  editor.addEventListener('drop', e => { editor.classList.remove('ve-drop'); if (e.dataTransfer.files.length) { e.preventDefault(); importVideos(e.dataTransfer.files); } });
  el('Music').onclick = () => el('AudioFile').click();
  el('AudioFile').onchange = e => {
    const file = e.target.files[0]; e.target.value = ''; if (!file) return;
    audio?.pause(); audio?._veNode?.disconnect(); audio?._veGain?.disconnect();
    if (audioUrl) URL.revokeObjectURL(audioUrl);
    audioFile = file; audioUrl = URL.createObjectURL(file); audio = new Audio(audioUrl); audio.preload = 'auto';
    audio.onerror = () => message('Audiodatei konnte nicht geladen werden.');
    el('AudioName').textContent = file.name; el('AudioTrack').hidden = false; message('Audiospur hinzugefügt.');
  };
  el('RemoveAudio').onclick = () => {
    audio?.pause(); audio?._veNode?.disconnect(); audio?._veGain?.disconnect();
    if (audioUrl) URL.revokeObjectURL(audioUrl); audio = null; audioUrl = ''; audioFile = null; el('AudioTrack').hidden = true;
  };
  el('Play').onclick = () => playing ? pause() : play();
  el('Start').onclick = () => { pause(); seek(0); };
  el('Seek').oninput = e => { const was = playing; seek(e.target.value); if (was) { anchor = performance.now(); anchorPos = position; } };
  el('Ruler').onclick = e => { const r = el('Track').getBoundingClientRect(); seek((e.clientX - r.left) / scale); };
  el('ZoomOut').onclick = () => { timelineZoom = Math.max(.25, timelineZoom / 1.25); renderTimeline(); };
  el('ZoomIn').onclick = () => { timelineZoom = Math.min(8, timelineZoom * 1.25); renderTimeline(); };
  el('ZoomFit').onclick = () => { timelineZoom = 1; renderTimeline(); };
  el('Head').onpointerdown = e => {
    if (!clips.length) return;
    e.preventDefault(); pause(); el('Head').setPointerCapture(e.pointerId);
    const trackRect = el('Track').getBoundingClientRect();
    const move = ev => seek((ev.clientX - trackRect.left) / scale);
    move(e);
    const done = () => { el('Head').removeEventListener('pointermove', move); el('Head').removeEventListener('pointerup', done); el('Head').removeEventListener('pointercancel', done); };
    el('Head').addEventListener('pointermove', move); el('Head').addEventListener('pointerup', done, { once: true }); el('Head').addEventListener('pointercancel', done, { once: true });
  };
  el('Split').onclick = () => {
    const loc = locationAt(position); if (!loc || exporting || loc.local - loc.clip.in < .05 || loc.clip.out - loc.local < .05) { message('Setze den Abspielkopf innerhalb eines Clips.'); return; }
    pause(); snapshot(); const original = loc.clip, right = { ...original, id: id(), in: loc.local };
    original.out = loc.local; clips.splice(loc.index + 1, 0, right); selected = right.id; refresh(); message('Clip geteilt.');
  };
  function move(delta) {
    const i = clips.findIndex(c => c.id === selected), j = i + delta;
    if (i < 0 || j < 0 || j >= clips.length || exporting) return;
    pause(); snapshot(); [clips[i], clips[j]] = [clips[j], clips[i]]; selectClip(selected); message('Reihenfolge geändert.');
  }
  el('Left').onclick = () => move(-1); el('Right').onclick = () => move(1);
  el('Remove').onclick = () => {
    if (!chosen()) return; pause(); snapshot(); const i = clips.findIndex(c => c.id === selected);
    clips.splice(i, 1); selected = clips[Math.min(i, clips.length - 1)]?.id || ''; position = 0; resetTrail(); refresh();
  };
  el('Undo').onclick = () => restore(undo, redo); el('Redo').onclick = () => restore(redo, undo);
  const props = { In: 'in', Out: 'out', Speed: 'speed', Filter: 'filter', Bright: 'bright', Contrast: 'contrast',
    Blur: 'blur', BlurWeight: 'blurWeight', Fade: 'fade', FadeOut: 'fadeOut', Volume: 'volume', Title: 'title', Position: 'position', Font: 'font' };
  for (const [name, prop] of Object.entries(props)) {
    el(name).onchange = e => {
      const c = chosen(); if (!c) return;
      snapshot(); let value = ['filter', 'title', 'position', 'blurWeight'].includes(prop) ? e.target.value : Number(e.target.value);
      const max = assets.get(c.asset).video.duration;
      if (prop === 'in') value = clamp(value || 0, 0, c.out - .05);
      if (prop === 'out') value = clamp(value || max, c.in + .05, max);
      c[prop] = value; previewSelected(); position = clamp(position, 0, total()); resetTrail(); refresh();
    };
    if (['Bright', 'Contrast', 'Blur', 'Volume', 'Font'].includes(name)) el(name).oninput = e => {
      const c = chosen(); if (!c) return;
      previewSelected(); const old = c[prop]; c[prop] = Number(e.target.value); draw(); c[prop] = old;
    };
  }
  el('Ratio').onchange = e => { snapshot(); ratio = e.target.value; resizeCanvas(); draw(); };
  el('Fit').onchange = e => { snapshot(); fit = e.target.value; resetTrail(); draw(); };
  el('MusicVolume').oninput = e => { musicVolume = Number(e.target.value) / 100; if (audio?._veGain) audio._veGain.gain.value = musicVolume; else if (audio) audio.volume = musicVolume; };
  function previewSelected() {
    const loc = locationAt(position);
    if (loc?.clip.id === selected) return;
    const index = clips.findIndex(c => c.id === selected);
    if (index >= 0) { pause(); seek(clips.slice(0, index).reduce((s, c) => s + duration(c), 0)); }
  }
  function projectDB() {
    return new Promise((resolve, reject) => {
      if (!window.indexedDB) { reject(Error('Lokaler Projektspeicher ist nicht verfügbar.')); return; }
      const req = indexedDB.open('vexon-video-studio', 1);
      req.onupgradeneeded = () => req.result.createObjectStore('projects', { keyPath: 'id' });
      req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error);
    });
  }
  async function projectStore(mode, operation) {
    const db = await projectDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('projects', mode), req = operation(tx.objectStore('projects'));
      tx.oncomplete = () => { db.close(); resolve(req.result); };
      tx.onerror = tx.onabort = () => { db.close(); reject(tx.error || req.error); };
    });
  }
  const dialog = el('ProjectDialog');
  el('Save').onclick = () => {
    el('DialogTitle').textContent = 'Projekt sichern'; el('ProjectNameLabel').hidden = false;
    el('ProjectName').value = 'Video ' + new Date().toLocaleDateString();
    el('ProjectList').replaceChildren(); el('ConfirmProject').hidden = false; dialog.showModal();
  };
  el('ConfirmProject').onclick = async () => {
    const name = el('ProjectName').value.trim(); if (!name) { el('ProjectName').focus(); return; }
    el('ConfirmProject').disabled = true;
    try {
      const used = [...new Set(clips.map(c => c.asset))].map(key => ({ key, file: assets.get(key).file }));
      const project = { id: id(), name, saved: Date.now(), clips: structuredClone(clips), assets: used,
        audio: audioFile, ratio, fit, musicVolume };
      await projectStore('readwrite', store => store.put(project));
      dialog.close(); message('Projekt lokal in diesem Browser gesichert.');
    } catch { message('Projekt konnte nicht gesichert werden. Prüfe den freien Browserspeicher.'); dialog.close(); }
    finally { el('ConfirmProject').disabled = false; }
  };
  el('Load').onclick = async () => {
    try {
      const projects = await projectStore('readonly', store => store.getAll());
      el('DialogTitle').textContent = 'Projekte öffnen'; el('ProjectNameLabel').hidden = true;
      el('ConfirmProject').hidden = true; const list = el('ProjectList'); list.replaceChildren();
      if (!projects.length) { const p = document.createElement('p'); p.textContent = 'Noch keine Projekte gesichert.'; list.append(p); }
      for (const project of projects.sort((a, b) => b.saved - a.saved)) {
        const button = document.createElement('button'); button.type = 'button';
        button.textContent = project.name + ' · ' + new Date(project.saved).toLocaleString();
        button.onclick = async () => {
          if (clips.length && !window.confirm('Aktuelle Timeline durch dieses Projekt ersetzen?')) return;
          button.disabled = true;
          try {
            pause(); const mapping = new Map();
            for (const item of project.assets) { const newId = await addVideo(item.file); if (!newId) throw Error(); mapping.set(item.key, newId); }
            clips = project.clips.map(c => ({ ...c, asset: mapping.get(c.asset) }));
            selected = clips[0]?.id || ''; ratio = project.ratio; fit = project.fit; musicVolume = project.musicVolume;
            el('Ratio').value = ratio; el('Fit').value = fit; el('MusicVolume').value = musicVolume * 100;
            el('RemoveAudio').click();
            if (project.audio) {
              audioFile = project.audio; audioUrl = URL.createObjectURL(audioFile); audio = new Audio(audioUrl);
              el('AudioName').textContent = audioFile.name || 'Audiospur'; el('AudioTrack').hidden = false;
            }
            undo.length = redo.length = 0; position = 0; resizeCanvas(); refresh(); dialog.close(); message('Projekt geöffnet.');
          } catch { message('Projekt konnte nicht vollständig geladen werden.'); }
          finally { button.disabled = false; }
        };
        list.append(button);
      }
      dialog.showModal();
    } catch { message('Lokaler Projektspeicher ist nicht verfügbar.'); }
  };
  new ResizeObserver(() => renderTimeline()).observe(el('Scroll'));
  document.addEventListener('keydown', e => {
    if (view.hidden || /INPUT|TEXTAREA|SELECT|BUTTON/.test(document.activeElement?.tagName || '') || exporting) return;
    if (e.code === 'Space') { e.preventDefault(); playing ? pause() : play(); }
    if (e.key.toLowerCase() === 's' && !e.ctrlKey && !e.metaKey) el('Split').click();
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); seek(position + (e.key === 'ArrowRight' ? 1 : -1) * (e.shiftKey ? 5 : .25)); }
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); el('Remove').click(); }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); (e.shiftKey ? el('Redo') : el('Undo')).click(); }
  });
  // MediaRecorder WebM files often omit Duration. Add it for players and re-import.
  async function finalizeWebm(blob, seconds) {
    try {
      const bytes = new Uint8Array(await blob.slice(0, 65536).arrayBuffer());
      function element(offset) {
        let mask = 0x80, idLength = 1;
        while (idLength <= 4 && !(bytes[offset] & mask)) { mask >>= 1; idLength++; }
        if (idLength > 4) return null;
        let tag = 0; for (let i = 0; i < idLength; i++) tag = tag * 256 + bytes[offset + i];
        const sizeOffset = offset + idLength; mask = 0x80; let sizeLength = 1;
        while (sizeLength <= 8 && !(bytes[sizeOffset] & mask)) { mask >>= 1; sizeLength++; }
        if (sizeLength > 8) return null;
        let size = bytes[sizeOffset] & (mask - 1), unknown = size === mask - 1;
        for (let i = 1; i < sizeLength; i++) { size = size * 256 + bytes[sizeOffset + i]; unknown = unknown && bytes[sizeOffset + i] === 255; }
        const start = sizeOffset + sizeLength;
        return { tag, sizeOffset, sizeLength, size, unknown, start, end: unknown ? Infinity : start + size };
      }
      function sizeBytes(size, preferred) {
        let length = preferred;
        while (size > Math.pow(2, 7 * length) - 2 && length < 8) length++;
        const out = new Uint8Array(length);
        for (let i = length - 1; i >= 0; i--) { out[i] = size % 256; size = Math.floor(size / 256); }
        out[0] |= 1 << (8 - length); return out;
      }
      let segment, info;
      for (let p = 0; p < bytes.length;) {
        const e = element(p); if (!e) break;
        if (e.tag === 0x18538067) { segment = e; break; }
        if (!Number.isFinite(e.end) || e.end <= p) break; p = e.end;
      }
      if (!segment) return blob;
      for (let p = segment.start; p < bytes.length;) {
        const e = element(p); if (!e) break;
        if (e.tag === 0x1549a966) { info = e; break; }
        if (!Number.isFinite(e.end) || e.end <= p) break; p = e.end;
      }
      if (!info || info.end > bytes.length) return blob;
      let scale = 1000000, durationElement;
      for (let p = info.start; p < info.end;) {
        const e = element(p); if (!e || !Number.isFinite(e.end) || e.end <= p) break;
        if (e.tag === 0x2ad7b1) { scale = 0; for (let i = e.start; i < e.end; i++) scale = scale * 256 + bytes[i]; }
        if (e.tag === 0x4489) durationElement = e;
        p = e.end;
      }
      const value = seconds * 1e9 / scale;
      if (durationElement && [4, 8].includes(durationElement.size)) {
        const data = new Uint8Array(durationElement.size), view = new DataView(data.buffer);
        if (data.length === 4) view.setFloat32(0, value); else view.setFloat64(0, value);
        return new Blob([blob.slice(0, durationElement.start), data, blob.slice(durationElement.end)], { type: blob.type });
      }
      const duration = new Uint8Array(11); duration.set([0x44, 0x89, 0x88]); new DataView(duration.buffer).setFloat64(3, value);
      const newSize = sizeBytes(info.size + duration.length, info.sizeLength);
      const delta = duration.length + newSize.length - info.sizeLength;
      const prefix = segment.unknown ? blob.slice(0, info.sizeOffset) : new Blob([
        blob.slice(0, segment.sizeOffset), sizeBytes(segment.size + delta, segment.sizeLength),
        blob.slice(segment.start, info.sizeOffset)
      ]);
      return new Blob([prefix, newSize, blob.slice(info.start, info.end), duration, blob.slice(info.end)], { type: blob.type });
    } catch { return blob; }
  }
  el('Export').onclick = () => {
    if (!clips.length || exporting) return;
    if (!window.MediaRecorder || !canvas.captureStream) { message('Dieser Browser unterstützt den Videoexport nicht.'); return; }
    pause(); seek(0); audioGraph();
    const format = el('Format').value;
    const mp4 = ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4'];
    const webm = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
    const candidates = format === 'mp4' ? mp4 : format === 'webm' ? webm : [...mp4, ...webm];
    const mime = candidates.find(t => MediaRecorder.isTypeSupported(t));
    if (!mime) { message('Das gewählte Exportformat wird von diesem Browser nicht unterstützt.'); return; }
    resizeCanvas(Number(el('Resolution').value));
    const stream = canvas.captureStream(Number(el('Fps').value));
    if (streamDest) for (const track of streamDest.stream.getAudioTracks()) stream.addTrack(track);
    try { exporting = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 10000000 }); }
    catch { resizeCanvas(); message('Export konnte nicht gestartet werden.'); return; }
    exportChunks = []; exportCancelled = false;
    exporting.ondataavailable = e => { if (e.data.size) exportChunks.push(e.data); };
    exporting.onerror = () => { exportCancelled = true; message('Beim Export ist ein Fehler aufgetreten.'); };
    exporting.onstop = async () => {
      const cancelled = exportCancelled, type = exporting?.mimeType || mime;
      const length = total();
      stream.getVideoTracks().forEach(t => t.stop()); exporting = null; pause(); resizeCanvas(); seek(0);
      el('Cancel').hidden = true; el('Progress').hidden = true; updateButtons();
      if (cancelled) { message('Export abgebrochen.'); return; }
      let blob = new Blob(exportChunks, { type });
      if (type.includes('webm')) blob = await finalizeWebm(blob, length);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a'); a.href = url; a.download = 'Vexon-Video.' + (type.includes('mp4') ? 'mp4' : 'webm'); a.click();
      setTimeout(() => URL.revokeObjectURL(url), 30000); message('Video exportiert.');
    };
    exporting.start(1000); el('Cancel').hidden = false; el('Progress').hidden = false; el('Progress').value = 0;
    message('Export läuft …'); play(); updateButtons();
    const progress = () => {
      if (!exporting) return;
      el('Progress').value = total() ? position / total() : 0;
      if (exporting.state === 'recording') requestAnimationFrame(progress);
    }; requestAnimationFrame(progress);
  };
  el('Cancel').onclick = () => {
    if (exporting?.state === 'recording') { exportCancelled = true; pause(); exporting.stop(); }
  };
  resizeCanvas(); refresh();
})();
