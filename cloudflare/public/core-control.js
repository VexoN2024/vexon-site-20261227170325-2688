// Optional hands-free conversation and commands for the Vexon workspace.
let handsFree = false, speechPending = false, elevenAvailable = false;
let coreAudio = null, coreAudioUrl = '', coreRequest = null, listenTimer = null;
const originalStopSpeaking = stopSpeaking;
const originalSendChat = sendChat;

const voiceMode = document.createElement('button');
voiceMode.type = 'button';
voiceMode.textContent = 'Freihändig: aus';
voiceMode.setAttribute('aria-pressed', 'false');
$('coreListen').parentElement.append(voiceMode);
const commandHelp = document.createElement('p');
commandHelp.className = 'chat-hint';
commandHelp.textContent = 'Sprachbefehle: „Öffne Einstellungen“, „Öffne Agent“, „Öffne Code Studio“, „Öffne Chat“, „Pausiere Animation“, „Neuer Chat“.';
$('corePanel').append(commandHelp);
const voiceInfo = document.createElement('p');
voiceInfo.className = 'chat-hint';
voiceInfo.textContent = 'Sprachausgabe: Browserstimme';
$('settingsView').append(voiceInfo);
$('agentOpenChat').onclick = () => showView('chatView');
let textAttachment = null;
function removeAttachment() {
  textAttachment = null;
  $('textFile').value = '';
  $('removeText').hidden = true;
  $('attachmentStatus').textContent = 'Anhänge werden beim Senden an Vexon Cloud übertragen und im Chatverlauf gespeichert.';
}
$('attachText').onclick = () => $('textFile').click();
$('removeText').onclick = removeAttachment;
$('textFile').onchange = async () => {
  const file = $('textFile').files?.[0];
  if (!file) return;
  if (file.size > 1000000) { removeAttachment(); $('attachmentStatus').textContent = 'Bitte eine Textdatei bis 1 MB wählen.'; return; }
  try {
    const text = await file.text();
    textAttachment = { name: file.name, text: text.slice(0, 4500) };
    $('removeText').hidden = false;
    $('attachmentStatus').textContent = file.name + ' · ' + textAttachment.text.length +
      ' Zeichen ausgewählt. Übertragung beim Senden, Speicherung im Chatverlauf.';
  } catch {
    removeAttachment(); $('attachmentStatus').textContent = 'Datei konnte nicht gelesen werden.';
  }
};
fetch(new URL('api/status', location.href)).then(r => r.ok ? r.json() : null).then(s => {
  elevenAvailable = Boolean(s?.elevenLabs);
  voiceInfo.textContent = elevenAvailable ? 'Sprachausgabe: ElevenLabs' : 'Sprachausgabe: Browserstimme. ElevenLabs ist noch nicht verbunden.';
}).catch(() => {});

function setHandsFree(enabled) {
  handsFree = enabled;
  clearTimeout(listenTimer);
  voiceMode.textContent = 'Freihändig: ' + (enabled ? 'an' : 'aus');
  voiceMode.setAttribute('aria-pressed', String(enabled));
}
function resumeListening() {
  clearTimeout(listenTimer);
  if (!handsFree || generating || speechPending || voiceActive || recognition) return;
  listenTimer = setTimeout(() => {
    if (handsFree && !generating && !speechPending && !voiceActive && !recognition) $('voiceChat').click();
  }, 650);
}
function clearAudio() {
  coreRequest?.abort(); coreRequest = null;
  if (coreAudio) { coreAudio.onended = null; coreAudio.onerror = null; coreAudio.pause(); coreAudio = null; }
  if (coreAudioUrl) { URL.revokeObjectURL(coreAudioUrl); coreAudioUrl = ''; }
}
stopSpeaking = function () {
  clearAudio();
  speechPending = false;
  originalStopSpeaking();
};

speakAnswer = function (content, force = false) {
  if (!force && !$('autoSpeak').checked && !handsFree) { resumeListening(); return; }
  const clean = String(content).replace(/```[^]*?```/g, ' Codeblock. ')
    .replace(/`([^`]+)`/g, '$1').replace(/[*#_]/g, '').trim();
  if (!clean) { resumeListening(); return; }
  stopSpeaking();
  const token = speechToken;
  speechPending = true;
  $('coreState').textContent = 'Sprachausgabe wird vorbereitet';
  const finish = () => {
    if (token !== speechToken) return;
    clearAudio(); speechPending = false; window.coreSpeaking = false;
    $('coreState').textContent = 'Bereit'; resumeListening();
  };
  const started = () => {
    if (token !== speechToken) return;
    window.coreSpeaking = true; $('coreState').textContent = 'Vexon spricht';
  };
  const browserVoice = () => {
    if (token !== speechToken) return;
    if (!synth || !window.SpeechSynthesisUtterance) { finish(); return; }
    const utter = new SpeechSynthesisUtterance(clean.slice(0, 4000));
    utter.lang = effectiveLanguage();
    utter.rate = Number($('voiceRate').value); utter.pitch = Number($('voicePitch').value);
    const voices = synth.getVoices(), base = utter.lang.split('-')[0].toLowerCase();
    const voice = voices.find(v => v.voiceURI === preferredVoice) ||
      voices.find(v => v.lang.toLowerCase() === utter.lang.toLowerCase()) ||
      voices.find(v => v.lang.toLowerCase().split('-')[0] === base);
    if (voice) utter.voice = voice;
    utter.onstart = started; utter.onend = finish; utter.onerror = finish; synth.speak(utter);
  };
  if (!elevenAvailable) { browserVoice(); return; }
  coreRequest = new AbortController();
  fetch(new URL('api/speech', location.href), {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: clean.slice(0, 1200) }), signal: coreRequest.signal
  }).then(r => {
    if (!r.ok) throw Error('ElevenLabs unavailable');
    return r.blob();
  }).then(blob => {
    if (token !== speechToken) return;
    coreAudioUrl = URL.createObjectURL(blob);
    coreAudio = new Audio(coreAudioUrl);
    coreAudio.onplaying = started; coreAudio.onended = finish;
    coreAudio.onerror = () => { clearAudio(); browserVoice(); };
    return coreAudio.play();
  }).catch(() => {
    if (token !== speechToken) return;
    clearAudio();
    $('coreState').textContent = 'ElevenLabs nicht verfügbar, Browserstimme aktiv';
    browserVoice();
  });
};

function workspaceCommand(text) {
  const t = text.toLowerCase().trim().replace(/[.!?]+$/, '').replace(/^vexon[, ]+/, '');
  const views = [
    [/^(öffne|zeige|wechsel zu) (die )?einstellungen$/, 'settingsView', 'Einstellungen geöffnet.'],
    [/^(öffne|zeige|wechsel zu) (den )?(ai )?chat$/, 'chatView', 'Chat geöffnet.'],
    [/^(öffne|zeige|wechsel zu) (das )?code studio$/, 'studioView', 'Code Studio geöffnet.'],
    [/^(öffne|zeige|wechsel zu) (den )?visual core$/, 'visualView', 'Visual Core geöffnet.'],
    [/^(öffne|zeige|wechsel zu) (den )?agent$/, 'agentView', 'Agent-Leitlinien geöffnet.'],
    [/^(open|show) settings$/, 'settingsView', 'Settings opened.'],
    [/^(open|show) (the )?chat$/, 'chatView', 'Chat opened.'],
    [/^(open|show) code studio$/, 'studioView', 'Code Studio opened.'],
    [/^(open|show) (the )?agent$/, 'agentView', 'Agent guidelines opened.']
  ];
  for (const [pattern, view, reply] of views) if (pattern.test(t)) { showView(view); return reply; }
  if (/^(pausiere|stoppe) (die )?animation$/.test(t)) {
    if (playing) $('motion').click(); return 'Animation pausiert.';
  }
  if (/^(starte|fortsetzen) (die )?animation$/.test(t)) {
    if (!playing) $('motion').click(); return 'Animation gestartet.';
  }
  if (/^(neuer chat|erstelle einen neuen chat|new chat)$/.test(t)) {
    if (!generating) { $('newChat').click(); showView('chatView'); return 'Neuer Chat erstellt.'; }
  }
  return null;
}
sendChat = async function () {
  const value = $('prompt').value.trim();
  if (!value || generating) return;
  if (textAttachment) {
    const full = value + '\n\nAnhang ' + textAttachment.name + ':\n' + textAttachment.text;
    if (full.length > 6000) {
      $('attachmentStatus').textContent = 'Nachricht und Anhang dürfen zusammen höchstens 6000 Zeichen haben.';
      return;
    }
    if (!apiKey && !cloudReady) return;
    $('prompt').value = full;
    removeAttachment();
    await originalSendChat();
    resumeListening();
    return;
  }
  const reply = workspaceCommand(value);
  if (reply) {
    $('prompt').value = ''; updateButtons();
    $('coreState').textContent = reply; speakAnswer(reply); return;
  }
  await originalSendChat();
  resumeListening();
};
const originalVoiceClick = $('voiceChat').onclick;
$('voiceChat').onclick = () => {
  originalVoiceClick();
  const r = recognition;
  if (!r || r.__coreWrapped) return;
  r.__coreWrapped = true;
  const end = r.onend, error = r.onerror;
  r.onerror = e => {
    error?.(e);
    if (e.error !== 'no-speech') setHandsFree(false);
  };
  r.onend = e => { end?.(e); resumeListening(); };
};
voiceMode.onclick = () => {
  setHandsFree(!handsFree);
  if (handsFree) {
    if (!SpeechRecognition || (!apiKey && !cloudReady)) {
      setHandsFree(false); $('coreState').textContent = 'Spracheingabe oder Cloud nicht verfügbar'; return;
    }
    stopSpeaking(); $('voiceChat').click();
  } else if (recognition) recognition.abort();
};
$('coreStop').onclick = () => {
  setHandsFree(false); stopSpeaking(); recognition?.abort(); controller?.abort();
};
$('stopVoice').onclick = () => { setHandsFree(false); stopSpeaking(); };
