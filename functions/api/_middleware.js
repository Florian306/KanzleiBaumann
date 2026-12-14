/**
 * Auth middleware for all /api/* routes.
 * Requires env.ADMIN_PASSWORD (Cloudflare Pages secret).
 */

const SESSION_TTL_MS = 12 * 60 * 60 * 1000;

const PUBLIC_ROUTES = [
  { method: 'POST', path: '/api/auth/login' },
  { method: 'GET', path: '/api/public' },
  { method: 'POST', path: '/api/submit' },
  { method: 'POST', path: '/api/track' }
];

const encoder = new TextEncoder();

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
  });
}

function toHex(buffer) {
  return [...new Uint8Array(buffer)].map(b => b.toString(16).padStart(2, '0')).join('');
}

function fromHex(hex) {
  if (!/^[0-9a-f]+$/i.test(hex) || hex.length % 2 !== 0) return null;
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.substr(i * 2, 2), 16);
  return out;
}

async function getHmacKey(secret) {
  return crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}

async function createToken(secret) {
  const exp = Date.now() + SESSION_TTL_MS;
  const key = await getHmacKey(secret);
  const sig = await crypto.subtle.sign('HMAC', key, encoder.encode(`session:${exp}`));
  return { token: `${exp}.${toHex(sig)}`, exp };
}

async function verifyToken(request, secret) {
  const header = request.headers.get('Authorization') || '';
  const match = header.match(/^Bearer\s+(\d+)\.([0-9a-f]+)$/i);
  if (!match) return false;

  const exp = Number(match[1]);
  if (!Number.isFinite(exp) || exp < Date.now()) return false;

  const sigBytes = fromHex(match[2]);
  if (!sigBytes) return false;

  const key = await getHmacKey(secret);
  return crypto.subtle.verify('HMAC', key, sigBytes, encoder.encode(`session:${exp}`));
}

async function passwordMatches(input, secret) {
  const [a, b] = await Promise.all([
    crypto.subtle.digest('SHA-256', encoder.encode(String(input))),
    crypto.subtle.digest('SHA-256', encoder.encode(secret))
  ]);
  return crypto.subtle.timingSafeEqual(a, b);
}

async function handleLogin(request, secret) {
  let body;
  try { body = await request.json(); } catch { return jsonResponse({ error: 'Ungültige Anfrage' }, 400); }

  const ok = typeof body?.password === 'string' && await passwordMatches(body.password, secret);
  if (!ok) {
    // Slow down brute force within this isolate
    await new Promise(r => setTimeout(r, 800));
    return jsonResponse({ error: 'Falsches Passwort' }, 401);
  }

  const { token, exp } = await createToken(secret);
  return jsonResponse({ token, exp });
}

export async function onRequest(context) {
  const { request, env, next } = context;
  const url = new URL(request.url);
  const secret = env.ADMIN_PASSWORD;

  if (request.method === 'POST' && url.pathname === '/api/auth/login') {
    if (!secret) return jsonResponse({ error: 'ADMIN_PASSWORD ist nicht konfiguriert' }, 503);
    return handleLogin(request, secret);
  }

  const isPublic = PUBLIC_ROUTES.some(r => r.method === request.method && r.path === url.pathname);
  if (isPublic) return next();

  // [SERVER] Fail closed without secret
  if (!secret) return jsonResponse({ error: 'ADMIN_PASSWORD ist nicht konfiguriert' }, 503);
  if (!(await verifyToken(request, secret))) return jsonResponse({ error: 'Nicht autorisiert' }, 401);

  const response = await next();
  const secured = new Response(response.body, response);
  secured.headers.set('Cache-Control', 'no-store');
  return secured;
}
