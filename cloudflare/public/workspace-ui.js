// Workspace navigation and readable chat formatting.
const shell = document.querySelector('.shell');
const sidebarToggle = $('sidebarToggle');
const sidebar = $('workspaceSidebar');
sidebar.querySelector('header').after($('newChat'));
const coreExpand = document.createElement('button');
coreExpand.type = 'button'; coreExpand.className = 'core-expand';
coreExpand.textContent = 'Steuern'; coreExpand.setAttribute('aria-expanded', 'false');
document.querySelector('#corePanel .core-head').append(coreExpand);
coreExpand.onclick = () => {
  const open = $('corePanel').classList.toggle('core-expanded');
  coreExpand.setAttribute('aria-expanded', String(open));
  coreExpand.textContent = open ? 'Schließen' : 'Steuern';
};
const toolbar = document.createElement('div');
toolbar.className = 'compose-toolbar';
$('prompt').after(toolbar);
for (const id of ['attachText', 'removeText', 'voiceChat', 'sendChat', 'stopChat']) toolbar.append($(id));
const scrim = document.createElement('button');
scrim.className = 'sidebar-scrim';
scrim.type = 'button';
scrim.setAttribute('aria-label', 'Menü schließen');
shell.append(scrim);
function toggleSidebar(open) {
  shell.classList.toggle('sidebar-open', open);
  sidebarToggle.setAttribute('aria-expanded', String(open));
  if (!open && document.activeElement === scrim) sidebarToggle.focus();
}
sidebarToggle.onclick = () => toggleSidebar(!shell.classList.contains('sidebar-open'));
scrim.onclick = () => toggleSidebar(false);
document.addEventListener('keydown', e => { if (e.key === 'Escape') toggleSidebar(false); });
document.querySelector('.workspace-sidebar .top-tabs').addEventListener('click', e => {
  if (e.target.closest('[data-view]')) toggleSidebar(false);
});
$('chatList').addEventListener('click', () => { showView('chatView'); toggleSidebar(false); });
$('newChat').addEventListener('click', () => { showView('chatView'); toggleSidebar(false); });

const iconPaths = {
  chatView: 'M4 5h16v11H9l-5 4V5z',
  studioView: 'M8 7l-5 5 5 5m8-10 5 5-5 5m-3-13-2 16',
  visualView: 'M12 2l9 5v10l-9 5-9-5V7z M3 7l9 5 9-5m-9 5v10',
  agentView: 'M12 3l8 3v6c0 5-4 8-8 9-4-1-8-4-8-9V6z M8 12l3 3 5-6',
  settingsView: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z M12 2v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2M19 5l-2 2M7 17l-2 2',
  desktopView: 'M3 4h18v13H3z M8 21h8m-4-4v4'
};
for (const tab of document.querySelectorAll('.top-tabs [data-view]')) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.classList.add('nav-icon'); svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', iconPaths[tab.dataset.view] || '');
  path.setAttribute('stroke-linecap', 'round'); path.setAttribute('stroke-linejoin', 'round');
  svg.append(path); tab.prepend(svg);
}
const statusChip = document.createElement('span');
statusChip.className = 'workspace-status';
statusChip.textContent = 'Verbindung prüfen';
document.querySelector('.hero').append(statusChip);
fetch(new URL('api/status', location.href)).then(r => r.ok ? r.json() : null).then(s => {
  const ready = s?.service === 'vexon-core';
  statusChip.textContent = ready ? 'Cloud verbunden' : 'Cloud nicht erreichbar';
  statusChip.classList.toggle('online-ready', ready);
  if (!ready) $('modelStatus').textContent = 'Vexon Cloud ist nicht erreichbar. Bitte lade die Seite erneut.';
}).catch(() => {
  statusChip.textContent = 'Cloud nicht erreichbar';
  $('modelStatus').textContent = 'Vexon Cloud ist nicht erreichbar. Bitte prüfe deine Verbindung.';
});
const statusLine = $('modelStatus');
const updateStatusLine = () => statusLine.classList.toggle('status-ready',
  statusLine.textContent.includes('Vexon Cloud verbunden. Keine Besucher-Keys erforderlich.'));
new MutationObserver(updateStatusLine).observe(statusLine, { childList: true, subtree: true, characterData: true });
updateStatusLine();
const baseRenderList = renderList;
renderList = function () {
  baseRenderList();
  if (!chats.length) {
    const empty = document.createElement('p'); empty.className = 'history-empty';
    empty.textContent = 'Noch keine Chats'; $('chatList').append(empty);
  }
};

// Render a small, safe subset of Markdown using text nodes.
function inlineText(parent, text) {
  const parts = String(text).split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  for (const part of parts) {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      const el = document.createElement('strong'); el.textContent = part.slice(2, -2); parent.append(el);
    } else if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      const el = document.createElement('code'); el.textContent = part.slice(1, -1); parent.append(el);
    } else parent.append(document.createTextNode(part));
  }
}
formatText = function (el, text) {
  el.replaceChildren();
  const fence = String.fromCharCode(96).repeat(3);
  const parts = String(text || '').split(fence);
  parts.forEach((part, index) => {
    if (index % 2) {
      const newline = part.indexOf('\n');
      const language = newline >= 0 ? part.slice(0, newline).trim().slice(0, 24) : '';
      const codeText = newline >= 0 ? part.slice(newline + 1).replace(/\n$/, '') : part;
      const block = document.createElement('div'); block.className = 'code-block';
      const head = document.createElement('div'); head.className = 'code-block-head';
      const name = document.createElement('span'); name.textContent = language || 'Code';
      const copy = document.createElement('button'); copy.type = 'button'; copy.textContent = 'Kopieren';
      copy.onclick = async () => {
        try { await navigator.clipboard.writeText(codeText); copy.textContent = 'Kopiert'; }
        catch { copy.textContent = 'Nicht verfügbar'; }
      };
      head.append(name, copy);
      const pre = document.createElement('pre'), code = document.createElement('code');
      code.textContent = codeText; pre.append(code); block.append(head, pre); el.append(block);
      return;
    }
    let list = null;
    for (const line of part.split('\n')) {
      const heading = line.match(/^#{1,4}\s+(.+)$/);
      const bullet = line.match(/^\s*[-*]\s+(.+)$/);
      const numbered = line.match(/^\s*\d+\.\s+(.+)$/);
      if (bullet || numbered) {
        const tag = bullet ? 'UL' : 'OL';
        if (!list || list.tagName !== tag) { list = document.createElement(tag.toLowerCase()); el.append(list); }
        const li = document.createElement('li'); inlineText(li, (bullet || numbered)[1]); list.append(li);
      } else {
        list = null;
        if (!line.trim()) continue;
        const p = document.createElement(heading ? 'h3' : 'p');
        inlineText(p, heading ? heading[1] : line); el.append(p);
      }
    }
  });
};
const baseRenderChat = renderChat;
renderChat = function () {
  baseRenderChat();
  const empty = $('chatLog').querySelector('.chat-empty');
  if (!empty) return;
  const intro = empty.querySelector('p');
  if (intro) intro.textContent = 'Schreibe eine Nachricht oder wähle einen Einstieg.';
  $('chatLog').scrollTop = 0;
  const grid = document.createElement('div'); grid.className = 'suggestion-grid';
  const suggestions = [
    ['Code erklären', 'Verstehe einen Code Schritt für Schritt.', 'Erkläre mir diesen Code Schritt für Schritt.'],
    ['Projekt planen', 'Strukturiere eine neue Anwendung.', 'Hilf mir, eine neue Anwendung zu planen.'],
    ['Code schreiben', 'Erstelle einen ersten Entwurf.', 'Hilf mir beim Schreiben einer Funktion.'],
    ['Ideen sammeln', 'Entwickle Vorschläge für ein Projekt.', 'Sammle mit mir Ideen für ein Programmierprojekt.']
  ];
  for (const [title, detail, prompt] of suggestions) {
    const b = document.createElement('button'); b.type = 'button';
    const paths = {
      'Code erklären': 'M8 5H5v14h3m8-14h3v14h-3M10 15l4-6',
      'Projekt planen': 'M4 5h16v4H4z M4 12h7v7H4z M14 12h6m-6 4h6',
      'Code schreiben': 'M8 7l-5 5 5 5m8-10 5 5-5 5m-3-13-2 16',
      'Ideen sammeln': 'M9 18h6m-5 3h4M8 14a7 7 0 1 1 8 0l-1 2H9z'
    };
    const ns = 'http://www.w3.org/2000/svg', icon = document.createElementNS(ns, 'svg');
    icon.classList.add('suggestion-icon'); icon.setAttribute('viewBox', '0 0 24 24'); icon.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS(ns, 'path'); path.setAttribute('d', paths[title]); icon.append(path);
    const label = document.createElement('span'); label.textContent = title;
    const small = document.createElement('small'); small.textContent = detail;
    b.append(icon, label, small);
    b.onclick = () => { $('prompt').value = prompt; updateButtons(); $('prompt').focus(); };
    grid.append(b);
  }
  empty.append(grid);
};
renderChat();

// Code Studio keeps independent drafts for each language.
const editor = $('codeEditor'), language = $('editorLanguage');
const draftKey = 'vexon-editor-v1';
let drafts = {};
try { drafts = JSON.parse(localStorage.getItem(draftKey) || '{}') || {}; } catch {}
function saveDraft() {
  drafts[language.value] = editor.value;
  try { localStorage.setItem(draftKey, JSON.stringify(drafts)); } catch {}
}
editor.value = String(drafts[language.value] || '');
editor.oninput = saveDraft;
let currentLanguage = language.value;
language.onchange = () => {
  drafts[currentLanguage] = editor.value;
  currentLanguage = language.value;
  editor.value = String(drafts[currentLanguage] || '');
};
function selectStudio(gradient) {
  $('editorFields').hidden = gradient; $('gradientStudio').hidden = !gradient;
  $('editorTab').setAttribute('aria-pressed', String(!gradient));
  $('gradientTab').setAttribute('aria-pressed', String(gradient));
  $('codeWorkspace').querySelector('h2').textContent = gradient ? 'Gradientenstudio' : 'Code-Editor';
}
$('editorTab').onclick = () => selectStudio(false);
$('gradientTab').onclick = () => selectStudio(true);
$('copyCode').onclick = async () => {
  try { await navigator.clipboard.writeText(editor.value); $('editorStatus').textContent = 'Code kopiert.'; }
  catch { $('editorStatus').textContent = 'Kopieren nicht verfügbar.'; }
};
$('saveCode').onclick = () => {
  const url = URL.createObjectURL(new Blob([editor.value], { type: 'text/plain;charset=utf-8' }));
  const a = document.createElement('a'); a.href = url; a.download = 'vexon-draft.' + language.value; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};
$('discussCode').onclick = () => {
  if (!editor.value.trim()) { $('editorStatus').textContent = 'Bitte zuerst Code eingeben.'; return; }
  const fence = String.fromCharCode(96).repeat(3);
  const prompt = 'Erkläre diesen Code und schlage Verbesserungen vor.\n\n' + fence + language.value + '\n' + editor.value + '\n' + fence;
  if (prompt.length > 6000) { $('editorStatus').textContent = 'Für den Chat bitte auf höchstens 6000 Zeichen kürzen.'; return; }
  showView('chatView'); $('prompt').value = prompt; updateButtons(); $('prompt').focus();
};
