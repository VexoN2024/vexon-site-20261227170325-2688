(() => {
  const $ = id => document.getElementById(id);
  const gate = $('authGate'), shell = $('appShell');
  const status = $('authStatus');
  const api = path => new URL(path, window.VEXON_API_BASE || location.origin + '/');
  let mode = 'login', config = null, widgetId = null, pendingUser = null, loggedUser = null;
  let turnstileWaiting = false, turnstileWaitCount = 0;

  function say(message, kind = '') {
    status.textContent = message;
    status.dataset.kind = kind;
  }
  function ensureTurnstile() {
    if (mode !== 'register' || widgetId !== null || !config) return;
    if (window.turnstile) {
      turnstileWaiting = false;
      try {
        widgetId = window.turnstile.render($('authTurnstile'), {
          sitekey: config.turnstileSiteKey, theme: 'dark', action: 'vexon_signup',
          callback: () => { if (mode === 'register') say('Sicherheitsprüfung abgeschlossen.'); },
          'expired-callback': () => { if (mode === 'register') say('Sicherheitsprüfung abgelaufen. Bitte erneut bestätigen.'); }
        });
      } catch { say('Sicherheitsprüfung konnte nicht geladen werden. Lade die Seite neu.', 'error'); }
      return;
    }
    if (turnstileWaiting) return;
    turnstileWaiting = true;
    setTimeout(() => {
      turnstileWaiting = false;
      if (mode !== 'register' || widgetId !== null) return;
      if (++turnstileWaitCount > 20) { say('Cloudflare-Sicherheitsprüfung lädt nicht. Bitte lade die Seite neu.', 'error'); return; }
      ensureTurnstile();
    }, 250);
  }
  function showMode(next) {
    mode = next;
    $('authHeading').textContent = next === 'register' ? 'Konto erstellen' : 'Bei VGPT anmelden';
    $('authIntro').textContent = next === 'register'
      ? 'Erstelle dein Konto und aktiviere danach die Zwei-Faktor-Anmeldung.'
      : 'Melde dich mit E-Mail, Passwort und deinem Authenticator-Code an.';
    $('authCodeField').hidden = next !== 'login';
    $('authTurnstileField').hidden = next !== 'register';
    $('authSubmit').textContent = next === 'register' ? 'Konto erstellen' : 'Anmelden';
    $('authSwitch').textContent = next === 'register' ? 'Schon registriert? Anmelden' : 'Noch kein Konto? Konto erstellen';
    $('authPassword').autocomplete = next === 'register' ? 'new-password' : 'current-password';
    $('authCode').required = next === 'login';
    if (widgetId !== null && window.turnstile) window.turnstile.reset(widgetId);
    if (next === 'register') ensureTurnstile();
    say('');
  }
  function enterApp(user) {
    loggedUser = user;
    window.vexonAuthUser = user;
    gate.hidden = true;
    shell.hidden = false;
    document.documentElement.dataset.auth = 'ready';
    const account = document.createElement('div');
    account.className = 'auth-account';
    account.innerHTML = '<span class="auth-account-name"></span><button type="button" class="auth-logout">Abmelden</button>';
    account.querySelector('.auth-account-name').textContent = user.email;
    const footer = document.querySelector('.workspace-sidebar footer');
    if (footer) footer.prepend(account);
    account.querySelector('.auth-logout').onclick = logout;
    window.dispatchEvent(new CustomEvent('vexon-auth-changed', { detail: user }));
  }
  async function logout() {
    try { await fetch(api('api/auth/logout'), { method: 'POST', credentials: 'same-origin' }); } catch {}
    loggedUser = null;
    window.vexonAuthUser = null;
    shell.hidden = true;
    gate.hidden = false;
    document.documentElement.dataset.auth = 'signed-out';
    document.querySelector('.auth-account')?.remove();
    window.dispatchEvent(new CustomEvent('vexon-auth-changed', { detail: null }));
    $('authPassword').value = '';
    $('authCode').value = '';
    showMode('login');
    say('Du wurdest abgemeldet.');
  }
  $('authSwitch').onclick = () => showMode(mode === 'login' ? 'register' : 'login');
  $('authForm').onsubmit = async event => {
    event.preventDefault();
    const email = $('authEmail').value.trim().toLowerCase();
    const password = $('authPassword').value;
    $('authSubmit').disabled = true;
    try {
      if (mode === 'register') {
        if (widgetId === null || !window.turnstile) throw new Error('Sicherheitsprüfung lädt noch. Bitte kurz warten oder die Seite neu laden.');
        const turnstileToken = widgetId !== null && window.turnstile ? window.turnstile.getResponse(widgetId) : '';
        if (!turnstileToken) throw new Error('Bitte zuerst die Cloudflare-Sicherheitsprüfung abschließen.');
        say('Sicherheitsprüfung wird geprüft …');
        const response = await fetch(api('api/auth/register'), {
          method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, password, turnstileToken })
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'Registrierung fehlgeschlagen.');
        pendingUser = { email: result.email, secret: result.totpSecret };
        $('authFormFields').hidden = true;
        $('authSetup').hidden = false;
        $('authTotpSecret').textContent = result.totpSecret;
        $('authOtpUri').value = result.otpauthUri;
        say('Füge VGPT 5.3.1 in deiner Authenticator-App hinzu und gib den aktuellen 6-stelligen Code ein.');
        return;
      }
      say('Anmeldung wird geprüft …');
      const response = await fetch(api('api/auth/login'), {
        method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, code: $('authCode').value })
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Anmeldung fehlgeschlagen.');
      enterApp(result.user);
    } catch (error) {
      say(error.message || 'Anmeldung fehlgeschlagen.', 'error');
      if (mode === 'register' && widgetId !== null && window.turnstile) window.turnstile.reset(widgetId);
    } finally { $('authSubmit').disabled = false; }
  };
  $('authVerifyTotp').onclick = async () => {
    if (!pendingUser) return;
    $('authVerifyTotp').disabled = true;
    try {
      const response = await fetch(api('api/auth/2fa/enroll'), {
        method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: $('authEnrollCode').value })
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || '2FA konnte nicht aktiviert werden.');
      pendingUser = null;
      $('authSetup').hidden = true;
      $('authRecovery').hidden = false;
      $('authRecoveryCodes').textContent = result.recoveryCodes.join('\n');
      $('authRecoveryEmail').textContent = result.user.email;
      $('authDone').onclick = () => enterApp(result.user);
      say(result.message, 'success');
    } catch (error) { say(error.message || '2FA konnte nicht aktiviert werden.', 'error'); }
    finally { $('authVerifyTotp').disabled = false; }
  };
  $('authCopySecret').onclick = async () => {
    try { await navigator.clipboard.writeText($('authTotpSecret').textContent); say('Authenticator-Schlüssel kopiert.'); }
    catch { say('Markiere den Schlüssel und kopiere ihn manuell.'); }
  };
  $('authCopyRecovery').onclick = async () => {
    try { await navigator.clipboard.writeText($('authRecoveryCodes').textContent); say('Wiederherstellungscodes kopiert.'); }
    catch { say('Markiere die Codes und kopiere sie manuell.'); }
  };
  $('authDone').onclick = () => { if (loggedUser) enterApp(loggedUser); };
  $('authCode').addEventListener('keydown', event => { if (event.key === 'Enter') $('authSubmit').click(); });
  $('authEnrollCode').addEventListener('keydown', event => { if (event.key === 'Enter') $('authVerifyTotp').click(); });

  async function init() {
    if (location.pathname === '/admin' || location.pathname === '/admin/') {
      gate.hidden = true;
      shell.hidden = true;
      return;
    }
    if (location.hostname.endsWith('.github.io')) {
      $('authHeading').textContent = 'Sichere Anmeldung';
      $('authIntro').textContent = 'Anmelden und Konten erstellen kannst du auf der Cloudflare-Version.';
      $('authFormFields').hidden = true;
      $('authSwitch').hidden = true;
      const link = document.createElement('a');
      link.className = 'auth-button'; link.href = 'https://vexon-core.pages.dev/'; link.textContent = 'Vexon Core öffnen';
      $('authForm').append(link);
      return;
    }
    try {
      const configResponse = await fetch(api('api/auth/config'), { cache: 'no-store', credentials: 'same-origin' });
      config = await configResponse.json();
      if (!configResponse.ok || !config.enabled) throw new Error('Der Login ist noch nicht vollständig eingerichtet.');
      if (config.githubAvailable) $('authGithub').hidden = false;
      const me = await fetch(api('api/auth/me'), { cache: 'no-store', credentials: 'same-origin' });
      if (me.ok) { const result = await me.json(); enterApp(result.user); return; }
      showMode('login');
    } catch (error) { say(error.message || 'Login-Dienst nicht erreichbar.', 'error'); }
  }
  init();
})();
