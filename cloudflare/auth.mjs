const SESSION_COOKIE = '__Host-vexon_session';
const SETUP_COOKIE = '__Host-vexon_setup';
const ADMIN_COOKIE = '__Host-vexon_admin';
const ADMIN_SETUP_COOKIE = '__Host-vexon_admin_setup';
const SESSION_SECONDS = 12 * 60 * 60;
const SETUP_SECONDS = 10 * 60;
const PBKDF2_ITERATIONS = 600_000;

const json = (data, status = 200, headers = {}) => {
  const out = new Headers(headers);
  out.set('Content-Type', 'application/json; charset=utf-8');
  out.set('Cache-Control', 'no-store');
  return new Response(JSON.stringify(data), { status, headers: out });
};

function randomBytes(length) {
  return crypto.getRandomValues(new Uint8Array(length));
}
function b64(bytes) {
  return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/g, '');
}
function unb64(value) {
  const normalized = value.replaceAll('-', '+').replaceAll('_', '/');
  return Uint8Array.from(atob(normalized + '='.repeat((4 - normalized.length % 4) % 4)), c => c.charCodeAt(0));
}
function hexBytes(value) {
  if (!/^[0-9a-f]{64}$/i.test(value || '')) throw new Error('AUTH_MFA_KEY must be 32 bytes of hex');
  return Uint8Array.from(value.match(/../g), part => parseInt(part, 16));
}
async function sha256(value) {
  return b64(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))));
}
async function passwordHash(password, salt) {
  const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: PBKDF2_ITERATIONS }, material, 256);
  return b64(new Uint8Array(bits));
}
function sameText(a, b) {
  const aa = new TextEncoder().encode(a), bb = new TextEncoder().encode(b);
  let diff = aa.length ^ bb.length;
  for (let i = 0; i < Math.max(aa.length, bb.length); i++) diff |= (aa[i] || 0) ^ (bb[i] || 0);
  return diff === 0;
}
function cookieValue(request, name) {
  const cookie = request.headers.get('Cookie') || '';
  for (const part of cookie.split(';')) {
    const [key, ...value] = part.trim().split('=');
    if (key === name) return value.join('=');
  }
  return '';
}
function setCookie(name, value, maxAge) {
  return `${name}=${value}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=${maxAge}`;
}
function clearCookie(name) {
  return `${name}=; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=0`;
}
function clientIp(request) {
  return request.headers.get('CF-Connecting-IP') || 'unknown';
}
async function limited(env, request, key) {
  if (!env.AUTH_LIMIT) return false;
  const result = await env.AUTH_LIMIT.limit({ key: `${key}:${clientIp(request)}` });
  return !result.success;
}
function validEmail(value) {
  return typeof value === 'string' && value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}
async function requestData(request) {
  const length = Number(request.headers.get('Content-Length') || 0);
  if (length > 12_000) throw new Error('Request too large');
  return request.json();
}
async function verifyTurnstile(request, token, env) {
  if (!env.TURNSTILE_SECRET || typeof token !== 'string' || token.length > 2048) return false;
  const body = new URLSearchParams({ secret: env.TURNSTILE_SECRET, response: token });
  const ip = request.headers.get('CF-Connecting-IP');
  if (ip) body.set('remoteip', ip);
  try {
    const response = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body });
    const result = await response.json();
    return result.success === true && result.hostname === 'vexon-core.pages.dev';
  } catch { return false; }
}

function base32(bytes) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = 0, value = 0, out = '';
  for (const byte of bytes) {
    value = (value << 8) | byte; bits += 8;
    while (bits >= 5) { out += alphabet[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits) out += alphabet[(value << (5 - bits)) & 31];
  return out;
}
function unbase32(text) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = 0, value = 0; const out = [];
  for (const char of text.toUpperCase().replace(/=+$/g, '')) {
    const index = alphabet.indexOf(char);
    if (index < 0) throw new Error('Invalid TOTP secret');
    value = (value << 5) | index; bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return new Uint8Array(out);
}
async function validTotp(secret, token, now = Date.now()) {
  if (!/^\d{6}$/.test(token || '')) return false;
  const key = await crypto.subtle.importKey('raw', unbase32(secret), { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']);
  const step = Math.floor(now / 30_000);
  for (const delta of [-1, 0, 1]) {
    const data = new Uint8Array(8);
    new DataView(data.buffer).setBigUint64(0, BigInt(step + delta));
    const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, data));
    const offset = mac[mac.length - 1] & 15;
    const binary = ((mac[offset] & 127) << 24) | (mac[offset + 1] << 16) | (mac[offset + 2] << 8) | mac[offset + 3];
    const expected = String(binary % 1_000_000).padStart(6, '0');
    if (sameText(expected, token)) return true;
  }
  return false;
}
async function encryptTotp(secret, env) {
  const key = await crypto.subtle.importKey('raw', hexBytes(env.AUTH_MFA_KEY), 'AES-GCM', false, ['encrypt']);
  const iv = randomBytes(12);
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(secret));
  return `${b64(iv)}.${b64(new Uint8Array(data))}`;
}
async function decryptTotp(encrypted, env) {
  const [iv, data] = encrypted.split('.');
  const key = await crypto.subtle.importKey('raw', hexBytes(env.AUTH_MFA_KEY), 'AES-GCM', false, ['decrypt']);
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv) }, key, unb64(data));
  return new TextDecoder().decode(plain);
}

async function createSession(env, userId, headers = new Headers()) {
  const token = b64(randomBytes(32));
  const now = Math.floor(Date.now() / 1000);
  await env.AUTH_DB.prepare('INSERT INTO auth_sessions (token_hash, user_id, created_at, last_seen_at, expires_at) VALUES (?, ?, ?, ?, ?)')
    .bind(await sha256(token), userId, now, now, now + SESSION_SECONDS).run();
  headers.append('Set-Cookie', setCookie(SESSION_COOKIE, token, SESSION_SECONDS));
  return headers;
}

export async function currentUser(request, env) {
  const token = cookieValue(request, SESSION_COOKIE);
  if (!token || !env.AUTH_DB) return null;
  const tokenHash = await sha256(token);
  const now = Math.floor(Date.now() / 1000);
  const row = await env.AUTH_DB.prepare(`SELECT u.id, u.email, s.expires_at, s.last_seen_at
    FROM auth_sessions s JOIN auth_users u ON u.id=s.user_id
    WHERE s.token_hash=? AND u.mfa_enabled=1`).bind(tokenHash).first();
  if (!row || row.expires_at <= now || row.last_seen_at <= now - 1800) {
    if (row) await env.AUTH_DB.prepare('DELETE FROM auth_sessions WHERE token_hash=?').bind(tokenHash).run();
    return null;
  }
  if (row.last_seen_at <= now - 300) {
    await env.AUTH_DB.prepare('UPDATE auth_sessions SET last_seen_at=? WHERE token_hash=?').bind(now, tokenHash).run();
  }
  return { id: row.id, email: row.email };
}

async function createAdminSession(env, headers = new Headers()) {
  const token = b64(randomBytes(32));
  const now = Math.floor(Date.now() / 1000);
  await env.AUTH_DB.prepare('INSERT INTO auth_admin_sessions (token_hash,created_at,last_seen_at,expires_at) VALUES (?,?,?,?)')
    .bind(await sha256(token), now, now, now + SESSION_SECONDS).run();
  headers.append('Set-Cookie', setCookie(ADMIN_COOKIE, token, SESSION_SECONDS));
  return headers;
}

async function currentAdmin(request, env) {
  const token = cookieValue(request, ADMIN_COOKIE);
  if (!token || !env.AUTH_DB) return false;
  const hash = await sha256(token), now = Math.floor(Date.now() / 1000);
  const row = await env.AUTH_DB.prepare('SELECT last_seen_at,expires_at FROM auth_admin_sessions WHERE token_hash=?').bind(hash).first();
  if (!row || row.expires_at <= now || row.last_seen_at <= now - 1800) {
    if (row) await env.AUTH_DB.prepare('DELETE FROM auth_admin_sessions WHERE token_hash=?').bind(hash).run();
    return false;
  }
  if (row.last_seen_at <= now - 300) await env.AUTH_DB.prepare('UPDATE auth_admin_sessions SET last_seen_at=? WHERE token_hash=?').bind(now, hash).run();
  return true;
}

async function adminConfig(env) {
  if (!env.AUTH_DB || !env.AUTH_MFA_KEY || !env.ADMIN_PASSWORD) return { enabled: false, totpReady: false };
  const row = await env.AUTH_DB.prepare('SELECT enabled FROM auth_admin_totp WHERE id=1').first();
  return { enabled: true, totpReady: row?.enabled === 1 };
}

async function validAdminPassword(value, env) {
  if (!env.ADMIN_PASSWORD || typeof value !== 'string' || value.length > 256) return false;
  return sameText(await sha256(value), await sha256(env.ADMIN_PASSWORD));
}

async function adminTotpSetup(request, env) {
  if (await limited(env, request, 'admin-setup')) return json({ error: 'Zu viele Versuche. Bitte warte kurz.' }, 429);
  let data;
  try { data = await requestData(request); } catch { return json({ error: 'Ungültige Anfrage.' }, 400); }
  const email = String(data.email || '').trim().toLowerCase();
  if (!validEmail(email)) return json({ error: 'Bitte gib eine gültige Admin-E-Mail ein.' }, 400);
  if (!await validAdminPassword(data.password, env)) return json({ error: 'E-Mail oder Admin-Passwort ungültig.' }, 401);
  const now = Math.floor(Date.now() / 1000);
  let row = await env.AUTH_DB.prepare('SELECT secret_encrypted,enabled,updated_at,email FROM auth_admin_totp WHERE id=1').first();
  if (row?.enabled === 1) return json({ error: 'Admin-2FA ist bereits eingerichtet. Melde dich an.' }, 409);
  if (row && row.updated_at <= now - SETUP_SECONDS) {
    await env.AUTH_DB.prepare('DELETE FROM auth_admin_totp WHERE id=1 AND enabled=0').run();
    row = null;
  }
  if (!row) {
    const secret = base32(randomBytes(20));
    const encrypted = await encryptTotp(secret, env);
    await env.AUTH_DB.prepare('INSERT OR REPLACE INTO auth_admin_totp (id,secret_encrypted,enabled,updated_at,email) VALUES (1,?,0,?,?)').bind(encrypted, now, email).run();
    row = { secret_encrypted: encrypted, email };
  } else if (row.email && row.email !== email) {
    return json({ error: 'Diese Admin-E-Mail passt nicht zur begonnenen Einrichtung.' }, 401);
  } else if (!row.email) {
    await env.AUTH_DB.prepare('UPDATE auth_admin_totp SET email=? WHERE id=1 AND enabled=0').bind(email).run();
    row.email = email;
  }
  const secret = await decryptTotp(row.secret_encrypted, env);
  const headers = new Headers();
  headers.append('Set-Cookie', setCookie(ADMIN_SETUP_COOKIE, b64(randomBytes(24)), SETUP_SECONDS));
  const label = encodeURIComponent('VGPT Admin');
  return json({ totpSecret: secret, otpauthUri: `otpauth://totp/${label}:${label}?secret=${secret}&issuer=${label}&algorithm=SHA1&digits=6&period=30` }, 200, headers);
}

async function adminTotpVerify(request, env) {
  if (await limited(env, request, 'admin-setup')) return json({ error: 'Zu viele Versuche. Bitte warte kurz.' }, 429);
  let data;
  try { data = await requestData(request); } catch { return json({ error: 'Ungültige Anfrage.' }, 400); }
  const email = String(data.email || '').trim().toLowerCase();
  if (!validEmail(email) || !await validAdminPassword(data.password, env)) return json({ error: 'E-Mail oder Admin-Passwort ungültig.' }, 401);
  const setupToken = cookieValue(request, ADMIN_SETUP_COOKIE);
  const row = await env.AUTH_DB.prepare('SELECT secret_encrypted,enabled,updated_at,email FROM auth_admin_totp WHERE id=1').first();
  const now = Math.floor(Date.now() / 1000);
  if (!setupToken || !row || row.enabled === 1 || row.email !== email || row.updated_at <= now - SETUP_SECONDS) return json({ error: '2FA-Einrichtung abgelaufen oder Admin-E-Mail falsch. Starte erneut.' }, 401);
  if (!await validTotp(await decryptTotp(row.secret_encrypted, env), String(data.code || ''))) return json({ error: 'Authenticator-Code stimmt nicht.' }, 400);
  await env.AUTH_DB.prepare('UPDATE auth_admin_totp SET enabled=1,updated_at=? WHERE id=1').bind(now).run();
  const headers = new Headers();
  headers.append('Set-Cookie', clearCookie(ADMIN_SETUP_COOKIE));
  await createAdminSession(env, headers);
  return json({ ok: true }, 200, headers);
}

async function adminLogin(request, env) {
  if (await limited(env, request, 'admin-login')) return json({ error: 'Zu viele Versuche. Bitte warte kurz.' }, 429);
  let data;
  try { data = await requestData(request); } catch { return json({ error: 'Ungültige Anfrage.' }, 400); }
  const email = String(data.email || '').trim().toLowerCase();
  if (!validEmail(email) || !await validAdminPassword(data.password, env)) return json({ error: 'E-Mail, Passwort oder Authenticator-Code ungültig.' }, 401);
  const row = await env.AUTH_DB.prepare('SELECT secret_encrypted,enabled,email FROM auth_admin_totp WHERE id=1').first();
  if (!row || row.enabled !== 1) return json({ error: 'Richte zuerst die Admin-2FA ein.' }, 409);
  if (row.email !== email || !await validTotp(await decryptTotp(row.secret_encrypted, env), String(data.code || ''))) return json({ error: 'E-Mail, Passwort oder Authenticator-Code ungültig.' }, 401);
  const headers = await createAdminSession(env);
  return json({ ok: true }, 200, headers);
}

async function adminLogout(request, env) {
  const token = cookieValue(request, ADMIN_COOKIE);
  if (token) await env.AUTH_DB.prepare('DELETE FROM auth_admin_sessions WHERE token_hash=?').bind(await sha256(token)).run();
  const headers = new Headers();
  headers.append('Set-Cookie', clearCookie(ADMIN_COOKIE));
  return json({ ok: true }, 200, headers);
}

async function authRegister(request, env) {
  if (await limited(env, request, 'register')) return json({ error: 'Zu viele Versuche. Bitte warte kurz.' }, 429);
  if (!env.AUTH_DB || !env.AUTH_MFA_KEY || !env.TURNSTILE_SECRET || !env.TURNSTILE_SITE_KEY) return json({ error: 'Anmeldung ist noch nicht konfiguriert.' }, 503);
  let data;
  try { data = await requestData(request); } catch { return json({ error: 'Ungültige Anfrage.' }, 400); }
  const email = String(data.email || '').trim().toLowerCase();
  const password = String(data.password || '');
  if (!validEmail(email) || password.length < 12 || new TextEncoder().encode(password).length > 128) {
    return json({ error: 'Bitte gib eine gültige E-Mail-Adresse und ein Passwort mit mindestens 12 Zeichen ein.' }, 400);
  }
  if (!await verifyTurnstile(request, data.turnstileToken, env)) return json({ error: 'Sicherheitsprüfung fehlgeschlagen. Bitte versuche es erneut.' }, 400);
  const now = Math.floor(Date.now() / 1000);
  await env.AUTH_DB.prepare(`DELETE FROM auth_users WHERE mfa_enabled=0
    AND id IN (SELECT user_id FROM auth_pending WHERE expires_at<=?)`).bind(now).run();
  await env.AUTH_DB.prepare('DELETE FROM auth_pending WHERE expires_at<=?').bind(now).run();
  const salt = randomBytes(16), hash = await passwordHash(password, salt), secret = base32(randomBytes(20));
  const userId = crypto.randomUUID();
  const totpEncrypted = await encryptTotp(secret, env);
  try {
    await env.AUTH_DB.prepare('INSERT INTO auth_users (id,email,password_salt,password_hash,totp_secret,mfa_enabled,failed_attempts,created_at) VALUES (?,?,?,?,?,0,0,?)')
      .bind(userId, email, b64(salt), hash, totpEncrypted, now).run();
  } catch {
    return json({ error: 'Registrierung nicht abgeschlossen. Falls du schon ein Konto hast, melde dich bitte an.' }, 409);
  }
  const pendingToken = b64(randomBytes(32));
  await env.AUTH_DB.prepare('INSERT INTO auth_pending (token_hash,user_id,expires_at) VALUES (?,?,?)')
    .bind(await sha256(pendingToken), userId, now + SETUP_SECONDS).run();
  const headers = new Headers();
  headers.append('Set-Cookie', setCookie(SETUP_COOKIE, pendingToken, SETUP_SECONDS));
  const label = encodeURIComponent(email);
  const otpauthUri = `otpauth://totp/${encodeURIComponent('VGPT 5.3.1')}:${label}?secret=${secret}&issuer=${encodeURIComponent('VGPT 5.3.1')}&algorithm=SHA1&digits=6&period=30`;
  return json({ setupRequired: true, email, totpSecret: secret, otpauthUri, expiresIn: SETUP_SECONDS }, 201, headers);
}

async function authEnroll(request, env) {
  if (await limited(env, request, 'enroll')) return json({ error: 'Zu viele Versuche. Bitte warte kurz.' }, 429);
  if (!env.AUTH_DB || !env.AUTH_MFA_KEY) return json({ error: 'Anmeldung ist noch nicht konfiguriert.' }, 503);
  let data;
  try { data = await requestData(request); } catch { return json({ error: 'Ungültige Anfrage.' }, 400); }
  const pendingToken = cookieValue(request, SETUP_COOKIE);
  if (!pendingToken) return json({ error: 'Registrierung abgelaufen. Bitte starte erneut.' }, 401);
  const tokenHash = await sha256(pendingToken), now = Math.floor(Date.now() / 1000);
  const row = await env.AUTH_DB.prepare(`SELECT p.user_id,u.email,u.totp_secret FROM auth_pending p
    JOIN auth_users u ON u.id=p.user_id WHERE p.token_hash=? AND p.expires_at>? AND u.mfa_enabled=0`).bind(tokenHash, now).first();
  if (!row) return json({ error: 'Registrierung abgelaufen. Bitte starte erneut.' }, 401);
  const secret = await decryptTotp(row.totp_secret, env);
  if (!await validTotp(secret, String(data.code || ''))) return json({ error: 'Code stimmt nicht. Prüfe App und Gerätezeit.' }, 400);
  await env.AUTH_DB.prepare('UPDATE auth_users SET mfa_enabled=1,failed_attempts=0 WHERE id=?').bind(row.user_id).run();
  await env.AUTH_DB.prepare('DELETE FROM auth_pending WHERE token_hash=?').bind(tokenHash).run();
  await env.AUTH_DB.prepare('DELETE FROM auth_pending WHERE user_id=?').bind(row.user_id).run();
  const codes = Array.from({ length: 10 }, () => b64(randomBytes(9)).toUpperCase());
  const inserts = await Promise.all(codes.map(async code => env.AUTH_DB.prepare('INSERT INTO auth_recovery (code_hash,user_id,created_at) VALUES (?,?,?)').bind(await sha256(code), row.user_id, now)));
  await env.AUTH_DB.batch(inserts);
  const headers = new Headers();
  headers.append('Set-Cookie', clearCookie(SETUP_COOKIE));
  await createSession(env, row.user_id, headers);
  return json({ user: { id: row.user_id, email: row.email }, recoveryCodes: codes, message: 'Speichere diese Wiederherstellungscodes jetzt. Sie werden nicht erneut angezeigt.' }, 200, headers);
}

async function failedLogin(env, user) {
  if (!user) return;
  const now = Math.floor(Date.now() / 1000);
  await env.AUTH_DB.prepare(`UPDATE auth_users SET failed_attempts=failed_attempts+1,
    locked_until=CASE WHEN failed_attempts+1>=10 THEN ? ELSE locked_until END WHERE id=?`)
    .bind(now + 900, user.id).run();
}

async function authLogin(request, env) {
  if (await limited(env, request, 'login')) return json({ error: 'Zu viele Versuche. Bitte warte kurz.' }, 429);
  if (!env.AUTH_DB || !env.AUTH_MFA_KEY) return json({ error: 'Anmeldung ist noch nicht konfiguriert.' }, 503);
  let data;
  try { data = await requestData(request); } catch { return json({ error: 'Ungültige Anfrage.' }, 400); }
  const email = String(data.email || '').trim().toLowerCase(), password = String(data.password || ''), code = String(data.code || '').trim().toUpperCase().replaceAll(' ', '').replaceAll('-', '');
  if (!validEmail(email) || !password || new TextEncoder().encode(password).length > 128) return json({ error: 'E-Mail, Passwort oder Zwei-Faktor-Code ungültig.' }, 401);
  const user = await env.AUTH_DB.prepare('SELECT id,email,password_salt,password_hash,totp_secret,mfa_enabled,failed_attempts,locked_until FROM auth_users WHERE email=?').bind(email).first();
  const salt = user ? unb64(user.password_salt) : new Uint8Array(16);
  const candidate = await passwordHash(password, salt);
  const now = Math.floor(Date.now() / 1000);
  const passwordOk = !!user && user.mfa_enabled === 1 && user.locked_until <= now && sameText(candidate, user.password_hash);
  if (!passwordOk) {
    await failedLogin(env, user);
    return json({ error: 'E-Mail, Passwort oder Zwei-Faktor-Code ungültig.' }, 401);
  }
  let totpOk = false;
  if (/^\d{6}$/.test(code)) {
    try { totpOk = await validTotp(await decryptTotp(user.totp_secret, env), code); } catch { totpOk = false; }
  } else if (/^[A-Z0-9_-]{10,24}$/.test(code)) {
    const hash = await sha256(code);
    const recovery = await env.AUTH_DB.prepare('DELETE FROM auth_recovery WHERE user_id=? AND code_hash=? RETURNING code_hash').bind(user.id, hash).first();
    totpOk = !!recovery;
  }
  if (!totpOk) {
    await failedLogin(env, user);
    return json({ error: 'E-Mail, Passwort oder Zwei-Faktor-Code ungültig.' }, 401);
  }
  await env.AUTH_DB.prepare('UPDATE auth_users SET failed_attempts=0,locked_until=0 WHERE id=?').bind(user.id).run();
  const headers = new Headers();
  await createSession(env, user.id, headers);
  return json({ user: { id: user.id, email: user.email }, expiresIn: SESSION_SECONDS }, 200, headers);
}

async function authMe(request, env) {
  const user = await currentUser(request, env);
  return user ? json({ user }) : json({ user: null }, 401);
}
async function authLogout(request, env) {
  const token = cookieValue(request, SESSION_COOKIE);
  if (token && env.AUTH_DB) await env.AUTH_DB.prepare('DELETE FROM auth_sessions WHERE token_hash=?').bind(await sha256(token)).run();
  const headers = new Headers();
  headers.append('Set-Cookie', clearCookie(SESSION_COOKIE));
  return json({ ok: true }, 200, headers);
}

export async function handleAuth(request, env, pathname) {
  if (request.method === 'POST') {
    const origin = request.headers.get('Origin');
    const allowedOrigins = new Set(['https://vexon-core.pages.dev', 'https://vexon-core.vexon-core.workers.dev']);
    if (origin && !allowedOrigins.has(origin)) return json({ error: 'Ungültige Anfrage.' }, 403);
  }
  if (pathname === '/api/auth/admin/config' && request.method === 'GET') return json(await adminConfig(env));
  if (pathname === '/api/auth/admin/setup' && request.method === 'POST') return adminTotpSetup(request, env);
  if (pathname === '/api/auth/admin/setup/verify' && request.method === 'POST') return adminTotpVerify(request, env);
  if (pathname === '/api/auth/admin/login' && request.method === 'POST') return adminLogin(request, env);
  if (pathname === '/api/auth/admin/me' && request.method === 'GET') return (await currentAdmin(request, env)) ? json({ admin: true }) : json({ admin: false }, 401);
  if (pathname === '/api/auth/admin/logout' && request.method === 'POST') return adminLogout(request, env);
  if (pathname === '/api/auth/config' && request.method === 'GET') {
    return json({ enabled: !!(env.AUTH_DB && env.AUTH_MFA_KEY && env.TURNSTILE_SECRET && env.TURNSTILE_SITE_KEY), turnstileSiteKey: env.TURNSTILE_SITE_KEY || '', githubAvailable: false });
  }
  if (pathname === '/api/auth/register' && request.method === 'POST') return authRegister(request, env);
  if (pathname === '/api/auth/2fa/enroll' && request.method === 'POST') return authEnroll(request, env);
  if (pathname === '/api/auth/login' && request.method === 'POST') return authLogin(request, env);
  if (pathname === '/api/auth/me' && request.method === 'GET') return authMe(request, env);
  if (pathname === '/api/auth/logout' && request.method === 'POST') return authLogout(request, env);
  return json({ error: 'Not found' }, 404);
}

export { SESSION_COOKIE };
