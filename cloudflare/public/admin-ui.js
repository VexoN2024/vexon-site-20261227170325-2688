(() => {
  if (!document.getElementById('adminRoot')) return;
  const api = path => new URL(path, window.VEXON_API_BASE || location.origin + '/');
  const root = document.getElementById('adminRoot') || document.createElement('main');
  root.className = 'auth-gate';
  root.innerHTML = '<section class="auth-card" aria-labelledby="adminTitle"><div class="auth-brand"><span class="auth-mark">V</span><span>VEXON <small>ADMIN ACCESS</small></span></div><p class="auth-eyebrow">PRIVATER BEREICH</p><h1 id="adminTitle">Admin anmelden</h1><p class="auth-intro" id="adminIntro">E-Mail, Passwort und Authenticator-Code eingeben.</p><form class="auth-form" id="adminForm"><label for="adminEmail">Admin-E-Mail</label><input id="adminEmail" type="email" autocomplete="username" maxlength="254" required><label for="adminPassword">Admin-Passwort</label><input id="adminPassword" type="password" autocomplete="current-password" required><div id="adminCodeField"><label for="adminCode">6-stelliger Authenticator-Code</label><input id="adminCode" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="000000"></div><button class="auth-button" id="adminSubmit" type="submit">Anmelden</button></form><section id="adminSetup" hidden><p>In Authy „Konto hinzufügen“ wählen, den Schlüssel manuell eingeben und VGPT Admin nennen. Authy zeigt danach den 6-stelligen Code.</p><div class="auth-secret"><code id="adminSecret"></code><button id="adminCopy" type="button">Kopieren</button></div><label for="adminSetupCode">Aktueller 6-stelliger Code aus Authy</label><input id="adminSetupCode" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="000000"><button class="auth-button" id="adminVerify" type="button">2FA aktivieren</button></section><p id="adminStatus" class="auth-status" role="status" aria-live="polite"></p><p class="auth-footnote">Admin-Sitzung läuft nach Inaktivität ab.</p></section>';
  if (!root.isConnected) document.body.append(root);
  const $ = id => document.getElementById(id);
  let setupMode = false;
  let passwordForSetup = '';
  const say = (text, kind = '') => { $('adminStatus').textContent = text; $('adminStatus').dataset.kind = kind; };
  const showAdmin = () => {
    root.innerHTML = '<section class="auth-card"><div class="auth-brand"><span class="auth-mark">V</span><span>VEXON <small>ADMIN ACCESS</small></span></div><p class="auth-eyebrow">SITZUNG AKTIV</p><h1>Admin-Zugang aktiv</h1><p class="auth-intro">Du bist im geschützten Admin-Bereich angemeldet.</p><button class="auth-secondary" id="adminLogout" type="button">Abmelden</button><p class="auth-footnote">Verwaltungsfunktionen können hier ergänzt werden.</p></section>';
    $('adminLogout').onclick = async () => { await fetch(api('api/auth/admin/logout'), { method: 'POST', credentials: 'same-origin' }).catch(() => {}); location.reload(); };
  };
  async function init() {
    try {
      const config = await fetch(api('api/auth/admin/config'), { cache: 'no-store', credentials: 'same-origin' }).then(r => r.json());
      if (!config.enabled) { say('Admin-Login ist serverseitig noch nicht konfiguriert.', 'error'); $('adminSubmit').disabled = true; return; }
      const me = await fetch(api('api/auth/admin/me'), { cache: 'no-store', credentials: 'same-origin' });
      if (me.ok) { showAdmin(); return; }
      if (!config.totpReady) {
        $('adminIntro').textContent = 'Beim ersten Zugang wird dein Authenticator verbunden.';
        $('adminCodeField').hidden = true;
        $('adminSubmit').textContent = '2FA einrichten';
        setupMode = true;
      } else $('adminCodeField').hidden = false;
    } catch { say('Admin-Dienst nicht erreichbar.', 'error'); $('adminSubmit').disabled = true; }
  }
  $('adminForm').onsubmit = async event => {
    event.preventDefault();
    const password = $('adminPassword').value;
    $('adminSubmit').disabled = true;
    try {
      if (setupMode) {
        passwordForSetup = password;
        const response = await fetch(api('api/auth/admin/setup'), { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: $('adminEmail').value.trim().toLowerCase(), password }) });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || '2FA konnte nicht eingerichtet werden.');
        $('adminForm').hidden = true;
        $('adminSetup').hidden = false;
        $('adminSecret').textContent = result.totpSecret;
        say('Füge VGPT Admin in deiner Authenticator-App hinzu.');
      } else {
        const response = await fetch(api('api/auth/admin/login'), { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: $('adminEmail').value.trim().toLowerCase(), password, code: $('adminCode').value }) });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'Admin-Anmeldung fehlgeschlagen.');
        showAdmin();
      }
    } catch (error) { say(error.message || 'Anmeldung fehlgeschlagen.', 'error'); }
    finally { $('adminSubmit').disabled = false; }
  };
  $('adminVerify').onclick = async () => {
    $('adminVerify').disabled = true;
    try {
      const response = await fetch(api('api/auth/admin/setup/verify'), { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: $('adminEmail').value.trim().toLowerCase(), password: passwordForSetup, code: $('adminSetupCode').value }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || '2FA konnte nicht aktiviert werden.');
      passwordForSetup = '';
      showAdmin();
    } catch (error) { say(error.message || '2FA konnte nicht aktiviert werden.', 'error'); }
    finally { $('adminVerify').disabled = false; }
  };
  $('adminCopy').onclick = async () => { try { await navigator.clipboard.writeText($('adminSecret').textContent); say('Authenticator-Schlüssel kopiert.'); } catch { say('Markiere den Schlüssel und kopiere ihn manuell.'); } };
  init();
})();
