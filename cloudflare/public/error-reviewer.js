// Local application error notes and common runtime-error explanations.
(() => {
  const nav = document.querySelector('.top-tabs');
  const tab = document.createElement('button');
  tab.type = 'button'; tab.setAttribute('role', 'tab');
  tab.dataset.view = 'errorView'; tab.setAttribute('aria-controls', 'errorView');
  tab.setAttribute('aria-selected', 'false'); tab.textContent = 'Error Reviewer';
  nav.append(tab);
  const view = document.createElement('section');
  view.id = 'errorView'; view.className = 'panel extra-panel error-reviewer'; view.hidden = true;
  view.innerHTML = `
    <div class="panel-title">Werkzeuge</div><h2>Error Reviewer</h2>
    <p>Fehlermeldungen erklären und auftretende Laufzeitfehler dieser Sitzung ansehen.</p>
    <label for="errorInput">Fehlermeldung</label>
    <textarea id="errorInput" rows="4" placeholder="Fehlermeldung einfügen, z. B. Cannot find module …"></textarea>
    <div class="actions"><button id="reviewError" class="primary" type="button">Fehler prüfen</button></div>
    <div id="reviewResult" class="review-result" role="status" hidden></div>
    <div class="review-heading"><h3>Sitzungsfehler</h3><button id="clearErrors" type="button">Leeren</button></div>
    <div id="errorList" aria-live="polite"></div>`;
  document.querySelector('main.core-workspace').append(view);
  tabIds.push('errorView'); tabs.push(tab);
  tab.onclick = () => { showView('errorView'); document.querySelector('.shell').classList.remove('sidebar-open'); };
  const input = $('errorInput'), result = $('reviewResult'), list = $('errorList');
  const entries = [];
  function explain(message) {
    const rules = [
      [/MODULE_NOT_FOUND|Cannot find module|Module not found/i, 'Ein Modul oder eine Datei wurde nicht gefunden.', 'Prüfe den Dateinamen, den Pfad und ob die benötigte Abhängigkeit installiert ist. Starte die Anwendung aus dem Projektordner.'],
      [/SyntaxError|unexpected token|invalid syntax|expected .*found/i, 'Der Code enthält wahrscheinlich einen Syntaxfehler.', 'Prüfe die angegebene Zeile und die Zeile davor auf Klammern, Anführungszeichen und Trennzeichen.'],
      [/ReferenceError|is not defined|NameError/i, 'Ein Name ist an dieser Stelle nicht definiert.', 'Prüfe die Schreibweise und ob die Variable vor ihrer Verwendung im richtigen Gültigkeitsbereich definiert wird.'],
      [/TypeError|Cannot read propert|is not a function/i, 'Ein Wert hat vermutlich einen anderen Typ als erwartet.', 'Prüfe den Wert direkt vor der betroffenen Zeile und ob er null oder undefined sein kann.'],
      [/fetch|networkerror|failed to fetch|network request failed/i, 'Eine Anfrage konnte nicht abgeschlossen werden.', 'Prüfe deine Internetverbindung und versuche die Aktion erneut.'],
      [/NotAllowedError|permission denied/i, 'Die angeforderte Aktion wurde nicht erlaubt.', 'Prüfe, ob du die benötigte Berechtigung erteilt hast, und starte die Aktion erneut.'],
      [/timeout|timed out/i, 'Die Aktion hat zu lange gedauert.', 'Versuche es erneut und prüfe, ob der betreffende Dienst erreichbar ist.']
    ];
    const match = rules.find(([pattern]) => pattern.test(message));
    return match ? [match[1], match[2]] : ['Die Ursache ist aus dieser Meldung allein nicht eindeutig.', 'Ergänze die betroffene Zeile, die verwendete Sprache und was du unmittelbar davor gemacht hast.'];
  }
  function review(message) {
    const [cause, next] = explain(message);
    result.replaceChildren();
    const title = document.createElement('strong'); title.textContent = cause;
    const detail = document.createElement('p'); detail.textContent = next;
    result.append(title, detail); result.hidden = false;
  }
  function render() {
    list.replaceChildren();
    if (!entries.length) { const p = document.createElement('p'); p.textContent = 'Keine Fehler in dieser Sitzung erfasst.'; list.append(p); }
    for (const entry of entries) {
      const row = document.createElement('div'); row.className = 'review-entry';
      const text = document.createElement('span'); text.textContent = entry;
      const button = document.createElement('button'); button.type = 'button'; button.textContent = 'Erklären';
      button.onclick = () => { input.value = entry; review(entry); };
      row.append(text, button); list.append(row);
    }
  }
  function record(message) {
    const text = String(message || 'Unbekannter Laufzeitfehler').slice(0, 1000);
    entries.unshift(text); if (entries.length > 30) entries.pop(); render();
  }
  window.addEventListener('error', event => { if (event instanceof ErrorEvent) record(event.message); });
  window.addEventListener('unhandledrejection', event => record(event.reason?.message || String(event.reason)));
  $('reviewError').onclick = () => {
    if (!input.value.trim()) { input.focus(); return; }
    review(input.value);
  };
  $('clearErrors').onclick = () => { entries.length = 0; render(); };
  render();
})();
