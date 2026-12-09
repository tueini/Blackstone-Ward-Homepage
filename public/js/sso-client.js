// Blackstone Ward single sign-on client, sso-client 1.0.0 (2026-12-09, Duane 1:10 PM ET "Let's go with your Option A").
// Identical copy in BW_Home, BW_Bish and BW_Youth (public/js/sso-client.js); keep the three byte-identical.
// The shared cookie ward_sso carries ONLY an opaque ticket from passkeyApi /sso/issue (no name, role or profile).
// Only a fresh Touch ID / Face ID (passkey) sign-in gets a ticket. Another hub trades the ticket at /sso/redeem for a
// Firebase sign-in as the same leader; the server reads the role fresh from ward_leaders every time. The ticket lasts
// 12 hours, and signing out on any hub revokes it. The old forgeable ward_auth_session JSON cookie is retired: no hub
// trusts it, and these helpers delete it.
const SSO_API_BASE = 'https://us-central1-blackstoneward-b861c.cloudfunctions.net/passkeyApi';
export const SSO_COOKIE = 'ward_sso';
export const LEGACY_SSO_COOKIE = 'ward_auth_session';
const SSO_MARK_KEY = 'wardSsoSession';
const TICKET_RE = /^[A-Za-z0-9_-]{43}$/;

function cookieDomainAttr() {
  // Production hubs share .blackstoneward.org. test.blackstoneward.org (staging) keeps a host-only cookie, so a staging
  // ticket never reaches the production hubs.
  const h = location.hostname;
  if ((h === 'blackstoneward.org' || h.endsWith('.blackstoneward.org')) && !h.startsWith('test.')) return '; domain=.blackstoneward.org';
  return '';
}
function secureAttr() { return location.protocol === 'https:' ? '; Secure' : ''; }
function expireCookie(name) {
  const base = `${name}=; path=/; max-age=0; expires=Thu, 01 Jan 1970 00:00:00 GMT; SameSite=Lax${secureAttr()}`;
  document.cookie = base;
  document.cookie = `${base}; domain=.blackstoneward.org`;
}

export function readSsoTicket() {
  try {
    const m = document.cookie.match(/(?:^|;\s*)ward_sso=([^;]*)/);
    const t = m ? decodeURIComponent(m[1]) : '';
    return TICKET_RE.test(t) ? t : '';
  } catch (_) { return ''; }
}
export function clearLegacySsoCookie() { try { expireCookie(LEGACY_SSO_COOKIE); } catch (_) { } }

async function ssoPost(route, body, idToken = '') {
  const headers = { 'Content-Type': 'application/json' };
  if (idToken) headers.Authorization = `Bearer ${idToken}`;
  const res = await fetch(`${SSO_API_BASE}${route}`, { method: 'POST', headers, body: JSON.stringify(body || {}) });
  let data = null;
  try { data = await res.json(); } catch (_) { data = null; }
  return { status: res.status, data };
}
async function fingerprint(ticket) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(ticket));
  return Array.from(new Uint8Array(d)).slice(0, 8).map(b => b.toString(16).padStart(2, '0')).join('');
}

// Call right after a Touch ID / Face ID sign-in (signInWithCustomToken with the passkeyApi /login/verify token).
// Text-code, Google and password sessions must not call this; the server refuses them anyway.
export async function issueSsoTicket(auth) {
  try {
    const user = auth && auth.currentUser;
    if (!user) return false;
    const idToken = await user.getIdToken();
    const r = await ssoPost('/sso/issue', {}, idToken);
    const ticket = r.data && r.data.ticket;
    if (r.status !== 200 || !TICKET_RE.test(ticket || '')) {
      console.info('SSO ticket not issued:', (r.data && r.data.code) || r.status);
      return false;
    }
    const old = readSsoTicket();
    if (old && old !== ticket) ssoPost('/sso/revoke', { ticket: old }).catch(() => { });
    const maxAge = Math.max(60, Math.floor((Number(r.data.expiresAt) - Date.now()) / 1000));
    document.cookie = `${SSO_COOKIE}=${ticket}; path=/; max-age=${maxAge}; SameSite=Lax${cookieDomainAttr()}${secureAttr()}`;
    clearLegacySsoCookie();
    try { localStorage.removeItem(SSO_MARK_KEY); } catch (_) { } // this hub's session is the original passkey sign-in
    return true;
  } catch (e) {
    console.info('SSO ticket not issued:', (e && (e.code || e.name)) || 'error');
    return false;
  }
}

// Trade the shared ticket for a Firebase custom token for the same leader. Returns { customToken, profile, expiresAt,
// ticket } or null. A dead ticket (forged, expired, revoked, or the leader is inactive) clears the cookie.
export async function redeemSsoTicket({ requiredRole = '' } = {}) {
  const ticket = readSsoTicket();
  if (!ticket) return null;
  try {
    const r = await ssoPost('/sso/redeem', { ticket, requiredRole });
    if (r.status === 200 && r.data && r.data.customToken && r.data.profile) return { ...r.data, ticket };
    console.info('SSO ticket not accepted:', (r.data && r.data.code) || r.status);
    if (r.status === 401 || (r.status === 403 && r.data && r.data.code === 'no-active-record')) expireCookie(SSO_COOKIE);
    return null;
  } catch (e) {
    console.info('SSO redeem failed:', (e && e.name) || 'error');
    return null;
  }
}

// After signInWithCustomToken with a redeemed token: remember that this hub's Firebase session came from the ticket.
export async function markSsoSession(uid, ticket) {
  try { localStorage.setItem(SSO_MARK_KEY, JSON.stringify({ uid: String(uid || ''), fp: await fingerprint(ticket) })); } catch (_) { }
}
export function clearSsoSessionMark() { try { localStorage.removeItem(SSO_MARK_KEY); } catch (_) { } }
// True when this hub's Firebase user came from SSO and the shared ticket is gone or replaced (signed out on another
// hub, or expired). The hub should then sign out locally.
export async function ssoSessionEnded(user) {
  try {
    const m = JSON.parse(localStorage.getItem(SSO_MARK_KEY) || 'null');
    if (!m || !user || m.uid !== user.uid) return false;
    const t = readSsoTicket();
    if (!t) return true;
    return (await fingerprint(t)) !== m.fp;
  } catch (_) { return false; }
}

// Sign-out on any hub: revoke the ticket on the server and delete the shared cookie and the legacy JSON cookie.
export async function revokeSsoTicket() {
  const t = readSsoTicket();
  try { expireCookie(SSO_COOKIE); } catch (_) { }
  clearLegacySsoCookie();
  clearSsoSessionMark();
  if (t) { try { await ssoPost('/sso/revoke', { ticket: t }); } catch (_) { } }
}
