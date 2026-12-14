/**
 * Cloudflare Pages Function: POST /api/track
 * Public case status lookup. Requires matching Aktenzeichen AND phone number.
 */

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
  });
}

const normalizeAz = (v) => String(v || '').toLowerCase().replace(/\s+/g, '');
const digitsOnly = (v) => String(v || '').replace(/\D/g, '');

export async function onRequestPost({ request, env }) {
  if (!env.DB) return jsonResponse({ error: 'D1 Binding "DB" fehlt' }, 503);

  let body;
  try { body = await request.json(); } catch { return jsonResponse({ error: 'Ungültige Anfrage' }, 400); }

  const az = normalizeAz(body?.az);
  const phone = digitsOnly(body?.phone);
  if (!az || az.length > 40 || phone.length < 4 || phone.length > 30) {
    return jsonResponse({ error: 'Aktenzeichen und Telefonnummer sind erforderlich' }, 400);
  }

  const { results } = await env.DB
    .prepare('SELECT az, clientName, clientPhone, opponent, status, securityLevel FROM cases')
    .all();

  const found = (results || []).find(c =>
    normalizeAz(c.az) === az && digitsOnly(c.clientPhone) === phone
  );

  if (!found) {
    await new Promise(r => setTimeout(r, 400));
    return jsonResponse({ error: 'Keine Akte gefunden' }, 404);
  }

  return jsonResponse({
    az: found.az,
    status: found.status,
    clientName: found.clientName,
    opponent: found.securityLevel === 'vs' ? 'Vertraulich (VS)' : found.opponent
  });
}
