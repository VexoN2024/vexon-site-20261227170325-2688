// History tools, answer actions and live workspace status.
const searchBox = document.createElement('input');
searchBox.type = 'search'; searchBox.id = 'historySearch';
searchBox.placeholder = 'Chats suchen …'; searchBox.setAttribute('aria-label', 'Chatverlauf durchsuchen');
const historyTitle = document.querySelector('.workspace-sidebar .chat-side .panel-title');
historyTitle.after(searchBox);
const historyCount = document.createElement('span');
historyCount.className = 'history-count'; historyCount.setAttribute('role', 'status');
searchBox.after(historyCount);
searchBox.oninput = () => renderList();

function chatTime(c) {
  const parsed = Number.parseInt(String(c.id).split('-')[0], 36);
  return Number(c.updatedAt) || (Number.isFinite(parsed) ? parsed : 0);
}
const originalPersist = persist;
persist = function () {
  if (current()) current().updatedAt = Date.now();
  originalPersist();
};
function saveHistoryMetadata() {
  try { localStorage.setItem(CHAT_KEY, JSON.stringify(chats.slice(0, 30))); }
  catch { $('modelStatus').textContent = 'Der Verlauf konnte nicht lokal gespeichert werden.'; }
}
renderList = function () {
  const list = $('chatList'), query = searchBox.value.trim().toLocaleLowerCase();
  list.replaceChildren();
  const matches = chats.filter(c => !query || [c.title, ...c.messages.map(m => m.content)]
    .some(t => String(t || '').toLocaleLowerCase().includes(query)));
  matches.sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) || chatTime(b) - chatTime(a));
  historyCount.textContent = query ? matches.length + ' Treffer' : '';
  historyCount.hidden = !query;
  if (!matches.length) {
    const empty = document.createElement('p'); empty.className = 'history-empty';
    empty.textContent = query ? 'Keine passenden Chats' : 'Noch keine Chats'; list.append(empty);
  }
  let group = '';
  for (const c of matches) {
    const next = c.pinned ? 'Angeheftet' : 'Verlauf';
    if (group !== next) {
      group = next; const heading = document.createElement('span');
      heading.className = 'history-group'; heading.textContent = group; list.append(heading);
    }
    const button = document.createElement('button'); button.type = 'button';
    button.textContent = c.title || 'Neuer Chat'; button.title = button.textContent;
    button.disabled = generating; button.setAttribute('aria-current', String(c.id === active));
    button.onclick = () => {
      if (generating) return;
      active = c.id; renderChat(); renderList();
    };
    list.append(button);
  }
  $('newChat').disabled = generating; $('deleteChat').disabled = generating || !current();
  updateChatMenu();
};

const menu = document.createElement('details'); menu.className = 'chat-menu';
const summary = document.createElement('summary'); summary.textContent = 'Chat-Aktionen';
menu.append(summary);
const menuItems = document.createElement('div'); menuItems.className = 'chat-menu-items'; menu.append(menuItems);
function menuButton(label, action) {
  const b = document.createElement('button'); b.type = 'button'; b.textContent = label;
  b.onclick = () => { menu.open = false; action(); }; menuItems.append(b); return b;
}
const renameAction = menuButton('Umbenennen', () => {
  const c = current(); if (!c) return;
  $('renameValue').value = c.title || ''; renameDialog.showModal(); $('renameValue').select();
});
const pinAction = menuButton('Anheften', () => {
  const c = current(); if (!c) return;
  c.pinned = !c.pinned; saveHistoryMetadata(); renderList();
});
const exportAction = menuButton('Als Markdown speichern', () => {
  const c = current(); if (!c) return;
  const body = '# ' + (c.title || 'Vexon Chat') + '\n\n' +
    c.messages.map(m => '## ' + (m.role === 'user' ? 'Du' : 'Vexon') + '\n\n' + m.content).join('\n\n');
  const url = URL.createObjectURL(new Blob([body], { type: 'text/markdown;charset=utf-8' }));
  const a = document.createElement('a'); a.href = url; a.download = 'vexon-chat.md'; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});
const deleteAction = menuButton('Chat löschen', () => $('deleteChat').click());
document.querySelector('.chat-top').append(menu);
function updateChatMenu() {
  const c = current(), disabled = !c || generating;
  for (const b of [renameAction, pinAction, exportAction, deleteAction]) b.disabled = disabled;
  pinAction.textContent = c?.pinned ? 'Anheftung lösen' : 'Anheften';
  if (disabled) menu.open = false;
}

const renameDialog = document.createElement('dialog'); renameDialog.className = 'workspace-dialog';
const form = document.createElement('form');
const heading = document.createElement('h2'); heading.textContent = 'Chat umbenennen';
const label = document.createElement('label'); label.htmlFor = 'renameValue'; label.textContent = 'Name';
const input = document.createElement('input'); input.id = 'renameValue'; input.maxLength = 70; input.required = true;
const dialogActions = document.createElement('div'); dialogActions.className = 'dialog-actions';
const cancel = document.createElement('button'); cancel.type = 'button'; cancel.textContent = 'Abbrechen';
cancel.onclick = () => renameDialog.close();
const save = document.createElement('button'); save.type = 'submit'; save.className = 'primary'; save.textContent = 'Speichern';
dialogActions.append(cancel, save); form.append(heading, label, input, dialogActions);
renameDialog.append(form); document.body.append(renameDialog);
form.onsubmit = e => {
  e.preventDefault(); const title = input.value.trim(), c = current();
  if (!title || !c) return;
  c.title = title; saveHistoryMetadata(); renderList(); renameDialog.close();
};

const originalMessageNode = messageNode;
messageNode = function (message) {
  const box = originalMessageNode(message);
  if (message.role !== 'assistant' || !message.content) return box;
  const actions = document.createElement('div'); actions.className = 'message-actions';
  const copy = box.querySelector(':scope > button'); if (copy) actions.append(copy);
  const read = document.createElement('button'); read.type = 'button'; read.textContent = 'Vorlesen';
  read.onclick = () => speakAnswer(message.content, true); actions.append(read);
  const c = current();
  if (c?.messages.at(-1) === message && c.messages.at(-2)?.role === 'user') {
    const retry = document.createElement('button'); retry.type = 'button'; retry.textContent = 'Neu generieren';
    retry.onclick = async () => {
      if (generating || current() !== c) return;
      const previous = c.messages.slice(), user = previous.at(-2), draft = $('prompt').value;
      c.messages.splice(-2); $('prompt').value = user.content;
      await originalSendChat();
      if (c.messages.length < previous.length) c.messages = previous;
      $('prompt').value = draft; persist(); renderChat(); updateButtons();
    };
    actions.append(retry);
  }
  box.append(actions); return box;
};

const baseUpdateButtons = updateButtons;
updateButtons = function () {
  baseUpdateButtons();
  $('sendChat').textContent = generating ? 'Wird erstellt …' : 'Senden ↑';
  $('chatView').classList.toggle('is-generating', generating);
  updateChatMenu();
  updateCoreTelemetry();
  updateCounter();
};
const composerInput = $('prompt');
const counter = document.createElement('span'); counter.className = 'input-counter'; counter.hidden = true;
document.querySelector('.compose-toolbar').append(counter);
function updateCounter() {
  counter.hidden = composerInput.value.length < 4500;
  counter.textContent = composerInput.value.length + ' / 6000';
}
composerInput.addEventListener('input', updateCounter);
document.addEventListener('keydown', e => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault(); toggleSidebar(true); searchBox.focus();
  }
  if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'o') {
    e.preventDefault(); if (!generating) $('newChat').click();
  }
});

const coreHead = document.querySelector('#corePanel .core-head span');
const telemetry = document.createElement('div'); telemetry.className = 'core-telemetry';
telemetry.innerHTML = '<div><span>Modell</span><strong id="coreModel">GPT-OSS 20B</strong></div>' +
  '<div><span>Sprache</span><strong id="coreLanguage"></strong></div>' +
  '<div><span>Stimme</span><strong id="coreVoice">Browser</strong></div>';
$('corePanel').append(telemetry);
function updateCoreTelemetry() {
  const mode = generating ? 'thinking' : voiceActive ? 'listening' : window.coreSpeaking ? 'speaking' : 'ready';
  window.vexonCoreMode = mode;
  $('corePanel').dataset.mode = mode;
  coreHead.textContent = ({ thinking: 'Denkt', listening: 'Hört zu', speaking: 'Spricht', ready: 'Bereit' })[mode];
  $('coreLanguage').textContent = effectiveLanguage();
}
new MutationObserver(updateCoreTelemetry).observe($('coreState'), { childList: true, subtree: true, characterData: true });
$('voiceLanguage').addEventListener('change', updateCoreTelemetry);
fetch(new URL('api/status', location.href)).then(r => r.ok ? r.json() : null).then(s => {
  if (!s) return;
  $('coreVoice').textContent = s.elevenLabs ? 'ElevenLabs' : 'Browser';
  if (s.model) $('coreModel').textContent = s.model.includes('gpt-oss-20b') ? 'GPT-OSS 20B' : s.model;
}).catch(() => {});

const previousInlineText = inlineText;
inlineText = function (parent, text) {
  const tokens = String(text).split(/(\[[^\]]+\]\(https?:\/\/[^\s)]+\))/g);
  for (const token of tokens) {
    const link = token.match(/^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/);
    if (!link) { previousInlineText(parent, token); continue; }
    try {
      const url = new URL(link[2]);
      if (!['http:', 'https:'].includes(url.protocol)) throw Error('Unsupported link');
      const a = document.createElement('a'); a.href = url.href; a.textContent = link[1];
      a.target = '_blank'; a.rel = 'noopener noreferrer'; parent.append(a);
    } catch { parent.append(document.createTextNode(token)); }
  }
};
const previousFormatText = formatText;
formatText = function (el, text) {
  el.replaceChildren();
  const fence = String.fromCharCode(96).repeat(3), parts = String(text || '').split(fence);
  function appendPrevious(value) {
    if (!value) return;
    const holder = document.createElement('div'); previousFormatText(holder, value);
    el.append(...holder.childNodes);
  }
  const cells = line => line.trim().replace(/^\||\|$/g, '').split('|').map(s => s.trim());
  for (let partIndex = 0; partIndex < parts.length; partIndex++) {
    const part = parts[partIndex];
    if (partIndex % 2) { appendPrevious(fence + part + fence); continue; }
    const lines = part.split('\n'); let pending = [];
    const flush = () => { appendPrevious(pending.join('\n')); pending = []; };
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].includes('|') && i + 1 < lines.length &&
          /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?\s*$/.test(lines[i + 1])) {
        flush();
        const headers = cells(lines[i]); i++;
        const table = document.createElement('table'), thead = document.createElement('thead');
        const head = document.createElement('tr');
        for (const value of headers) { const th = document.createElement('th'); inlineText(th, value); head.append(th); }
        thead.append(head); table.append(thead);
        const tbody = document.createElement('tbody');
        while (i + 1 < lines.length && lines[i + 1].includes('|') && lines[i + 1].trim()) {
          const row = document.createElement('tr');
          for (const value of cells(lines[++i])) { const td = document.createElement('td'); inlineText(td, value); row.append(td); }
          tbody.append(row);
        }
        table.append(tbody); const wrap = document.createElement('div'); wrap.className = 'table-wrap';
        wrap.append(table); el.append(wrap);
      } else if (/^\s*>\s?/.test(lines[i])) {
        flush(); const quote = document.createElement('blockquote');
        inlineText(quote, lines[i].replace(/^\s*>\s?/, '')); el.append(quote);
      } else pending.push(lines[i]);
    }
    flush();
  }
};
renderList(); renderChat(); updateButtons(); updateCounter(); updateCoreTelemetry();
