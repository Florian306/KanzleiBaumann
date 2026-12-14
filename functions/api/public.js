/**
 * Cloudflare Pages Function: GET /api/public
 * Public read-only data: fee schedule and office status. No case data.
 */

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' }
  });
}

function parseValue(raw) {
  try { return JSON.parse(raw); } catch { return raw; }
}

export async function onRequestGet({ env }) {
  if (!env.DB) return jsonResponse({ error: 'D1 Binding "DB" fehlt' }, 503);

  await env.DB.prepare('CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT)').run();
  const { results } = await env.DB
    .prepare("SELECT key, value FROM settings WHERE key IN ('fees', 'liveStatus')")
    .all();

  const data = {};
  (results || []).forEach(r => { data[r.key] = parseValue(r.value); });
  return jsonResponse({ data });
}
