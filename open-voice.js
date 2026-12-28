// Optional, on-demand Piper speech. The model runs in a browser worker.
(() => {
  let worker = null, pending = false;
  const previousStop = stopSpeaking;
  stopSpeaking = function () {
    if (pending && worker) { worker.terminate(); worker = null; }
    pending = false;
    previousStop();
  };
  const notice = document.createElement('div');
  notice.className = 'voice-notice'; notice.setAttribute('role', 'status'); notice.hidden = true;
  document.body.append(notice);
  let noticeTimer;
  function notify(message) {
    clearTimeout(noticeTimer); notice.textContent = message; notice.hidden = false;
    noticeTimer = setTimeout(() => { notice.hidden = true; }, 7000);
  }
  voiceInfo.textContent = 'Sprachausgabe: Piper JARVIS (englisches Community-Modell, wird beim ersten Vorlesen geladen).';
  const attribution = document.createElement('a');
  attribution.href = 'https://huggingface.co/jgkawell/jarvis';
  attribution.textContent = 'Modell und Lizenz'; attribution.target = '_blank'; attribution.rel = 'noopener noreferrer';
  voiceInfo.after(attribution);
  speakAnswer = function (content, force = false) {
    if (!force && !$('autoSpeak').checked) { resumeListening(); return; }
    const clean = String(content).replace(/```[^]*?```/g, ' Codeblock. ')
      .replace(/`([^`]+)`/g, '$1').replace(/[*#_]/g, '').trim().slice(0, 1200);
    if (!clean) { resumeListening(); return; }
    stopSpeaking();
    const token = speechToken;
    speechPending = true; $('coreState').textContent = 'Sprachausgabe wird vorbereitet';
    const finish = () => {
      if (token !== speechToken) return;
      clearAudio(); speechPending = false; window.coreSpeaking = false;
      $('coreState').textContent = 'Bereit'; resumeListening();
    };
    const started = () => {
      if (token !== speechToken) return;
      window.coreSpeaking = true; $('coreState').textContent = 'Vexon spricht';
    };
    const browserFallback = (selected = false) => {
      if (token !== speechToken) return;
      pending = false; worker?.terminate(); worker = null; clearAudio();
      if (!synth || !window.SpeechSynthesisUtterance) { notify('Sprachausgabe nicht verfügbar.'); finish(); return; }
      if (!selected) notify('Piper nicht verfügbar. Browserstimme wird verwendet.');
      const utter = new SpeechSynthesisUtterance(clean);
      utter.lang = effectiveLanguage(); utter.rate = Number($('voiceRate').value); utter.pitch = Number($('voicePitch').value);
      const voices = synth.getVoices(), base = utter.lang.split('-')[0].toLowerCase();
      const voice = voices.find(v => v.voiceURI === preferredVoice) ||
        voices.find(v => v.lang.toLowerCase().split('-')[0] === base);
      if (voice) utter.voice = voice;
      utter.onstart = started; utter.onend = finish; utter.onerror = finish; synth.speak(utter);
    };
    if (preferredVoice) { browserFallback(true); return; }
    if (!window.Worker) { browserFallback(); return; }
    try {
      if (!worker) worker = new Worker(window.VEXON_VOICE_WORKER_URL || new URL('./jarvis-voice-worker.js', location.href), { type: 'module' });
      pending = true;
      notify('Piper JARVIS wird vorbereitet. Beim ersten Mal lädt das Sprachmodell.');
      worker.onmessage = ({ data }) => {
        if (token !== speechToken || data.id !== token) return;
        pending = false;
        if (data.error || !data.audio) { browserFallback(); return; }
        notice.hidden = true;
        coreAudioUrl = URL.createObjectURL(data.audio); coreAudio = new Audio(coreAudioUrl);
        coreAudio.onplaying = started; coreAudio.onended = finish;
        coreAudio.onerror = () => browserFallback(); coreAudio.play().catch(() => browserFallback());
      };
      worker.onerror = () => browserFallback();
      worker.postMessage({ id: token, text: clean });
    } catch { browserFallback(); }
  };
})();
