/**
 * Cloudflare Pages Function: POST /api/submit
 * Public case submission. Server assigns ID + Aktenzeichen, stores evidence,
 * and sends the Discord notification (webhook URL never leaves the server).
 */

const MAX_FILES = 10;
const MAX_FILE_DATA_CHARS = 1_900_000;
const DEFAULT_FIRST_FEE = 1000;

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
  });
}

const clean = (v, max) => String(v ?? '').trim().slice(0, max);

function parseValue(raw) {
  try { return JSON.parse(raw); } catch { return raw; }
}

function caseTypeCode(caseType) {
  if (caseType.includes('Straf')) return 'StR';
  if (caseType.includes('Polizei') || caseType.includes('Dienst')) return 'PolR';
  if (caseType.includes('Zivil') || caseType.includes('Schaden')) return 'Ziv';
  if (caseType.includes('Waffen') || caseType.includes('Lizenz')) return 'WaffR';
  if (caseType.includes('Dienstaufsicht')) return 'IAD';
  return 'Allg';
}

async function nextAktenzeichen(db, caseType) {
  const yearShort = new Date().getFullYear().toString().slice(-2);
  const regex = new RegExp(`^(\\d+)/${yearShort}\\s`);
  const { results } = await db.prepare('SELECT az FROM cases').all();

  let highest = 100;
  (results || []).forEach(r => {
    const m = String(r.az || '').match(regex);
    if (m) highest = Math.max(highest, parseInt(m[1], 10));
  });
  return `${highest + 1}/${yearShort} ${caseTypeCode(caseType)}`;
}

async function sendDiscord(webhookUrl, c) {
  const isUrgent = c.securityLevel === 'notfall';
  const payload = {
    username: 'Kanzlei Dr. Lars Baumann — Fallregister',
    embeds: [{
      title: isUrgent ? '🚨 EILMANDAT / GEWAHRSAMSEINSATZ BERLIN' : '⚖️ Neues Mandat im Kanzleiregister eingereicht',
      description: 'Ein neuer Sachverhalt wurde über das Kanzleiportal Berlin eingereicht.',
      color: isUrgent ? 0xef4444 : 0xd4af37,
      fields: [
        { name: 'Aktenzeichen', value: `\`${c.az}\``, inline: true },
        { name: 'Rechtsgebiet', value: c.caseType || '—', inline: true },
        { name: 'Priorität', value: isUrgent ? '🚨 **HOCH (GEWAHRSAM)**' : 'Normal', inline: true },
        { name: 'Mandant', value: c.clientName || '—', inline: true },
        { name: 'Kontakt', value: c.clientPhone || '—', inline: true },
        { name: 'Gegenseite', value: c.opponent || '—', inline: true },
        { name: 'Sachverhalt', value: (c.description || '—').slice(0, 400), inline: false },
        { name: 'Beweismittel', value: `${c.filesCount} Datei(en) gesichert`, inline: true }
      ],
      footer: { text: 'Kanzlei Dr. jur. Lars Baumann • Kurfürstendamm 182, 10707 Berlin' },
      timestamp: new Date().toISOString()
    }]
  };

  await fetch(webhookUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
}

export async function onRequestPost({ request, env, waitUntil }) {
  if (!env.DB) return jsonResponse({ error: 'D1 Binding "DB" fehlt' }, 503);

  let body;
  try { body = await request.json(); } catch { return jsonResponse({ error: 'Ungültige Anfrage' }, 400); }

  // [SERVER] Validate untrusted input
  const clientName = clean(body.clientName, 120);
  const clientPhone = clean(body.clientPhone, 40);
  const caseType = clean(body.caseType, 100);
  const opponent = clean(body.opponent, 160);
  const incidentDate = clean(body.incidentDate, 160);
  const description = clean(body.description, 8000);
  const demands = clean(body.demands, 2000);
  const isUrgent = body.isUrgent === true;

  if (!clientName || !clientPhone || !caseType || !description) {
    return jsonResponse({ error: 'Pflichtfelder fehlen' }, 400);
  }

  const files = Array.isArray(body.files) ? body.files.slice(0, MAX_FILES) : [];
  for (const f of files) {
    if (typeof f?.data !== 'string' || !f.data.startsWith('data:') || f.data.length > MAX_FILE_DATA_CHARS) {
      return jsonResponse({ error: `Datei "${clean(f?.name, 80)}" ist ungültig oder zu groß (max. ca. 1,4 MB)` }, 413);
    }
  }

  const az = await nextAktenzeichen(env.DB, caseType);
  const caseId = `case_${Date.now()}_${crypto.randomUUID().slice(0, 8)}`;
  const now = new Date().toISOString();

  const { results: feeRows } = await env.DB.prepare("SELECT value FROM settings WHERE key = 'fees'").all();
  const fees = feeRows?.[0] ? parseValue(feeRows[0].value) : null;
  const firstFee = Number(fees?.erstberatung) || DEFAULT_FIRST_FEE;

  const newCase = {
    id: caseId, az, clientName, clientPhone, opponent, caseType,
    status: 'Eingereicht', incidentDate, description, demands,
    notes: isUrgent ? '🚨 EILMANDAT: Mandant meldet akuten Polizeigewahrsam / Festnahme in Berlin!' : '',
    securityLevel: isUrgent ? 'notfall' : 'normal',
    deadlineTimestamp: isUrgent ? Date.now() + 24 * 3600 * 1000 : null,
    filesCount: files.length
  };

  const statements = [
    env.DB.prepare(`
      INSERT INTO cases (
        id, az, clientName, clientPhone, opponent, caseType, status,
        incidentDate, description, demands, notes, witnesses, schriftsatz,
        securityLevel, deadlineTimestamp, markers,
        feeGrundgebuehr, feeVerfahrensgebuehr, feeTerminsgebuehr,
        createdAt, filesCount
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', '', ?, ?, '[]', ?, 0, 0, ?, ?)
    `).bind(
      caseId, az, clientName, clientPhone, opponent, caseType, 'Eingereicht',
      incidentDate, description, demands, newCase.notes,
      newCase.securityLevel, newCase.deadlineTimestamp, firstFee, now, files.length
    ),
    ...files.map(f => {
      const type = clean(f.type, 100) || 'application/octet-stream';
      const category = type.startsWith('image/') ? 'image' : type.startsWith('video/') ? 'video' : 'document';
      return env.DB.prepare(`
        INSERT INTO files (id, caseId, name, type, category, size, data, uploadedAt)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `).bind(
        `file_${Date.now()}_${crypto.randomUUID().slice(0, 8)}`,
        caseId, clean(f.name, 200) || 'Anlage', type, category,
        Number(f.size) || 0, f.data, now
      );
    })
  ];

  await env.DB.batch(statements);

  const { results: hookRows } = await env.DB.prepare("SELECT value FROM settings WHERE key = 'webhook'").all();
  const webhookUrl = hookRows?.[0] ? String(parseValue(hookRows[0].value) || '') : '';
  if (/^https:\/\/(discord|discordapp)\.com\/api\/webhooks\//.test(webhookUrl)) {
    waitUntil(sendDiscord(webhookUrl, newCase).catch(() => {}));
  }

  return jsonResponse({ ok: true, az, filesCount: files.length });
}
