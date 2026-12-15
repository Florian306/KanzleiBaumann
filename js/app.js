/**
 * Main Application Controller (Modular Edition)
 * Kanzlei Dr. jur. Lars Baumann – Berlin
 */

class KanzleiApp {
  constructor() {
    this.storage = new StorageService();
    this.storageKey = 'kanzlei_lars_baumann_berlin_cases_v4';
    this.feesKey = 'kanzlei_lars_baumann_fees_v1';
    this.webhookKey = 'kanzlei_lars_baumann_discord_webhook_v1';
    this.authKey = 'kanzlei_lars_baumann_session_token';

    this.currentView = 'portal';
    this.currentCaseId = null;
    this.currentDetailTab = 'stammdaten';

    this.fees = this.loadFees();
    this.discordWebhookUrl = localStorage.getItem(this.webhookKey) || '';
    this.cases = this.loadCases();
    this.pubSelectedFiles = []; // Temporary storage for public case submission attachments
    this.clearDemoCasesOnce(); // Remove legacy demo cases if user desires clean live database
  }

  init() {
    this.updateClock();
    setInterval(() => this.updateClock(), 1000);

    // Dynamic rendering of modular components
    if (typeof ModalComponents !== 'undefined') {
      ModalComponents.renderAllModals();
    }
    this.renderPublicFees();
    this.renderFAQ();
    this.renderCasesTable();
    this.updateMetrics();
    this.updateAzPreview();
    if (typeof InternaModules !== 'undefined') {
      InternaModules.init();
    }
    this.syncFromCloud();
  }

  getSessionToken() {
    const token = sessionStorage.getItem(this.authKey) || '';
    const exp = Number(token.split('.')[0]);
    if (!token || !Number.isFinite(exp) || exp < Date.now()) return null;
    return token;
  }

  async apiFetch(url, options = {}) {
    const token = this.getSessionToken();
    const headers = { ...(options.headers || {}) };
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetch(url, { ...options, headers });
    if (res.status === 401 && token) this.handleSessionExpired();
    return res;
  }

  handleSessionExpired() {
    if (!sessionStorage.getItem(this.authKey)) return;
    this.clearLocalCaseCache();
    sessionStorage.removeItem(this.authKey);
    this.showToast('Sitzung abgelaufen. Bitte erneut anmelden.', 'error');
    this.navigate('portal');
  }

  clearLocalCaseCache() {
    localStorage.removeItem(this.storageKey);
    localStorage.removeItem(this.webhookKey);
    if (typeof InternaModules !== 'undefined' && InternaModules.keys) {
      ['appointments', 'finances', 'todos'].forEach(k => {
        if (InternaModules.keys[k]) localStorage.removeItem(InternaModules.keys[k]);
      });
    }
    this.cases = [];
    this.discordWebhookUrl = '';
  }

  async syncPublicData() {
    try {
      const res = await fetch('/api/public');
      if (!res.ok) return;
      const { data } = await res.json();
      if (data?.fees) {
        this.fees = { ...DEFAULT_FEES, ...data.fees };
        localStorage.setItem(this.feesKey, JSON.stringify(this.fees));
        this.renderPublicFees();
      }
      if (data?.liveStatus && typeof InternaModules !== 'undefined') {
        localStorage.setItem(InternaModules.keys.status, data.liveStatus);
        InternaModules.init();
      }
    } catch (e) { /* Offline */ }
  }

  async syncFromCloud() {
    if (!this.getSessionToken()) {
      this.clearLocalCaseCache();
      this.renderCasesTable();
      this.updateMetrics();
      return this.syncPublicData();
    }

    try {
      const [casesRes, internaRes] = await Promise.all([
        this.apiFetch('/api/cases'),
        this.apiFetch('/api/interna')
      ]);

      if (casesRes.ok) {
        const data = await casesRes.json();
        if (Array.isArray(data.cases)) {
          this.cases = data.cases;
          localStorage.setItem(this.storageKey, JSON.stringify(this.cases));
          this.renderCasesTable();
          this.updateMetrics();
          this.updateAzPreview();
        }
      }

      if (internaRes.ok) {
        const { data } = await internaRes.json();
        if (data) {
          if (data.fees) {
            this.fees = { ...DEFAULT_FEES, ...data.fees };
            localStorage.setItem(this.feesKey, JSON.stringify(this.fees));
            this.renderPublicFees();
          }
          if (data.webhook !== undefined) {
            this.discordWebhookUrl = data.webhook;
            localStorage.setItem(this.webhookKey, data.webhook);
          }
          if (typeof InternaModules !== 'undefined') {
            if (data.appointments) localStorage.setItem(InternaModules.keys.appointments, JSON.stringify(data.appointments));
            if (data.finances) localStorage.setItem(InternaModules.keys.finances, JSON.stringify(data.finances));
            if (data.todos) localStorage.setItem(InternaModules.keys.todos, JSON.stringify(data.todos));
            if (data.liveStatus) localStorage.setItem(InternaModules.keys.status, data.liveStatus);
            InternaModules.init();
          }
          if (Array.isArray(this.cases)) {
            this.cases.forEach(c => {
              const pKey = 'pleadings_' + c.id;
              if (Array.isArray(data[pKey]) && data[pKey].length > 0) {
                c.pleadingsHistory = data[pKey];
              }
              const eKey = 'evidenceNotes_' + c.id;
              if (data[eKey] && typeof data[eKey] === 'object') {
                c.evidenceNotes = data[eKey];
              }
            });
            localStorage.setItem(this.storageKey, JSON.stringify(this.cases));
          }
        }
      }
    } catch (e) {
      // Offline / Local mode: silently use localStorage
    }
  }

  async syncCaseToCloud(c) {
    if (!c) return;
    try {
      const res = await this.apiFetch('/api/cases', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(c)
      });
      if (!res.ok) {
        const errText = await res.text();
        console.error('Cloud sync failed:', res.status, errText);
        this.showToast(`DB-Fehler (${res.status}) beim Speichern!`, 'error');
      }
    } catch (e) {
      console.error('Cloud sync error:', e);
    }
  }

  async syncSettingToCloud(key, value) {
    try {
      await this.apiFetch('/api/interna', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key, value })
      });
    } catch (e) { /* Ignore offline */ }
  }

  updateClock() {
    const el = document.getElementById('systemTime');
    if (!el) return;
    const now = new Date();
    const dStr = now.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
    const tStr = now.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    el.textContent = `BERLIN • ${dStr} • ${tStr} UHR`;
  }

  // --- GEBÜHRENORDNUNG (DYNAMISCH & MODULAR) ---
  loadFees() {
    try {
      const raw = localStorage.getItem(this.feesKey);
      if (raw) return { ...DEFAULT_FEES, ...JSON.parse(raw) };
    } catch (e) {
      console.error('Fees loading error:', e);
    }
    return { ...DEFAULT_FEES };
  }

  saveFees(newFees) {
    this.fees = { ...this.fees, ...newFees };
    localStorage.setItem(this.feesKey, JSON.stringify(this.fees));
    this.renderPublicFees();
    this.showToast('Kanzlei-Gebührensätze aktualisiert!', 'success');
  }

  renderPublicFees() {
    const container = document.getElementById('feesDynamicContainer');
    if (!container || typeof FEE_GROUPS === 'undefined') return;

    const formatEuro = (num) => new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }).format(num);

    let html = '<div style="max-width: 860px; margin: 0 auto; background: #12151e; border: 1px solid rgba(255,255,255,0.07); border-top: 2px solid rgba(197, 160, 89, 0.5); border-radius: 10px; padding: 28px 32px;">';
    FEE_GROUPS.forEach((group, gIdx) => {
      html += `
        <div style="${gIdx > 0 ? 'margin-top: 30px;' : ''}">
          <h3 style="font-size: 0.95rem; text-transform: uppercase; letter-spacing: 0.08em; color: #dfbe78; border-bottom: 1px solid rgba(197, 160, 89, 0.25); padding-bottom: 8px; margin: 0 0 6px 0;">
            ${group.title}
          </h3>
          <div>
            ${group.items.map((item, idx) => {
        const val = this.fees[item.id] || 0;
        let displayPrice = formatEuro(val);
        if (item.isPercent) displayPrice = `+${val} %`;
        else if (item.suffix) displayPrice = `${formatEuro(val)}${item.suffix}`;

        return `
                <div style="display: flex; justify-content: space-between; align-items: baseline; gap: 20px; padding: 12px 4px; ${idx < group.items.length - 1 ? 'border-bottom: 1px solid rgba(255,255,255,0.05);' : ''}">
                  <div>
                    <div style="font-size: 0.95rem; font-weight: 600; color: #f1f5f9;">${item.title}</div>
                    <div style="font-size: 0.82rem; color: #94a3b8; margin-top: 2px;">${item.desc}</div>
                  </div>
                  <div id="fee-${item.id}" style="font-family: var(--font-mono); font-size: 0.98rem; font-weight: 700; color: #dfbe78; white-space: nowrap;">
                    ${displayPrice}
                  </div>
                </div>
              `;
      }).join('')}
          </div>
        </div>
      `;
    });

    html += `
      <div style="margin-top: 28px; padding-top: 16px; border-top: 1px solid rgba(255,255,255,0.08); font-size: 0.82rem; color: #94a3b8; line-height: 1.6;">
        <strong style="color: #e2e8f0;">Hinweis zu Zahlungsmodalitäten:</strong> Alle genannten Beträge verstehen sich als feste Pauschalen inkl. 19 % gesetzl. USt. nach Mandatsannahme. Die Abrechnung erfolgt ausschließlich per offizieller Rechnungsüberweisung — Barzahlungen sind ausgeschlossen.
      </div>
    </div>`;

    container.innerHTML = html;
  }

  // --- FAQ RENDERING ---
  renderFAQ() {
    const container = document.getElementById('faqAccordionContainer');
    if (!container || typeof FAQ_ITEMS === 'undefined') return;

    container.innerHTML = FAQ_ITEMS.map((faq, idx) => `
      <div class="faq-item" id="faqItem-${idx}">
        <div class="faq-question" onclick="app.toggleFAQ(${idx})">
          <span>${faq.q}</span>
          <span class="faq-icon" id="faqIcon-${idx}">+</span>
        </div>
        <div class="faq-answer" id="faqAnswer-${idx}">
          <p>${faq.a}</p>
        </div>
      </div>
    `).join('');
  }

  toggleFAQ(idx) {
    const answer = document.getElementById(`faqAnswer-${idx}`);
    const icon = document.getElementById(`faqIcon-${idx}`);
    const item = document.getElementById(`faqItem-${idx}`);
    if (!answer || !icon || !item) return;

    const isOpen = item.classList.contains('open');
    if (isOpen) {
      item.classList.remove('open');
      icon.textContent = '+';
      answer.style.maxHeight = null;
    } else {
      item.classList.add('open');
      icon.textContent = '−';
      answer.style.maxHeight = answer.scrollHeight + 'px';
    }
  }

  openFeeSettingsModal() {
    if (!this.isAuthenticated()) {
      this.openModal('modalPassword');
      return;
    }
    const ids = [
      'Erstberatung', 'Ausfuehrlich', 'Schriftverkehr', 'Vergleich',
      'Vertragspruefung', 'Vertragserstellung', 'Vernehmung', 'Strafverteidigung',
      'Zivilklage', 'Hauptverhandlung', 'Fahrtpauschale', 'Dringlichkeitszuschlag'
    ];
    ids.forEach(capId => {
      const lowerId = capId.toLowerCase();
      const el = document.getElementById(`inputFee${capId}`);
      if (el) el.value = this.fees[lowerId] || DEFAULT_FEES[lowerId] || 0;
    });

    const whInput = document.getElementById('inputDiscordWebhook');
    if (whInput) whInput.value = this.discordWebhookUrl;

    this.openModal('modalEditFees');
  }

  handleSaveFees(e) {
    e.preventDefault();
    const updated = {
      erstberatung: parseFloat(document.getElementById('inputFeeErstberatung')?.value) || 1000,
      ausfuehrlich: parseFloat(document.getElementById('inputFeeAusfuehrlich')?.value) || 2500,
      schriftverkehr: parseFloat(document.getElementById('inputFeeSchriftverkehr')?.value) || 4000,
      vergleich: parseFloat(document.getElementById('inputFeeVergleich')?.value) || 6000,
      vertragspruefung: parseFloat(document.getElementById('inputFeeVertragspruefung')?.value) || 3500,
      vertragserstellung: parseFloat(document.getElementById('inputFeeVertragserstellung')?.value) || 5000,
      vernehmung: parseFloat(document.getElementById('inputFeeVernehmung')?.value) || 7500,
      strafverteidigung: parseFloat(document.getElementById('inputFeeStrafverteidigung')?.value) || 12000,
      zivilklage: parseFloat(document.getElementById('inputFeeZivilklage')?.value) || 10000,
      hauptverhandlung: parseFloat(document.getElementById('inputFeeHauptverhandlung')?.value) || 15000,
      fahrtpauschale: parseFloat(document.getElementById('inputFeeFahrtpauschale')?.value) || 1500,
      dringlichkeitszuschlag: parseFloat(document.getElementById('inputFeeDringlichkeitszuschlag')?.value) || 50
    };
    this.saveFees(updated);

    const whInput = document.getElementById('inputDiscordWebhook');
    if (whInput) {
      this.discordWebhookUrl = whInput.value.trim();
      localStorage.setItem(this.webhookKey, this.discordWebhookUrl);
    }

    this.closeModal('modalEditFees');
  }

  // --- PERSISTENCE ---
  loadCases() {
    try {
      const raw = localStorage.getItem(this.storageKey);
      if (raw) return JSON.parse(raw);
    } catch (e) {
      console.error('Failed to load cases:', e);
    }
    return [];
  }

  saveCases(changedCase = null) {
    try {
      localStorage.setItem(this.storageKey, JSON.stringify(this.cases));
      this.updateMetrics();
      if (changedCase) this.syncCaseToCloud(changedCase);
    } catch (e) {
      console.error('Failed to save cases:', e);
      this.showToast('Speicherfehler (LocalStorage Limit)!', 'error');
    }
  }

  generateJuridicalAktenzeichen(caseType) {
    const yearShort = new Date().getFullYear().toString().slice(-2);

    let code = 'Allg';
    if (caseType.includes('Straf')) code = 'StR';
    else if (caseType.includes('Polizei') || caseType.includes('Dienst')) code = 'PolR';
    else if (caseType.includes('Zivil') || caseType.includes('Schaden')) code = 'Ziv';
    else if (caseType.includes('Waffen') || caseType.includes('Lizenz')) code = 'WaffR';
    else if (caseType.includes('Dienstaufsicht')) code = 'IAD';

    let highestNum = 100;
    const regex = new RegExp(`^(\\d+)/${yearShort}\\s`);

    this.cases.forEach(c => {
      if (c.az) {
        const match = c.az.match(regex);
        if (match) {
          const num = parseInt(match[1], 10);
          if (num > highestNum) highestNum = num;
        }
      }
    });

    const nextNum = highestNum + 1;
    return `${nextNum}/${yearShort} ${code}`;
  }

  clearDemoCasesOnce() {
    // Filter out the initial 3 demo mock cases (Alexander Wendt, Miriam Al-Hassan, SpreeLogistik)
    const demoIds = ['case_berlin_01', 'case_berlin_02', 'case_berlin_03'];
    const hasDemo = this.cases.some(c => demoIds.includes(c.id));
    if (hasDemo) {
      this.cases = this.cases.filter(c => !demoIds.includes(c.id));
      this.saveCases();
    }
  }

  // --- NAVIGATION ---
  navigate(viewId) {
    document.querySelectorAll('.view-section').forEach(sec => sec.classList.remove('active'));
    document.querySelectorAll('.nav-btn').forEach(btn => btn.classList.remove('active'));

    const targetSec = document.getElementById(`view-${viewId}`);
    const targetNav = document.getElementById(`nav-${viewId}`);

    if (targetSec) targetSec.classList.add('active');
    if (targetNav) targetNav.classList.add('active');

    this.currentView = viewId;
    window.scrollTo({ top: 0, behavior: 'smooth' });

    if (viewId === 'dashboard') {
      this.renderCasesTable();
      this.updateMetrics();
    }
  }

  scrollToSection(sectionId) {
    if (this.currentView !== 'portal') {
      this.navigate('portal');
      setTimeout(() => {
        const el = document.getElementById(sectionId);
        if (el) el.scrollIntoView({ behavior: 'smooth' });
      }, 150);
    } else {
      const el = document.getElementById(sectionId);
      if (el) el.scrollIntoView({ behavior: 'smooth' });
    }
  }

  // --- AUTHENTICATION ---
  isAuthenticated() {
    return this.getSessionToken() !== null;
  }

  openInternalPortal() {
    if (this.isAuthenticated()) {
      this.navigate('dashboard');
    } else {
      this.openModal('modalPassword');
    }
  }

  async handleAuthSubmit(e) {
    e.preventDefault();
    const pwInput = document.getElementById('authPassword');
    const errBox = document.getElementById('authErrorMsg');
    const submitBtn = e.target.querySelector('button[type="submit"]');
    if (submitBtn) submitBtn.disabled = true;

    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: pwInput.value })
      });
      const json = await res.json().catch(() => ({}));

      if (res.ok && json.token) {
        sessionStorage.setItem(this.authKey, json.token);
        this.closeModal('modalPassword');
        pwInput.value = '';
        errBox.style.display = 'none';
        this.showToast('Angemeldet: Dr. jur. Lars Baumann (Berlin)', 'success');
        await this.syncFromCloud();
        this.navigate('dashboard');
      } else {
        errBox.textContent = res.status === 503
          ? 'Server nicht konfiguriert (ADMIN_PASSWORD fehlt).'
          : 'Falsches Passwort! Zugriff verweigert.';
        errBox.style.display = 'block';
        pwInput.focus();
      }
    } catch (err) {
      errBox.textContent = 'Server nicht erreichbar.';
      errBox.style.display = 'block';
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
  }

  lockInternalPortal() {
    sessionStorage.removeItem(this.authKey);
    this.clearLocalCaseCache();
    this.renderCasesTable();
    this.updateMetrics();
    this.showToast('Kanzlei-Interna gesperrt.', 'info');
    this.navigate('portal');
  }

  // --- CASE SUBMISSION (WITH EVIDENCE / ATTACHMENTS & URGENCY) ---
  updateAzPreview() {
    const select = document.getElementById('pubCaseType');
    const badge = document.getElementById('pubAzPreviewCode');
    if (!select || !badge) return;

    const caseType = select.value;
    const previewAz = this.generateJuridicalAktenzeichen(caseType);
    badge.textContent = previewAz;
  }

  toggleUrgencyMode(isUrgent) {
    const card = document.getElementById('urgencyToggleCard');
    if (!card) return;
    if (isUrgent) {
      card.classList.add('active-urgent');
      this.showToast('🚨 Eilmodus aktiviert: Sofortige Prioritätsprüfung für Gewahrsamsfälle.', 'warning');
    } else {
      card.classList.remove('active-urgent');
    }
  }

  async sendDiscordWebhookNotification(caseData) {
    if (!this.discordWebhookUrl) return;

    try {
      const isUrgent = caseData.securityLevel === 'notfall';
      const color = isUrgent ? 0xef4444 : 0xd4af37; // Red or Gold

      const payload = {
        username: "Kanzlei Dr. Lars Baumann — Fallregister",
        avatar_url: "https://raw.githubusercontent.com/Florian306/KanzleiBaumann/main/assets/seal.png",
        embeds: [
          {
            title: isUrgent ? "🚨 EILMANDAT / GEWAHRSAMSEINSATZ BERLIN" : "⚖️ Neues Mandat im Kanzleiregister eingereicht",
            description: `Ein neuer Sachverhalt wurde über das Kanzleiportal Berlin eingereicht.`,
            color: color,
            fields: [
              { name: "Aktenzeichen", value: `\`${caseData.az}\``, inline: true },
              { name: "Rechtsgebiet", value: caseData.caseType, inline: true },
              { name: "Priorität", value: isUrgent ? "🚨 **HOCH (GEWAHRSAM)**" : "Normal", inline: true },
              { name: "Mandant", value: caseData.clientName, inline: true },
              { name: "Kontakt / Funk", value: caseData.clientPhone, inline: true },
              { name: "Gegenseite", value: caseData.opponent, inline: true },
              { name: "Tatort / Vorfall", value: caseData.incidentDate || "Berlin", inline: false },
              { name: "Sachverhalt", value: (caseData.description.length > 400 ? caseData.description.substring(0, 397) + "..." : caseData.description), inline: false },
              { name: "Beweismittel", value: `${caseData.filesCount} Datei(en) in Kanzleidatenbank gesichert`, inline: true }
            ],
            footer: {
              text: "Kanzlei Dr. jur. Lars Baumann • Kurfürstendamm 182, 10707 Berlin"
            },
            timestamp: new Date().toISOString()
          }
        ]
      };

      await fetch(this.discordWebhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
    } catch (err) {
      console.warn('Discord webhook notification could not be sent:', err);
    }
  }

  handlePubDragOver(e) {
    e.preventDefault();
    e.stopPropagation();
    const zone = document.getElementById('pubDropzone');
    if (zone) zone.classList.add('dragover');
  }

  handlePubDragLeave(e) {
    e.preventDefault();
    e.stopPropagation();
    const zone = document.getElementById('pubDropzone');
    if (zone) zone.classList.remove('dragover');
  }

  handlePubDrop(e) {
    e.preventDefault();
    e.stopPropagation();
    const zone = document.getElementById('pubDropzone');
    if (zone) zone.classList.remove('dragover');

    const files = e.dataTransfer.files;
    if (files && files.length > 0) {
      this.addPublicFiles(files);
    }
  }

  handlePubFileInput(e) {
    const files = e.target.files;
    if (files && files.length > 0) {
      this.addPublicFiles(files);
    }
    // reset input so same file can be selected again if needed
    e.target.value = '';
  }

  addPublicFiles(files) {
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      // Avoid duplicate names in same upload session
      if (!this.pubSelectedFiles.some(f => f.name === file.name && f.size === file.size)) {
        this.pubSelectedFiles.push(file);
      }
    }
    this.renderPubSelectedFilesList();
  }

  removePubFile(index) {
    this.pubSelectedFiles.splice(index, 1);
    this.renderPubSelectedFilesList();
  }

  renderPubSelectedFilesList() {
    const listContainer = document.getElementById('pubSelectedFilesList');
    if (!listContainer) return;

    if (this.pubSelectedFiles.length === 0) {
      listContainer.style.display = 'none';
      listContainer.innerHTML = '';
      return;
    }

    listContainer.style.display = 'flex';
    listContainer.innerHTML = `
      <div class="pub-files-header">
        <span>Ausgewählte Beweismittel (${this.pubSelectedFiles.length}):</span>
        <button type="button" class="btn btn-secondary btn-sm" onclick="app.clearPubFiles()">Alle entfernen</button>
      </div>
      <div class="pub-files-chips">
        ${this.pubSelectedFiles.map((file, idx) => {
      let icon = '📄';
      if (file.type.startsWith('image/')) icon = '📸';
      else if (file.type.startsWith('video/')) icon = '🎥';
      return `
            <div class="pub-file-chip">
              <span class="pub-chip-icon">${icon}</span>
              <span class="pub-chip-name" title="${this.escapeHtml(file.name)}">${this.escapeHtml(file.name)}</span>
              <span class="pub-chip-size">(${this.formatFileSize(file.size)})</span>
              <button type="button" class="pub-chip-remove" onclick="app.removePubFile(${idx})">✕</button>
            </div>
          `;
    }).join('')}
      </div>
    `;
  }

  clearPubFiles() {
    this.pubSelectedFiles = [];
    this.renderPubSelectedFilesList();
  }

  async handlePublicSubmit(e) {
    e.preventDefault();

    const submitBtn = document.getElementById('btnSubmitCase');
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.innerHTML = '<span>Akte & Beweise werden übertragen...</span>';
    }

    const clientName = document.getElementById('pubClientName').value.trim();
    const clientPhone = document.getElementById('pubClientPhone').value.trim();
    const caseType = document.getElementById('pubCaseType').value;
    const opponent = document.getElementById('pubOpponent').value.trim();
    const incidentDate = document.getElementById('pubIncidentDate').value.trim();
    const description = document.getElementById('pubDescription').value.trim();
    const demands = document.getElementById('pubDemands').value.trim();
    const isUrgent = document.getElementById('pubIsUrgent')?.checked || false;

    const newAz = this.generateJuridicalAktenzeichen(caseType);
    const caseId = 'case_' + Date.now() + '_' + Math.random().toString(36).substr(2, 5);

    // Save attached evidence files into IndexedDB
    let attachedFilesCount = 0;
    if (this.pubSelectedFiles && this.pubSelectedFiles.length > 0) {
      for (const file of this.pubSelectedFiles) {
        let category = 'document';
        if (file.type.startsWith('image/')) category = 'image';
        else if (file.type.startsWith('video/')) category = 'video';

        try {
          const base64Data = await this.readFileAsDataURL(file);
          const fileRecord = {
            id: 'file_' + Date.now() + '_' + Math.random().toString(36).substr(2, 6),
            caseId: caseId,
            name: file.name,
            type: file.type || 'application/octet-stream',
            category: category,
            size: file.size,
            data: base64Data,
            uploadedAt: new Date().toISOString()
          };
          await this.storage.saveFile(fileRecord);
          attachedFilesCount++;
        } catch (err) {
          console.error('Error saving public submission attachment:', err);
        }
      }
    }

    const newCase = {
      id: caseId,
      az: newAz,
      clientName,
      clientPhone,
      opponent,
      caseType,
      status: 'Eingereicht',
      incidentDate,
      description,
      demands,
      notes: isUrgent ? '🚨 EILMANDAT: Mandant meldet akuten Polizeigewahrsam / Festnahme in Berlin!' : '',
      witnesses: '',
      schriftsatz: '',
      securityLevel: isUrgent ? 'notfall' : 'normal',
      deadlineTimestamp: isUrgent ? (Date.now() + (24 * 3600 * 1000)) : null,
      markers: [],
      feeGrundgebuehr: this.fees.erstberatung || 1000,
      feeVerfahrensgebuehr: 0,
      feeTerminsgebuehr: 0,
      createdAt: new Date().toISOString(),
      filesCount: attachedFilesCount
    };

    this.cases.unshift(newCase);
    this.saveCases(newCase);

    // Trigger async Discord webhook notification (if configured)
    this.sendDiscordWebhookNotification(newCase);

    // Reset form, urgency switch and file cache
    document.getElementById('publicCaseForm').reset();
    this.toggleUrgencyMode(false);
    this.clearPubFiles();
    this.updateAzPreview();

    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.innerHTML = '<span>Akte registrieren & Aktenzeichen anfordern</span><span class="arrow">✓</span>';
    }

    const filesMsg = attachedFilesCount > 0 ? ` (${attachedFilesCount} Beweismittel gesichert)` : '';
    this.showToast(`Fall eingereicht! Aktenzeichen: ${newAz}${filesMsg}`, 'success');

    const azBox = document.getElementById('successModalAz');
    const descBox = document.getElementById('successModalDesc');
    if (azBox) azBox.textContent = newAz;
    if (descBox) {
      const attachInfo = attachedFilesCount > 0
        ? `<br><br>Es wurden <strong>${attachedFilesCount} Beweismittel (Fotos/Videos/Dokumente)</strong> revisionssicher in Ihrer Akte hinterlegt.`
        : '';
      descBox.innerHTML = `Ihre Akte für <strong>${this.escapeHtml(clientName)}</strong> wurde verbindlich im Berliner Kanzleiregister aufgenommen.${attachInfo}<br><br>Es gilt die Kanzleiordnung („Wer zuerst kommt, mahlt zuerst“). Wir setzen uns unter <strong>${this.escapeHtml(clientPhone)}</strong> mit Ihnen in Verbindung.`;
    }
    this.openModal('modalSubmissionSuccess');

    this.navigate('portal');
  }

  openNewCaseModal() {
    this.openModal('modalNewCase');
  }

  handleCreateCaseModal(e) {
    e.preventDefault();
    const clientName = document.getElementById('mClientName').value.trim();
    const clientPhone = document.getElementById('mClientPhone').value.trim();
    const opponent = document.getElementById('mOpponent').value.trim();
    const caseType = document.getElementById('mCaseType').value;
    const status = document.getElementById('mStatus').value;
    const incidentDate = document.getElementById('mIncidentDate').value.trim();
    const description = document.getElementById('mDescription').value.trim();

    const newAz = this.generateJuridicalAktenzeichen(caseType);
    const newCase = {
      id: 'case_' + Date.now(),
      az: newAz,
      clientName,
      clientPhone,
      opponent,
      caseType,
      status,
      incidentDate: incidentDate || 'Berlin',
      description,
      demands: '',
      notes: '',
      witnesses: '',
      schriftsatz: '',
      securityLevel: 'normal',
      deadlineTimestamp: null,
      markers: [],
      feeGrundgebuehr: 1000,
      feeVerfahrensgebuehr: 4000,
      feeTerminsgebuehr: 0,
      createdAt: new Date().toISOString(),
      filesCount: 0
    };

    this.cases.unshift(newCase);
    this.saveCases(newCase);

    this.closeModal('modalNewCase');
    this.showToast(`Akte ${newAz} angelegt!`, 'success');
    this.openCaseDetail(newCase.id);
  }

  // --- BÜRGER STATUS TRACKER ---
  handlePublicTracker(e) {
    e.preventDefault();
    const azInput = document.getElementById('trackerInputAz').value.trim().toLowerCase();
    const phoneInput = document.getElementById('trackerInputPhone').value.trim().toLowerCase();
    const resBox = document.getElementById('trackerResultBox');
    const errBox = document.getElementById('trackerErrorMsg');

    const found = this.cases.find(c => {
      const matchAz = c.az.toLowerCase().replace(/\s+/g, '') === azInput.replace(/\s+/g, '');
      const matchPhone = c.clientPhone.toLowerCase().includes(phoneInput) || phoneInput.length === 0;
      return matchAz && matchPhone;
    });

    if (found) {
      errBox.style.display = 'none';
      resBox.style.display = 'block';

      document.getElementById('trackClientName').textContent = found.clientName;
      document.getElementById('trackAz').textContent = found.az;
      document.getElementById('trackOpponent').textContent = found.opponent;
      document.getElementById('trackStatusText').textContent = found.status;

      const step1 = document.getElementById('trackStep1');
      const step2 = document.getElementById('trackStep2');
      const step3 = document.getElementById('trackStep3');
      const step4 = document.getElementById('trackStep4');

      [step1, step2, step3, step4].forEach(s => s.className = 'tracker-step');
      step1.classList.add('completed');

      if (found.status === 'Eingereicht') {
        step1.classList.add('active');
      } else if (found.status === 'In Bearbeitung') {
        step2.classList.add('completed', 'active');
      } else if (found.status === 'Vor Gericht') {
        step2.classList.add('completed');
        step3.classList.add('completed', 'active');
      } else if (found.status === 'Archiviert') {
        step2.classList.add('completed');
        step3.classList.add('completed');
        step4.classList.add('completed', 'active');
      }
    } else {
      resBox.style.display = 'none';
      errBox.style.display = 'block';
    }
  }

  // --- DASHBOARD TABLE ---
  updateMetrics() {
    const total = this.cases.length;
    const submitted = this.cases.filter(c => c.status === 'Eingereicht').length;
    const inProgress = this.cases.filter(c => c.status === 'In Bearbeitung').length;
    const inCourt = this.cases.filter(c => c.status === 'Vor Gericht').length;
    const archived = this.cases.filter(c => c.status === 'Archiviert').length;

    const elTotal = document.getElementById('metricTotalCases');
    const elSub = document.getElementById('metricSubmitted');
    const elProg = document.getElementById('metricInProgress');
    const elCourt = document.getElementById('metricInCourt');
    const elArch = document.getElementById('metricArchived');

    if (elTotal) elTotal.textContent = total;
    if (elSub) elSub.textContent = submitted;
    if (elProg) elProg.textContent = inProgress;
    if (elCourt) elCourt.textContent = inCourt;
    if (elArch) elArch.textContent = archived;
  }

  renderCasesTable() {
    const tbody = document.getElementById('casesTableBody');
    const emptyNotice = document.getElementById('tableEmptyNotice');
    if (!tbody) return;

    const searchVal = (document.getElementById('caseSearchInput')?.value || '').toLowerCase();
    const filterStatus = document.getElementById('filterStatus')?.value || 'ALL';
    const filterType = document.getElementById('filterType')?.value || 'ALL';
    const sortOrder = document.getElementById('sortOrder')?.value || 'newest';

    let filtered = this.cases.filter(c => {
      const matchSearch =
        c.az.toLowerCase().includes(searchVal) ||
        c.clientName.toLowerCase().includes(searchVal) ||
        c.opponent.toLowerCase().includes(searchVal) ||
        (c.description && c.description.toLowerCase().includes(searchVal));

      const matchStatus = (filterStatus === 'ALL') || (c.status === filterStatus);
      const matchType = (filterType === 'ALL') || (c.caseType === filterType);
      const hideArchived = document.getElementById('filterHideArchived')?.checked;
      const matchArchive = !hideArchived || (c.status !== 'Abgeschlossen' && c.status !== 'Archiviert');

      return matchSearch && matchStatus && matchType && matchArchive;
    });

    filtered.sort((a, b) => {
      if (sortOrder === 'newest') return new Date(b.createdAt) - new Date(a.createdAt);
      if (sortOrder === 'oldest') return new Date(a.createdAt) - new Date(b.createdAt);
      if (sortOrder === 'az_asc') return a.az.localeCompare(b.az);
      if (sortOrder === 'az_desc') return b.az.localeCompare(a.az);
      return 0;
    });

    tbody.innerHTML = '';

    if (filtered.length === 0) {
      if (emptyNotice) emptyNotice.style.display = 'block';
      return;
    } else {
      if (emptyNotice) emptyNotice.style.display = 'none';
    }

    filtered.forEach(c => {
      const tr = document.createElement('tr');
      tr.style.cursor = 'pointer';
      tr.onclick = () => this.openCaseDetail(c.id);
      const dateStr = new Date(c.createdAt).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
      const statusClass = `status-${c.status.toLowerCase().replace(/\s+/g, '-')}`;

      let secTag = '<span class="sec-level-pill sec-normal">Normal</span>';
      if (c.securityLevel === 'erhoeht') secTag = '<span class="sec-level-pill sec-erhoeht">Erhöht</span>';
      if (c.securityLevel === 'vs') secTag = '<span class="sec-level-pill sec-vs">VS-Vertraulich</span>';
      if (c.securityLevel === 'notfall') secTag = '<span class="sec-level-pill sec-notfall">🚨 EILBEDARF</span>';

      tr.innerHTML = `
        <td>
          <div class="az-badge-container">
            <span class="az-tag">${c.az}</span>
            ${secTag}
          </div>
        </td>
        <td>
          ${c.securityLevel === 'vs'
          ? `<span class="redacted-bar" title="Verschlusssache (VS § 203 StGB)">██████████</span><br><small><span class="redacted-bar">████████</span></small>`
          : `<strong style="color: var(--text-main);">${this.escapeHtml(c.clientName)}</strong><br><small style="color: var(--text-dark);">${this.escapeHtml(c.clientPhone)}</small>`}
        </td>
        <td>${c.securityLevel === 'vs' ? `<span class="redacted-bar" title="Verschlusssache">████████</span>` : this.escapeHtml(c.opponent)}</td>
        <td><span style="font-size: 0.85rem; font-weight: 500; color: var(--text-muted);">${c.caseType}</span></td>
        <td><span style="font-family: var(--font-mono); font-size: 0.82rem; color: var(--text-dark);">${dateStr}</span></td>
        <td>
          <span class="evidence-count-pill" id="badge-files-${c.id}">📁 ${c.filesCount || 0}</span>
        </td>
        <td>
          <span class="status-badge ${statusClass}">
            <span class="badge-dot"></span>
            ${c.status}
          </span>
        </td>
        <td style="text-align: right;">
          <button class="btn btn-secondary btn-sm" onclick="app.openCaseDetail('${c.id}')" title="Akte öffnen">
            <span>Öffnen ↗</span>
          </button>
        </td>
      `;

      tbody.appendChild(tr);

      this.storage.getFilesByCaseId(c.id).then(files => {
        const p = document.getElementById(`badge-files-${c.id}`);
        if (p) p.textContent = `📁 ${files.length}`;
      });
    });
  }

  // --- CASE DETAIL VIEW ---
  async openCaseDetail(caseId) {
    if (!this.isAuthenticated()) {
      this.openModal('modalPassword');
      return;
    }

    const currentCase = this.cases.find(c => c.id === caseId);
    if (!currentCase) {
      this.showToast('Akte nicht gefunden!', 'error');
      return;
    }

    this.currentCaseId = caseId;
    this.currentDetailTab = 'stammdaten';

    await this.renderCaseDetailView(currentCase);
    this.navigate('case-detail');
    this.startDeadlineCountdown(currentCase);
  }

  async renderCaseDetailView(c) {
    const container = document.getElementById('caseDetailContent');
    if (!container) return;

    const files = await this.storage.getFilesByCaseId(c.id);
    const images = files.filter(f => f.category === 'image');
    const videos = files.filter(f => f.category === 'video');
    const docs = files.filter(f => f.category === 'document');

    const statusOptions = ['Eingereicht', 'In Bearbeitung', 'Vor Gericht', 'Archiviert'];
    const secOptions = [
      { val: 'normal', label: '🟢 Normaler Vorgang' },
      { val: 'erhoeht', label: '🟡 Erhöhte Sicherheitsstufe' },
      { val: 'vs', label: '🔴 Verschlusssache (VS § 203 StGB)' }
    ];

    container.innerHTML = `
      <div class="case-subnav">
        <div class="subnav-left">
          <button class="btn btn-secondary btn-sm" onclick="app.navigate('dashboard')">
            <span>← Zurück zur Aktenübersicht</span>
          </button>
          <span style="color: var(--border-color);">|</span>
          <span style="font-family: var(--font-mono); font-size: 0.88rem; font-weight: 700; color: var(--accent-gold);">
            DIGITALES FALLBUCH BERLIN
          </span>
        </div>
        <div class="subnav-right" style="display: flex; gap: 8px;">
          <button class="btn btn-secondary btn-sm" onclick="app.exportOfficialDocument('${c.id}')">
            <span>📜 Offizieller Schriftsatz (Druck)</span>
          </button>
          <button class="btn btn-danger-outline btn-sm" onclick="app.deleteCaseConfirm('${c.id}')">
            <span>🗑️ Akte vernichten</span>
          </button>
        </div>
      </div>

      <!-- FRISTEN- & HAFT-COUNTDOWN BANNER -->
      <div class="deadline-badge-card">
        <div class="deadline-info">
          <span class="deadline-icon">⏱️</span>
          <div>
            <strong style="color: var(--text-main);">Eilbedürftigkeit & Haftprüfungsfrist (§ 128 StPO Berlin)</strong><br>
            <span style="font-size: 0.82rem; color: var(--text-muted);">Gesetzliche Vorführungsfrist beim Amtsgericht Tiergarten</span>
          </div>
        </div>
        <div style="display: flex; align-items: center; gap: 14px;">
          <div class="deadline-timer" id="deadlineClockDisplay">Keine Frist aktiv</div>
          <button class="btn btn-secondary btn-sm" onclick="app.setHaftCountdown24h('${c.id}')">+ 24h Frist starten</button>
        </div>
      </div>

      ${c.securityLevel === 'vs' ? `
        <div style="background: rgba(220, 38, 38, 0.14); border: 1px solid rgba(239, 68, 68, 0.5); border-left: 4px solid #ef4444; color: #fecaca; padding: 10px 16px; border-radius: 8px; margin-bottom: 14px; font-size: 0.86rem; display: flex; align-items: center; gap: 10px;">
          <span style="font-size: 1.1rem;">🔒</span>
          <div><strong>VERSCHLUSSSACHE (VS § 203 StGB)</strong> — Strenge anwaltliche Schweigepflicht. Keine Weitergabe an Dritte.</div>
        </div>
      ` : c.securityLevel === 'erhoeht' ? `
        <div style="background: rgba(245, 158, 11, 0.12); border: 1px solid rgba(245, 158, 11, 0.45); border-left: 4px solid #f59e0b; color: #fde68a; padding: 10px 16px; border-radius: 8px; margin-bottom: 14px; font-size: 0.86rem; display: flex; align-items: center; gap: 10px;">
          <span style="font-size: 1.1rem;">⚠️</span>
          <div><strong>ERHÖHTE SICHERHEITSSTUFE</strong> — Sensible Mandatsdaten. Zugriff nur für Kanzleileitung.</div>
        </div>
      ` : ''}

      <div class="case-main-header" style="${c.securityLevel === 'vs' ? 'border-color: rgba(239, 68, 68, 0.45);' : c.securityLevel === 'erhoeht' ? 'border-color: rgba(245, 158, 11, 0.45);' : ''}">
        <div class="case-header-info">
          <div class="case-header-az">${c.az}</div>
          <div class="case-header-meta">
            <div class="case-header-client">${this.escapeHtml(c.clientName)} <span style="font-weight: 400; font-size: 0.95rem; color: var(--text-muted);">vs. ${this.escapeHtml(c.opponent)}</span></div>
            <div class="case-header-sub">
              Erfasst am: ${new Date(c.createdAt).toLocaleDateString('de-DE')} • Rechtsgebiet: ${c.caseType} • Tel: ${(c.securityLevel === 'vs' && !(this.unredactedCases && this.unredactedCases.has(c.id))) ? '<span class="redacted-bar">████████</span>' : this.escapeHtml(c.clientPhone)}
            </div>
          </div>
        </div>

        <div style="display: flex; gap: 10px; align-items: center; flex-wrap: wrap;">
          <button type="button" class="btn btn-secondary btn-sm" onclick="InternaModules.openNewInvoiceModal(); InternaModules.fillFromCase('${c.id}');" title="Neue Honorarnote direkt für diese Akte erstellen">
            💶 Rechnung für Akte
          </button>
          <button type="button" class="btn btn-secondary btn-sm" onclick="app.exportDefenseDossier('${c.id}')" title="Komplettes Verteidigungskonvolut inkl. Beweismittelverzeichnis als PDF erstellen">
            📚 Verteidigungskonvolut (PDF)
          </button>
          <button type="button" class="btn btn-secondary btn-sm" onclick="app.exportPowerOfAttorney('${c.id}')" title="Straf- / Zivilprozessvollmacht als PDF erstellen">
            ✍️ Vollmacht (PDF)
          </button>
          ${c.securityLevel === 'vs' ? `
            <button type="button" class="btn btn-secondary btn-sm" onclick="app.toggleRedaction('${c.id}')" style="border-color: rgba(239, 68, 68, 0.45);">
              ${(this.unredactedCases && this.unredactedCases.has(c.id)) ? '🔒 Schwärzen' : '👁️ Entschwärzen'}
            </button>
          ` : ''}
          <div class="case-status-control">
            <label style="font-size: 0.82rem; font-weight: 600; color: var(--text-muted);">Status:</label>
            <select onchange="app.updateCaseStatus('${c.id}', this.value)">
              ${statusOptions.map(st => `<option value="${st}" ${c.status === st ? 'selected' : ''}>${st}</option>`).join('')}
            </select>
          </div>
          <div class="case-status-control">
            <label style="font-size: 0.82rem; font-weight: 600; color: var(--text-muted);">Sicherheit:</label>
            <select onchange="app.saveFieldChange('${c.id}', 'securityLevel', this.value); app.openCaseDetail('${c.id}');">
              ${secOptions.map(so => `<option value="${so.val}" ${(c.securityLevel || 'normal') === so.val ? 'selected' : ''}>${so.label}</option>`).join('')}
            </select>
          </div>
        </div>
      </div>

      <div class="case-tabs-nav">
        <button class="tab-link active" onclick="app.switchDetailTab('stammdaten', this)">
          <span>📋 Stammdaten & Sachverhalt</span>
        </button>
        <button class="tab-link" onclick="app.switchDetailTab('evidence', this)">
          <span>📸 Beweise & Footage (${files.length})</span>
        </button>
        <button class="tab-link" onclick="app.switchDetailTab('schriftsatz', this)">
          <span>⚖️ Schriftsätze (Berlin)</span>
        </button>
        <button class="tab-link" onclick="app.switchDetailTab('rvg', this)">
          <span>💰 RVG Gebühren & Rechnung</span>
        </button>
      </div>

      <!-- TAB 1: STAMMDATEN -->
      <div id="tab-stammdaten" class="tab-content-panel active">
        <div class="case-grid-two-col">
          <div class="case-sidebar-card">
            <div class="sidebar-title">Verfahrensdaten</div>
            <div class="stammdaten-list">
              <div class="stamm-item">
                <label>Aktenzeichen (Kanzleiregister)</label>
                <input type="text" value="${c.az}" readonly style="font-family: var(--font-mono); font-weight: 700; color: #60a5fa; background: var(--bg-input);">
              </div>
              <div class="stamm-item">
                <label>Mandant / Antragsteller</label>
                <input type="text" id="detailClientName" value="${this.escapeHtml(c.clientName)}" onchange="app.saveFieldChange('${c.id}', 'clientName', this.value)">
              </div>
              <div class="stamm-item">
                <label>Telefon / Kontakt</label>
                <input type="text" id="detailClientPhone" value="${this.escapeHtml(c.clientPhone)}" onchange="app.saveFieldChange('${c.id}', 'clientPhone', this.value)">
              </div>
              <div class="stamm-item">
                <label>Gegenseite / Berliner Behörde</label>
                <input type="text" id="detailOpponent" value="${this.escapeHtml(c.opponent)}" onchange="app.saveFieldChange('${c.id}', 'opponent', this.value)">
              </div>
              <div class="stamm-item">
                <label>Tatzeit / Vorfallort in Berlin</label>
                <input type="text" id="detailIncidentDate" value="${this.escapeHtml(c.incidentDate || '')}" onchange="app.saveFieldChange('${c.id}', 'incidentDate', this.value)">
              </div>
              <div class="stamm-item">
                <label>Konkretes Rechtschutzziel</label>
                <input type="text" id="detailDemands" value="${this.escapeHtml(c.demands || '')}" onchange="app.saveFieldChange('${c.id}', 'demands', this.value)">
              </div>
            </div>
          </div>

          <div class="case-editors-column">
            <div class="editor-card">
              <div class="editor-header">
                <h3>Vollständige Schilderung des Sachverhalts</h3>
                <span style="font-size: 0.8rem; color: var(--text-muted);">Mandantenschilderung & Vorwürfe</span>
              </div>
              <textarea class="editor-textarea" id="detailDescription" rows="6" onchange="app.saveFieldChange('${c.id}', 'description', this.value)">${this.escapeHtml(c.description || '')}</textarea>
            </div>

            <div class="editor-card">
              <div class="editor-header">
                <h3>Zeugen & Aussagen</h3>
                <span style="font-size: 0.8rem; color: var(--text-muted);">Dienstnummern der Berliner Polizei, Augenzeugen</span>
              </div>
              <textarea class="editor-textarea" id="detailWitnesses" rows="4" placeholder="Zeugenaussagen, Dienstnummern von Polizisten, Augenzeugen..." onchange="app.saveFieldChange('${c.id}', 'witnesses', this.value)">${this.escapeHtml(c.witnesses || '')}</textarea>
            </div>

            <div class="editor-card">
              <div class="editor-header">
                <h3>Anwaltliche Handakte & Verteidigungsstrategie</h3>
                <span style="font-size: 0.8rem; font-weight: 700; color: var(--accent-gold);">STRIKT VERTRAULICH (DR. LARS BAUMANN)</span>
              </div>
              <textarea class="editor-textarea" id="detailNotes" rows="5" placeholder="Prozesstaktik, Beweisanträge beim AG Tiergarten / LG Berlin..." onchange="app.saveFieldChange('${c.id}', 'notes', this.value)">${this.escapeHtml(c.notes || '')}</textarea>
            </div>
          </div>
        </div>
      </div>

      <!-- TAB 2: BEWEISMITTEL & VIDEO TIMELINE MARKER -->
      <div id="tab-evidence" class="tab-content-panel">
        <div class="evidence-section">
          <div class="upload-dropzone" id="dropzone-${c.id}" 
               ondragover="app.handleDragOver(event)" 
               ondragleave="app.handleDragLeave(event)" 
               ondrop="app.handleDrop(event, '${c.id}')"
               onclick="document.getElementById('fileInput-${c.id}').click()">
            <input type="file" id="fileInput-${c.id}" style="display: none;" multiple accept="image/*,video/*,application/pdf" onchange="app.handleFileInput(event, '${c.id}')">
            <div class="dropzone-icon">📥</div>
            <div class="dropzone-title">Beweismittel per Drag & Drop hier ablegen oder klicken</div>
            <div class="dropzone-desc">
              Dateien werden felsenfest und ausschließlich dieser Akte (${c.az}) in der lokalen Datenbank zugeordnet.
            </div>
            <div class="dropzone-types">
              <span class="type-pill">📸 Bilder (PNG, JPG)</span>
              <span class="type-pill">🎥 Dashcam & Bodycam (MP4, WebM)</span>
              <span class="type-pill">📄 Akten & Protokolle (PDF)</span>
            </div>
          </div>

          <div class="evidence-category-block">
            <div class="evidence-category-header">
              <h4>🎥 Dashcam-, Bodycam- & Videoaufnahmen (${videos.length})</h4>
              <small style="color: var(--text-muted); font-weight: 500;">Integrierter Video Player mit Zeitstempel-Analyse</small>
            </div>
            <div class="media-grid-videos" id="videoGrid-${c.id}">
              ${videos.length === 0 ? '<div style="color: var(--text-muted); font-size: 0.9rem; padding: 10px;">Keine Videoaufnahmen hinterlegt. Ziehen Sie MP4/WebM Videos in die Upload-Box oben.</div>' : ''}
              ${videos.map((v, idx) => `
                <div class="video-card">
                  <div class="video-player-frame">
                    <video id="inlineVideoPlayer-${c.id}-${idx}" src="${v.data}" controls preload="metadata"></video>
                  </div>
                  <div class="video-card-body">
                    <div class="video-card-title">${this.escapeHtml(v.name)}</div>
                    <div class="video-card-meta">
                      <span>${this.formatFileSize(v.size)}</span>
                      <span>${new Date(v.uploadedAt).toLocaleDateString('de-DE')}</span>
                    </div>

                    <div class="video-annotation-panel">
                      <div style="display: flex; gap: 8px;">
                        <button class="btn btn-secondary btn-sm" onclick="app.addVideoMarker('${c.id}', 'inlineVideoPlayer-${c.id}-${idx}')">
                          📍 Zeitstempel markieren
                        </button>
                        <button class="btn btn-secondary btn-sm" onclick="app.openVideoModal('${v.id}')">Vollbild</button>
                        <button class="btn btn-danger-outline btn-sm" onclick="app.removeFile('${v.id}')">Löschen</button>
                      </div>

                      <div class="timeline-markers-list" id="markersList-${c.id}">
                        ${(c.markers || []).map((m, mIdx) => `
                          <div class="marker-row">
                            <span class="marker-time" onclick="app.jumpVideoToTime('inlineVideoPlayer-${c.id}-${idx}', ${m.time})">
                              ⏱️ ${app.formatTime(m.time)}
                            </span>
                            <span class="marker-desc">${this.escapeHtml(m.desc)}</span>
                            <button class="btn btn-danger-outline btn-sm" style="padding: 2px 6px;" onclick="app.deleteMarker('${c.id}', ${mIdx})">✕</button>
                          </div>
                        `).join('')}
                      </div>
                    </div>
                  </div>
                </div>
              `).join('')}
            </div>
          </div>

          <!-- Images -->
          <div class="evidence-category-block">
            <div class="evidence-category-header">
              <h4>📸 Fotobeweise & Screenshots (${images.length})</h4>
              <small style="color: var(--text-muted); font-weight: 500;">Klick zur Vollbild-Vergrößerung (Lightbox)</small>
            </div>
            <div class="media-grid-images" id="imageGrid-${c.id}">
              ${images.length === 0 ? '<div style="color: var(--text-muted); font-size: 0.9rem; padding: 10px;">Keine Bildbeweise hinterlegt.</div>' : ''}
              ${images.map(img => `
                <div class="image-card" onclick="app.openLightbox('${img.id}')">
                  <img src="${img.data}" alt="${this.escapeHtml(img.name)}">
                  <div class="media-hover-overlay">
                    <div class="media-card-title">${this.escapeHtml(img.name)}</div>
                    <div class="media-actions" onclick="event.stopPropagation()">
                      <button class="btn btn-secondary btn-sm" onclick="app.openLightbox('${img.id}')">Vorschau</button>
                      <button class="btn btn-secondary btn-sm" onclick="app.promptEvidenceNote('${c.id}', '${img.id}')" title="Notiz / Info zu diesem Beweis hinzufügen">📝</button>
                      <button class="btn btn-danger-outline btn-sm" onclick="app.removeFile('${img.id}')">✕</button>
                    </div>
                    ${(c.evidenceNotes && c.evidenceNotes[img.id]) ? `<div style="font-size:0.72rem; color:#fde68a; margin-top:4px; line-height:1.25;">📝 ${this.escapeHtml(c.evidenceNotes[img.id])}</div>` : ''}
                  </div>
                </div>
              `).join('')}
            </div>
          </div>

          <!-- Documents -->
          <div class="evidence-category-block">
            <div class="evidence-category-header">
              <h4>📄 Dokumente & Schriftstücke (PDF) (${docs.length})</h4>
              <small style="color: var(--text-muted); font-weight: 500;">Ermittlungsakten, Haftbefehle, Durchsuchungsprotokolle</small>
            </div>
            <div class="documents-list" id="docList-${c.id}">
              ${docs.length === 0 ? '<div style="color: var(--text-muted); font-size: 0.9rem; padding: 10px;">Keine Dokumente hinterlegt.</div>' : ''}
              ${docs.map(doc => `
                <div class="doc-item-row">
                  <div class="doc-info">
                    <span class="doc-icon">📑</span>
                    <div>
                      <div class="doc-name">${this.escapeHtml(doc.name)}</div>
                      <div class="doc-meta">${this.formatFileSize(doc.size)} • Hochgeladen am ${new Date(doc.uploadedAt).toLocaleDateString('de-DE')}</div>
                      <div class="rich-editor-wrap">
                        <div class="rich-toolbar">
                          <button type="button" class="rich-btn" onmousedown="event.preventDefault(); document.execCommand('bold')" title="Fett"><strong>B</strong></button>
                          <button type="button" class="rich-btn" onmousedown="event.preventDefault(); document.execCommand('italic')" title="Kursiv"><em>I</em></button>
                          <button type="button" class="rich-btn" onmousedown="event.preventDefault(); document.execCommand('underline')" title="Unterstrichen"><u>U</u></button>
                          <button type="button" class="rich-btn" onmousedown="event.preventDefault(); document.execCommand('insertOrderedList')" title="Nummerierte Liste (1. 2. 3.)">1. Liste</button>
                          <button type="button" class="rich-btn" onmousedown="event.preventDefault(); document.execCommand('insertUnorderedList')" title="Aufzählung">• Liste</button>
                        </div>
                        <div class="rich-editable" contenteditable="true" data-placeholder="📝 Beweis-Notiz / Würdigung schreiben (Fett, Unterstrichen, 1. 2. 3. möglich)..." onblur="app.saveEvidenceNote('${c.id}', '${doc.id}', this.innerHTML)">${this.sanitizeRichHtml((c.evidenceNotes && c.evidenceNotes[doc.id]) || '')}</div>
                      </div>
                    </div>
                  </div>
                  <div style="display: flex; gap: 8px;">
                    <a href="${doc.data}" download="${doc.name}" class="btn btn-secondary btn-sm">Herunterladen</a>
                    <button class="btn btn-danger-outline btn-sm" onclick="app.removeFile('${doc.id}')">Löschen</button>
                  </div>
                </div>
              `).join('')}
            </div>
          </div>
        </div>
      </div>

      <!-- TAB 3: SCHRIFTSÄTZE -->
      <div id="tab-schriftsatz" class="tab-content-panel">
        <div class="schriftsatz-builder">
          <div class="editor-header" style="display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap;">
            <h3 style="margin: 0;">Gerichtsfeste Schriftsätze formulieren (Gerichte Berlin)</h3>
            <div class="schriftsatz-templates" style="display: flex; gap: 8px; align-items: center; flex-wrap: wrap;">
              <button type="button" class="btn btn-primary btn-sm" onclick="app.openKlageschriftModal('${c.id}')" style="padding: 8px 14px;">⚖️ Klageschrift-Assistent</button>
              <details style="position: relative;">
                <summary class="btn btn-secondary btn-sm" style="list-style: none; cursor: pointer; padding: 8px 14px;">📄 Vorlage einfügen ▾</summary>
                <div style="position: absolute; right: 0; top: 40px; z-index: 60; min-width: 280px; background: #141822; border: 1px solid rgba(197, 160, 89, 0.35); border-radius: 8px; padding: 8px; display: flex; flex-direction: column; gap: 4px; box-shadow: 0 10px 28px rgba(0,0,0,0.55);">
                  <button type="button" class="btn btn-secondary btn-sm" style="width: 100%; justify-content: flex-start; border: none; color: #dfbe78 !important;" onclick="app.applySchriftsatzTemplate('${c.id}', 'kanzleischreiben'); this.closest('details').removeAttribute('open');">✉️ Freies Kanzleischreiben (Brief)</button>
                  <div style="border-top: 1px solid rgba(255,255,255,0.08); margin: 2px 0;"></div>
                  <button type="button" class="btn btn-secondary btn-sm" style="width: 100%; justify-content: flex-start; border: none;" onclick="app.applySchriftsatzTemplate('${c.id}', 'akteneinsicht'); this.closest('details').removeAttribute('open');">📂 Akteneinsicht (§ 147 StPO)</button>
                  <button type="button" class="btn btn-secondary btn-sm" style="width: 100%; justify-content: flex-start; border: none;" onclick="app.applySchriftsatzTemplate('${c.id}', 'verteidigungsanzeige'); this.closest('details').removeAttribute('open');">🛡️ Verteidigungsanzeige (§ 145a StPO)</button>
                  <button type="button" class="btn btn-secondary btn-sm" style="width: 100%; justify-content: flex-start; border: none;" onclick="app.applySchriftsatzTemplate('${c.id}', 'einstellung'); this.closest('details').removeAttribute('open');">✅ Antrag auf Einstellung (§ 170 Abs. 2 StPO)</button>
                  <button type="button" class="btn btn-secondary btn-sm" style="width: 100%; justify-content: flex-start; border: none;" onclick="app.applySchriftsatzTemplate('${c.id}', 'haftbeschwerde'); this.closest('details').removeAttribute('open');">⚖️ AG Tiergarten: Haftbeschwerde</button>
                  <button type="button" class="btn btn-secondary btn-sm" style="width: 100%; justify-content: flex-start; border: none;" onclick="app.applySchriftsatzTemplate('${c.id}', 'einspruch'); this.closest('details').removeAttribute('open');">✋ Einspruch (Strafbefehl / Bußgeld)</button>
                  <button type="button" class="btn btn-secondary btn-sm" style="width: 100%; justify-content: flex-start; border: none;" onclick="app.applySchriftsatzTemplate('${c.id}', 'strafanzeige'); this.closest('details').removeAttribute('open');">📋 Strafanzeige &amp; Strafantrag (§ 158 StPO)</button>
                  <button type="button" class="btn btn-secondary btn-sm" style="width: 100%; justify-content: flex-start; border: none;" onclick="app.applySchriftsatzTemplate('${c.id}', 'mahnbescheid'); this.closest('details').removeAttribute('open');">📬 Mahnbescheid (§ 688 ZPO • AG Wedding)</button>
                  <button type="button" class="btn btn-secondary btn-sm" style="width: 100%; justify-content: flex-start; border: none;" onclick="app.applySchriftsatzTemplate('${c.id}', 'abmahnung'); this.closest('details').removeAttribute('open');">🚫 Abmahnung &amp; Unterlassung (§ 1004 BGB)</button>
                  <button type="button" class="btn btn-secondary btn-sm" style="width: 100%; justify-content: flex-start; border: none;" onclick="app.applySchriftsatzTemplate('${c.id}', 'dienstbeschwerde'); this.closest('details').removeAttribute('open');">🚨 Polizei Berlin: Dienstaufsichtsbeschwerde</button>
                  <button type="button" class="btn btn-secondary btn-sm" style="width: 100%; justify-content: flex-start; border: none;" onclick="app.applySchriftsatzTemplate('${c.id}', 'schadensersatz'); this.closest('details').removeAttribute('open');">💶 Zahlungsaufforderung Schadensersatz</button>
                </div>
              </details>
            </div>
          </div>

          <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 10px; margin-bottom: 12px; padding: 12px 14px; background: rgba(255,255,255,0.02); border: 1px solid rgba(255,255,255,0.07); border-radius: 8px;">
            <div class="input-group" style="margin: 0;">
              <label style="font-size: 0.76rem;">Empfänger / Behörde / Gericht</label>
              <input type="text" id="letterRecipient" value="${this.escapeHtml((c.letterMeta && c.letterMeta.recipient) || '')}" placeholder="z. B. An das Amtsgericht Tiergarten" onchange="app.saveLetterMeta('${c.id}')">
            </div>
            <div class="input-group" style="margin: 0;">
              <label style="font-size: 0.76rem;">Anschrift Empfänger (optional)</label>
              <input type="text" id="letterAddress" value="${this.escapeHtml((c.letterMeta && c.letterMeta.address) || '')}" placeholder="z. B. Turmstraße 91, 10559 Berlin" onchange="app.saveLetterMeta('${c.id}')">
            </div>
            <div class="input-group" style="margin: 0;">
              <label style="font-size: 0.76rem;">Betreff (optional – überschreibt Standard)</label>
              <input type="text" id="letterSubject" value="${this.escapeHtml((c.letterMeta && c.letterMeta.subject) || '')}" placeholder="z. B. Stellungnahme / Mandanteninformation" onchange="app.saveLetterMeta('${c.id}')">
            </div>
            <div class="input-group" style="margin: 0;">
              <label style="font-size: 0.76rem;">Anrede (optional)</label>
              <input type="text" id="letterSalutation" value="${this.escapeHtml((c.letterMeta && c.letterMeta.salutation) || '')}" placeholder="z. B. Sehr geehrte Damen und Herren," onchange="app.saveLetterMeta('${c.id}')">
            </div>
          </div>

          <div class="rich-editor-wrap" style="max-width: 100%; margin-top: 0;">
            <div class="rich-toolbar">
              <button type="button" class="rich-btn" onmousedown="event.preventDefault(); document.execCommand('bold')" title="Fett"><strong>B</strong></button>
              <button type="button" class="rich-btn" onmousedown="event.preventDefault(); document.execCommand('italic')" title="Kursiv"><em>I</em></button>
              <button type="button" class="rich-btn" onmousedown="event.preventDefault(); document.execCommand('underline')" title="Unterstrichen"><u>U</u></button>
              <button type="button" class="rich-btn" onmousedown="event.preventDefault(); document.execCommand('insertOrderedList')" title="Nummerierte Liste (1. 2. 3.)">1. Liste</button>
              <button type="button" class="rich-btn" onmousedown="event.preventDefault(); document.execCommand('insertUnorderedList')" title="Aufzählung">• Liste</button>
            </div>
            <div id="detailSchriftsatz" class="rich-editable" contenteditable="true" data-placeholder="Hier formuliert Dr. Lars Baumann den Schriftsatz (Einfügen aus Word/Docs behält Formatierungen bei)..." style="min-height: 360px; font-family: 'Georgia', 'Times New Roman', serif; font-size: 1.02rem; line-height: 1.6;" oninput="app.updatePleadingStats()" onblur="app.saveFieldChange('${c.id}', 'schriftsatz', app.sanitizeRichHtml(this.innerHTML))">${/<[a-z][\s\S]*>/i.test(c.schriftsatz || '') ? this.sanitizeRichHtml(c.schriftsatz) : this.escapeHtml(c.schriftsatz || '').replace(/\n/g, '<br>')}</div>
          </div>

          <div style="display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; margin-top: 14px;">
            <div id="pleadingStats" style="font-size: 0.8rem; color: var(--text-muted); font-family: var(--font-mono);">
              ${(() => {
        const txt = (c.schriftsatz || '').trim();
        const words = txt ? txt.split(/\s+/).length : 0;
        const chars = txt.length;
        const pages = Math.max(1, Math.ceil(chars / 1800));
        return `${words} Wörter • ${chars} Zeichen • ca. ${pages} Seite${pages > 1 ? 'n' : ''}`;
      })()}
            </div>
            <div style="display: flex; gap: 10px; flex-wrap: wrap;">
              <button class="btn btn-secondary" onclick="app.attachPleadingToCase('${c.id}')" title="Aktuellen Schriftsatz mit Zeitstempel in der Akten-Historie ablegen">
                📎 An Akte anhängen
              </button>
              <button class="btn btn-secondary" onclick="app.saveFieldChange('${c.id}', 'schriftsatz', app.sanitizeRichHtml(document.getElementById('detailSchriftsatz').innerHTML))">
                💾 Schriftsatz sichern
              </button>
              <button class="btn btn-primary" onclick="app.exportOfficialDocument('${c.id}')">
                🖨️ Offizieller Schriftsatz mit Siegel
              </button>
            </div>
          </div>

          <div style="margin-top: 24px; border-top: 1px solid var(--border-color); padding-top: 18px;">
            <h4 style="margin: 0 0 12px 0; font-size: 0.95rem; color: var(--accent-gold-light);">📁 Angehängte Schriftsätze (Akten-Historie)</h4>
            <div id="pleadingHistoryList" style="display: flex; flex-direction: column; gap: 8px;">
              ${(Array.isArray(c.pleadingsHistory) && c.pleadingsHistory.length > 0) ? c.pleadingsHistory.map(p => `
                <div class="interna-item-card" style="padding: 12px 14px;">
                  <div class="interna-item-main">
                    <div class="interna-item-top">
                      <span class="az-tag" style="font-size: 0.72rem; padding: 2px 8px;">🕒 ${this.escapeHtml(p.timestamp)}</span>
                      <strong style="font-size: 0.9rem;">${this.escapeHtml(p.title)}</strong>
                    </div>
                    <div class="interna-item-sub" style="font-size: 0.8rem; margin-top: 4px;">${this.escapeHtml(p.preview)}</div>
                  </div>
                  <div style="display: flex; gap: 6px; flex-shrink: 0;">
                    <button class="btn btn-secondary btn-sm" onclick="app.loadPleadingFromHistory('${c.id}', '${p.id}')">Laden</button>
                    <button class="btn btn-danger-outline btn-sm" onclick="app.deletePleadingHistory('${c.id}', '${p.id}')">✕</button>
                  </div>
                </div>
              `).join('') : `<div style="font-size: 0.84rem; color: var(--text-muted);">Noch keine Schriftsätze mit Zeitstempel an diese Akte angehängt.</div>`}
            </div>
          </div>
        </div>
      </div>

      <!-- TAB 4: RVG GEBÜHRENRECHNER -->
      <div id="tab-rvg" class="tab-content-panel">
        <div class="fee-calculator-panel">
          <div class="editor-header">
            <h3>RVG-Gebührenrechner & anwaltliche Kostennote</h3>
            <span style="font-size: 0.8rem; color: var(--text-muted);">Rechtsanwaltsvergütungsgesetz San Andreas / Berlin</span>
          </div>

          <div class="fee-calc-grid">
            <div class="fee-calc-row">
              <label>Grundgebühr</label>
              <input type="number" id="calcGrundgebuehr" value="${c.feeGrundgebuehr || 1000}" onchange="app.updateFeeCalculator('${c.id}')">
            </div>
            <div class="fee-calc-row">
              <label>Verfahrensgebühr</label>
              <input type="number" id="calcVerfahrensgebuehr" value="${c.feeVerfahrensgebuehr || 4000}" onchange="app.updateFeeCalculator('${c.id}')">
            </div>
            <div class="fee-calc-row">
              <label>Terminsgebühr (Gericht)</label>
              <input type="number" id="calcTerminsgebuehr" value="${c.feeTerminsgebuehr || 0}" onchange="app.updateFeeCalculator('${c.id}')">
            </div>
          </div>

          <div class="invoice-summary-box">
            <div>
              <div style="font-size: 0.85rem; color: var(--text-muted);">Gesamthonorar netto zzgl. Auslagen (20 €) & 19% MwSt.:</div>
              <div class="invoice-total" id="calcTotalInvoice">0,00 €</div>
            </div>
            <button class="btn btn-gold" onclick="app.copyInvoiceText('${c.id}')">
              📋 Kostennote in Zwischenablage kopieren
            </button>
          </div>
        </div>
      </div>
    `;

    this.updateFeeCalculator(c.id);
  }

  // --- TIMELINE MARKER LOGIC ---
  addVideoMarker(caseId, videoElemId) {
    const video = document.getElementById(videoElemId);
    if (!video) return;

    const currentSec = Math.floor(video.currentTime);
    const desc = prompt(`Tatzeitpunkt bei ${this.formatTime(currentSec)} markieren:\n(z. B. "Widerrechtlicher Zugriff", "Dienstwaffe gezogen")`);
    if (!desc) return;

    const c = this.cases.find(item => item.id === caseId);
    if (!c) return;

    if (!c.markers) c.markers = [];
    c.markers.push({ time: currentSec, desc });
    c.markers.sort((a, b) => a.time - b.time);

    this.saveCases();
    this.showToast(`Marker bei ${this.formatTime(currentSec)} hinzugefügt!`, 'success');
    this.renderCaseDetailView(c);
    const activeTabBtn = document.querySelector(`.case-tabs-nav .tab-link:nth-child(2)`);
    if (activeTabBtn) this.switchDetailTab('evidence', activeTabBtn);
  }

  deleteMarker(caseId, markerIdx) {
    const c = this.cases.find(item => item.id === caseId);
    if (!c || !c.markers) return;

    c.markers.splice(markerIdx, 1);
    this.saveCases();
    this.renderCaseDetailView(c);
    const activeTabBtn = document.querySelector(`.case-tabs-nav .tab-link:nth-child(2)`);
    if (activeTabBtn) this.switchDetailTab('evidence', activeTabBtn);
  }

  jumpVideoToTime(videoElemId, sec) {
    const video = document.getElementById(videoElemId);
    if (video) {
      video.currentTime = sec;
      video.play();
    }
  }

  formatTime(seconds) {
    const m = Math.floor(seconds / 60);
    const s = Math.floor(seconds % 60);
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  }

  // --- HAFT COUNTDOWN LOGIC ---
  setHaftCountdown24h(caseId) {
    const c = this.cases.find(item => item.id === caseId);
    if (!c) return;

    c.deadlineTimestamp = Date.now() + (24 * 3600 * 1000);
    this.saveCases();
    this.showToast('24-Stunden-Haftprüfungsfrist gestartet!', 'warning');
    this.startDeadlineCountdown(c);
  }

  startDeadlineCountdown(c) {
    const display = document.getElementById('deadlineClockDisplay');
    if (!display) return;

    if (!c.deadlineTimestamp) {
      display.textContent = 'Keine aktive Haftfrist';
      display.className = 'deadline-timer normal';
      return;
    }

    const updateTimer = () => {
      const now = Date.now();
      const diff = c.deadlineTimestamp - now;

      if (diff <= 0) {
        display.textContent = '⚠️ FRIST ABGELAUFEN! Sofortige Entlassung (§ 128 StPO)';
        display.className = 'deadline-timer urgent';
        return;
      }

      const h = Math.floor(diff / (1000 * 60 * 60));
      const m = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
      const s = Math.floor((diff % (1000 * 60)) / 1000);

      display.textContent = `Noch ${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')} Std. bis Haftprüfung`;

      if (h < 4) {
        display.className = 'deadline-timer urgent';
      } else if (h < 12) {
        display.className = 'deadline-timer warning';
      } else {
        display.className = 'deadline-timer normal';
      }
    };

    updateTimer();
    if (this.activeCountdownInterval) clearInterval(this.activeCountdownInterval);
    this.activeCountdownInterval = setInterval(updateTimer, 1000);
  }

  // --- RVG RECHNER LOGIC ---
  updateFeeCalculator(caseId) {
    const c = this.cases.find(item => item.id === caseId);
    if (!c) return;

    const g = parseFloat(document.getElementById('calcGrundgebuehr')?.value) || 0;
    const v = parseFloat(document.getElementById('calcVerfahrensgebuehr')?.value) || 0;
    const t = parseFloat(document.getElementById('calcTerminsgebuehr')?.value) || 0;

    c.feeGrundgebuehr = g;
    c.feeVerfahrensgebuehr = v;
    c.feeTerminsgebuehr = t;
    this.saveCases();

    const netto = g + v + t + 20;
    const brutto = netto * 1.19;

    const totalEl = document.getElementById('calcTotalInvoice');
    if (totalEl) {
      totalEl.textContent = new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' }).format(brutto);
    }
  }

  copyInvoiceText(caseId) {
    const c = this.cases.find(item => item.id === caseId);
    if (!c) return;

    const g = c.feeGrundgebuehr || 0;
    const v = c.feeVerfahrensgebuehr || 0;
    const t = c.feeTerminsgebuehr || 0;
    const auslagen = 20;
    const netto = g + v + t + auslagen;
    const mwst = netto * 0.19;
    const brutto = netto + mwst;

    const invoiceText = `KOSTENNOTE / ANWALTLICHE GEBÜHRENABRECHNUNG
Kanzlei Dr. jur. Lars Baumann • Kurfürstendamm 182, 10707 Berlin
In der Sache: ${c.clientName} vs. ${c.opponent}
Aktenzeichen: ${c.az}

1. Grundgebühr:                     ${g.toFixed(2)} €
2. Verfahrensgebühr:                ${v.toFixed(2)} €
3. Terminsgebühr:                   ${t.toFixed(2)} €
4. Post- und Telekommunikation:     ${auslagen.toFixed(2)} €
--------------------------------------------------------
Nettobetrag:                        ${netto.toFixed(2)} €
Zzgl. 19% gesetzliche MwSt.:        ${mwst.toFixed(2)} €
========================================================
GESAMTBETRAG:                       ${brutto.toFixed(2)} €

Zahlbar binnen 14 Tagen auf das Kanzleikonto Dr. Lars Baumann. Barzahlungen sind ausgeschlossen.`;

    navigator.clipboard.writeText(invoiceText).then(() => {
      this.showToast('Kostennote in Zwischenablage kopiert!', 'success');
    });
  }

  // --- OFFIZIELLER SCHRIFTSATZ ---
  openKlageschriftModal(caseId) {
    const c = this.cases.find(item => item.id === caseId);
    if (!c) return;
    document.getElementById('klageCaseId').value = c.id;
    document.getElementById('klagePlaintiff').value = `${c.clientName || ''}, wohnhaft in Berlin`;
    document.getElementById('klageDefendant').value = `${c.opponent || ''}, Berlin`;
    document.getElementById('klageReason').value = c.caseType || 'Schadensersatz & Schmerzensgeld';
    document.getElementById('klageFacts').value = c.description || '';
    if (document.getElementById('klageWitnesses')) document.getElementById('klageWitnesses').value = c.witnesses || '';
    this.openModal('modalKlageschrift');
  }

  exportKlageschriftPdf(e) {
    e.preventDefault();
    const caseId = document.getElementById('klageCaseId').value;
    const c = this.cases.find(item => item.id === caseId);
    const modalBody = document.getElementById('officialDocContent');
    if (!c || !modalBody) return;

    const court = document.getElementById('klageCourt').value.trim();
    const courtAddress = document.getElementById('klageCourtAddress').value.trim();
    const plaintiff = document.getElementById('klagePlaintiff').value.trim();
    const defendant = document.getElementById('klageDefendant').value.trim();
    const reason = document.getElementById('klageReason').value.trim();
    const value = document.getElementById('klageValue').value.trim();
    const refNo = document.getElementById('klageRefNo')?.value.trim() || '';
    const antraege = document.getElementById('klageAntraege').value.trim();
    const facts = document.getElementById('klageFacts').value.trim();
    const legal = document.getElementById('klageLegal').value.trim();
    const witnesses = document.getElementById('klageWitnesses')?.value.trim() || '';
    const anlagen = document.getElementById('klageAnlagen')?.value.trim() || '';
    const optVU = document.getElementById('klageOptVU')?.checked;
    const optEinzel = document.getElementById('klageOptEinzelrichter')?.checked;
    const optGuete = document.getElementById('klageOptGuete')?.checked;
    const dispatch = document.getElementById('klageDispatch')?.value || '✉ Versand via beA (§ 130a ZPO)';
    const powerNote = document.getElementById('klagePower')?.value || '';
    const dateNow = new Date().toLocaleDateString('de-DE');

    const procNotes = [];
    if (optVU) procNotes.push('Für den Fall der Anordnung des schriftlichen Vorverfahrens wird bereits jetzt gemäß § 331 Abs. 3 ZPO der Erlass eines Versäumnisurteils beantragt, sofern der Beklagte seine Verteidigungsbereitschaft nicht rechtzeitig anzeigt.');
    if (optEinzel) procNotes.push('Gegen eine Entscheidung durch den Einzelrichter (§ 348 ZPO) bestehen seitens der Klägerseite keine Bedenken.');
    if (optGuete) procNotes.push('Einer gütlichen Einigung im Rahmen der Güteverhandlung (§ 278 ZPO) steht der Kläger grundsätzlich aufgeschlossen gegenüber; außergerichtliche Einigungsversuche blieben bislang erfolglos.');

    modalBody.innerHTML = `
      <div class="official-letterhead-card" style="font-family: 'Georgia', 'Times New Roman', serif; font-size: 10.6pt; line-height: 1.55; color: #0f172a; padding: 18mm 20mm 16mm 24mm; position: relative; overflow: hidden;">
        <img src="assets/logo.jpg" alt="" style="position: absolute; top: 50%; left: 50%; transform: translate(-50%, -50%); width: 320px; height: 320px; border-radius: 50%; opacity: 0.04; pointer-events: none; z-index: 0;">
        <div style="position: absolute; left: 6mm; top: 105mm; width: 5mm; border-top: 1px solid #94a3b8;"></div>
        <div style="position: absolute; left: 6mm; top: 148.5mm; width: 7mm; border-top: 1px solid #94a3b8;"></div>

        <div class="letterhead-header" style="position: relative; z-index: 1; align-items: center; border-bottom: 2px solid #0f172a; padding-bottom: 12px; margin-bottom: 3px;">
          <div style="display: flex; align-items: center; gap: 14px;">
            <img src="assets/logo.jpg" alt="Kanzlei Logo" style="width: 58px; height: 58px; border-radius: 50%; object-fit: cover; border: 1.5px solid #b8862d;">
            <div>
              <div class="letterhead-firm-title" style="font-size: 1.25rem; letter-spacing: 0.04em;">KANZLEI DR. JUR. LARS BAUMANN</div>
              <div class="letterhead-firm-sub" style="font-family: 'Segoe UI', Arial, sans-serif; font-size: 0.78rem;">Rechtsanwalt • Fachanwalt für Strafrecht &amp; Zivilrecht</div>
              <div class="letterhead-firm-sub" style="font-family: 'Segoe UI', Arial, sans-serif; font-size: 0.76rem;">Kurfürstendamm 182 • 10707 Berlin • Tel: 907-999-3919</div>
            </div>
          </div>
          <div style="text-align: right; font-family: 'Segoe UI', Arial, sans-serif;">
            <div style="font-size: 0.92rem; font-weight: 700; color: #1e3a8a;">AZ: ${c.az}</div>
            <div style="font-size: 0.78rem; color: #64748b;">Berlin, den ${dateNow}</div>
          </div>
        </div>
        <div style="border-top: 1px solid #b8862d; margin-bottom: 18px; position: relative; z-index: 1;"></div>

        <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 24px; margin: 12px 0 24px 0; font-family: 'Segoe UI', Arial, sans-serif; position: relative; z-index: 1;">
          <div style="min-width: 85mm;">
            <div style="font-size: 7.5pt; color: #64748b; text-decoration: underline; margin-bottom: 6px;">Kanzlei Dr. jur. Lars Baumann • Kurfürstendamm 182 • 10707 Berlin</div>
            <div style="font-size: 10pt; font-weight: 600; color: #0f172a; line-height: 1.45;">
              An das<br>${this.escapeHtml(court)}<br>
              <span style="font-weight: 400; color: #334155;">${this.escapeHtml(courtAddress)}</span>
            </div>
          </div>
          <div style="min-width: 58mm; font-size: 8.2pt; color: #334155; line-height: 1.6; border-left: 1px solid #cbd5e1; padding-left: 12px;">
            <div><span style="color: #64748b;">Unser Zeichen:</span> <strong style="color: #0f172a;">${c.az}</strong></div>
            ${refNo ? `<div><span style="color: #64748b;">Ihr Zeichen / Vorgang:</span> <strong style="color: #1e3a8a;">${this.escapeHtml(refNo)}</strong></div>` : ''}
            <div><span style="color: #64748b;">Bearbeiter:</span> Dr. jur. Lars Baumann</div>
            <div><span style="color: #64748b;">Durchwahl:</span> 907-999-3919</div>
            <div><span style="color: #64748b;">Datum:</span> ${dateNow}</div>
            <div style="color: #1e3a8a; font-weight: 600; margin-top: 2px;">${this.escapeHtml(dispatch)}</div>
          </div>
        </div>

        <div style="text-align: center; margin: 18px 0 22px 0; position: relative; z-index: 1;">
          <div style="font-size: 1.35rem; font-weight: 700; letter-spacing: 0.22em; color: #0f172a;">KLAGESCHRIFT</div>
          <div style="width: 90px; height: 2px; background: #b8862d; margin: 8px auto 0 auto;"></div>
        </div>

        <!-- RUBRUM -->
        <div style="margin-bottom: 22px; position: relative; z-index: 1;">
          <div style="margin-bottom: 10px;">In dem Rechtsstreit</div>
          <div style="display: flex; justify-content: space-between; align-items: flex-end; gap: 16px; margin-bottom: 8px; padding-left: 18px;">
            <div><strong>${this.escapeHtml(plaintiff)}</strong></div>
            <div style="white-space: nowrap; font-weight: 700;">– Kläger –</div>
          </div>
          <div style="padding-left: 18px; font-size: 9.4pt; color: #334155; margin-bottom: 12px;">
            Prozessbevollmächtigter gemäß §§ 78, 80, 81 ZPO:<br>
            Rechtsanwalt Dr. jur. Lars Baumann, Kurfürstendamm 182, 10707 Berlin<br>
            <span style="font-size: 8.5pt; color: #475569; font-style: italic;">(${this.escapeHtml(powerNote)})</span>
          </div>
          <div style="text-align: center; font-weight: 700; margin: 8px 0;">g e g e n</div>
          <div style="display: flex; justify-content: space-between; align-items: flex-end; gap: 16px; margin-bottom: 14px; padding-left: 18px;">
            <div><strong>${this.escapeHtml(defendant)}</strong></div>
            <div style="white-space: nowrap; font-weight: 700;">– Beklagter –</div>
          </div>
          <div style="border-top: 1px solid #cbd5e1; border-bottom: 1px solid #cbd5e1; padding: 8px 0; display: flex; justify-content: space-between; gap: 16px; font-size: 9.8pt;">
            <div><strong>wegen:</strong> ${this.escapeHtml(reason)}</div>
            ${value ? `<div style="white-space: nowrap;"><strong>Vorläufiger Streitwert:</strong> ${this.escapeHtml(value)}</div>` : ''}
          </div>
        </div>

        <!-- ANTRÄGE -->
        <div style="position: relative; z-index: 1;">
          <p style="margin: 0 0 10px 0; text-align: justify;">
            Namens und in Vollmacht des Klägers erhebe ich Klage und werde in der mündlichen Verhandlung beantragen, wie folgt zu erkennen:
          </p>
          <div style="margin: 12px 0 18px 24px; padding-left: 14px; border-left: 2px solid #1e3a8a; font-weight: 600; line-height: 1.65;">
            ${this.escapeHtml(antraege).replace(/\n/g, '<br>')}
          </div>

          <h3 style="font-size: 10.5pt; border-bottom: 1px solid #cbd5e1; padding-bottom: 4px; margin: 18px 0 8px 0; color: #1e3a8a;">I. Sachverhalt</h3>
          <p style="margin: 0 0 14px 0; text-align: justify;">${this.escapeHtml(facts).replace(/\n/g, '<br>')}</p>

          ${legal ? `
            <h3 style="font-size: 10.5pt; border-bottom: 1px solid #cbd5e1; padding-bottom: 4px; margin: 18px 0 8px 0; color: #1e3a8a;">II. Rechtliche Würdigung</h3>
            <p style="margin: 0 0 14px 0; text-align: justify;">${this.escapeHtml(legal).replace(/\n/g, '<br>')}</p>
          ` : ''}

          ${witnesses ? `
            <h3 style="font-size: 10.5pt; border-bottom: 1px solid #cbd5e1; padding-bottom: 4px; margin: 18px 0 8px 0; color: #1e3a8a;">III. Zeugen &amp; Beweismittel</h3>
            <p style="margin: 0 0 14px 0; text-align: justify;">${this.escapeHtml(witnesses).replace(/\n/g, '<br>')}</p>
          ` : ''}

          ${procNotes.length > 0 ? `
            <h3 style="font-size: 10.5pt; border-bottom: 1px solid #cbd5e1; padding-bottom: 4px; margin: 18px 0 8px 0; color: #1e3a8a;">IV. Prozessuale Anträge &amp; Hinweise</h3>
            ${procNotes.map(n => `<p style="margin: 0 0 8px 0; text-align: justify;">${this.escapeHtml(n)}</p>`).join('')}
          ` : ''}

          ${anlagen ? `
            <div style="margin-top: 18px; padding: 10px 14px; background: #f8fafc; border-left: 3px solid #b8862d; font-size: 9.2pt;">
              <strong>Anlagenverzeichnis:</strong><br>
              ${this.escapeHtml(anlagen).replace(/\n/g, '<br>')}
            </div>
          ` : ''}
        </div>

        <div class="letterhead-footer-sign" style="margin-top: 26px; position: relative; z-index: 1;">
          <div style="display: flex; flex-direction: column; align-items: center; gap: 4px;">
            <img src="assets/logo.jpg" alt="Kanzleisiegel" style="width: 82px; height: 82px; border-radius: 50%; object-fit: cover; border: 2px solid #b8862d; box-shadow: 0 4px 14px rgba(0, 0, 0, 0.2);">
            <span style="font-size: 0.68rem; text-transform: uppercase; letter-spacing: 0.08em; color: #64748b; font-weight: 600;">Kanzleisiegel</span>
          </div>
          <div class="signature-block">
            <div class="signature-svg">Dr. Lars Baumann</div>
            <div style="font-size: 0.85rem; font-weight: 600; color: #334155; margin-top: 4px;">
              Dr. jur. Lars Baumann<br>
              Rechtsanwalt • Fachanwalt für Strafrecht
            </div>
            <div style="font-size: 0.7rem; color: #059669; font-weight: 600; margin-top: 3px;">
              ✓ Qualifizierte elektronische Signatur (§ 130a ZPO)
            </div>
          </div>
        </div>

        <div style="margin-top: 24px; padding-top: 10px; border-top: 1px solid #cbd5e1; display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; font-family: 'Segoe UI', Arial, sans-serif; font-size: 6.8pt; color: #64748b; line-height: 1.45; position: relative; z-index: 1;">
          <div><strong style="color: #334155;">Kanzlei Dr. jur. Lars Baumann</strong><br>Kurfürstendamm 182<br>10707 Berlin</div>
          <div><strong style="color: #334155;">Kontakt &amp; beA</strong><br>Tel: 907-999-3919<br>baumann@kanzlei-berlin-strafrecht.de</div>
          <div><strong style="color: #334155;">Zulassung &amp; Kammer</strong><br>Rechtsanwaltskammer Berlin<br>Fachanwalt für Strafrecht • Gerichtsstand Berlin</div>
        </div>
      </div>
    `;

    this.closeModal('modalKlageschrift');
    const safeAz = (c.az || 'Akte').replace(/[^a-zA-Z0-9_-]/g, '-');
    document.title = `Klageschrift_${safeAz}`;
    this.openModal('modalOfficialDocument');
  }

  exportOfficialDocument(caseId) {
    const c = this.cases.find(item => item.id === caseId);
    if (!c) return;

    const dateNow = new Date().toLocaleDateString('de-DE');
    const schriftsatzText = c.schriftsatz || 'Es liegt noch kein ausformulierter Schriftsatztext vor.';

    const modalBody = document.getElementById('officialDocContent');
    if (!modalBody) return;

    const rawBlocks = schriftsatzText
      .split(/\n{2,}/)
      .map(block => block.trim())
      .filter(block => {
        if (!block) return false;
        if (/^(Berlin,\s*den\s|Unser Zeichen:)/i.test(block)) return false;
        if (/^(Mit (freundlichen Grüßen|vorzüglicher Hochachtung)|Dr\. jur\. Lars Baumann|Rechtsanwalt)/i.test(block)) return false;
        if (/^(In der Sache:|In dem Ermittlungsverfahren|Strafsache gegen:|Gegenstand:|Wegen:|Vorwurf:)/i.test(block)) return false;
        return true;
      });

    const meta = c.letterMeta || {};
    const manualRecipient = (document.getElementById('letterRecipient')?.value ?? meta.recipient ?? '').trim();
    const manualAddress = (document.getElementById('letterAddress')?.value ?? meta.address ?? '').trim();
    const manualSubject = (document.getElementById('letterSubject')?.value ?? meta.subject ?? '').trim();
    const manualSalutation = (document.getElementById('letterSalutation')?.value ?? meta.salutation ?? '').trim();

    let recipientHtml = '';
    const bodyBlocks = [];
    rawBlocks.forEach((block, idx) => {
      if (idx === 0 && /^An (das|die)\b/i.test(block)) {
        recipientHtml = this.escapeHtml(block).replace(/\n/g, '<br>');
      } else {
        bodyBlocks.push(block);
      }
    });

    if (manualRecipient) {
      recipientHtml = this.escapeHtml(manualRecipient) + (manualAddress ? `<br><span style="font-weight: 400; color: #334155;">${this.escapeHtml(manualAddress)}</span>` : '');
    }

    const subjectLine = manualSubject || `${c.clientName} ./. ${c.opponent} — ${c.caseType}`;
    const salutationHtml = (manualSalutation && !bodyBlocks.some(b => /^Sehr geehrte/i.test(b)))
      ? `<p style="margin: 0 0 12px 0;">${this.escapeHtml(manualSalutation)}</p>`
      : '';

    const isRichHtml = /<(b|strong|i|em|u|ul|ol|li|p|div|br)\b/i.test(schriftsatzText);
    const formattedBody = isRichHtml
      ? this.sanitizeRichHtml(schriftsatzText)
      : bodyBlocks
          .map(block => {
            const escaped = this.escapeHtml(block).replace(/\n/g, '<br>');
            if (/^\s{2,}/.test(block) || /^(EINSPRUCH|vollständige Akteneinsicht|BESCHWERDE|ANTRAG)/i.test(block)) {
              return `<div style="margin: 14px 0 14px 48px; font-weight: 700; letter-spacing: 0.02em;">${escaped}</div>`;
            }
            if (/^(In der Sache:|Strafsache gegen:|Gegenstand:|Wegen:|Vorwurf:)/i.test(block)) {
              return `<div style="margin: 0 0 14px 0; padding: 10px 14px; background: #f8fafc; border-left: 3px solid #b8862d; font-size: 0.94rem; line-height: 1.5;"><strong>${escaped}</strong></div>`;
            }
            return `<p style="margin: 0 0 12px 0; text-align: justify; line-height: 1.65;">${escaped}</p>`;
          })
          .join('');

    modalBody.innerHTML = `
      <div class="official-letterhead-card" style="font-family: 'Georgia', 'Times New Roman', serif; font-size: 10.8pt; line-height: 1.5; color: #0f172a; padding: 18mm 20mm 16mm 24mm; position: relative; overflow: hidden;">
        <img src="assets/logo.jpg" alt="" style="position: absolute; top: 50%; left: 50%; transform: translate(-50%, -50%); width: 320px; height: 320px; border-radius: 50%; opacity: 0.04; pointer-events: none; z-index: 0;">
        <div style="position: absolute; left: 6mm; top: 105mm; width: 5mm; border-top: 1px solid #94a3b8;"></div>
        <div style="position: absolute; left: 6mm; top: 148.5mm; width: 7mm; border-top: 1px solid #94a3b8;"></div>

        <div class="letterhead-header" style="position: relative; z-index: 1; align-items: center; border-bottom: 2px solid #0f172a; padding-bottom: 12px; margin-bottom: 3px;">
          <div style="display: flex; align-items: center; gap: 14px;">
            <img src="assets/logo.jpg" alt="Kanzlei Logo" style="width: 58px; height: 58px; border-radius: 50%; object-fit: cover; border: 1.5px solid #b8862d;">
            <div>
              <div class="letterhead-firm-title" style="font-size: 1.25rem; letter-spacing: 0.04em;">KANZLEI DR. JUR. LARS BAUMANN</div>
              <div class="letterhead-firm-sub" style="font-family: 'Segoe UI', Arial, sans-serif; font-size: 0.78rem;">Rechtsanwalt • Fachanwalt für Strafrecht & Zivilrecht</div>
              <div class="letterhead-firm-sub" style="font-family: 'Segoe UI', Arial, sans-serif; font-size: 0.76rem;">Kurfürstendamm 182 • 10707 Berlin • Tel: 907-999-3919</div>
            </div>
          </div>
          <div style="text-align: right; font-family: 'Segoe UI', Arial, sans-serif;">
            <div style="font-size: 0.92rem; font-weight: 700; color: #1e3a8a;">AZ: ${c.az}</div>
            <div style="font-size: 0.78rem; color: #64748b;">Berlin, den ${dateNow}</div>
            ${c.securityLevel === 'vs' ? `<div style="display: inline-block; margin-top: 6px; padding: 2px 8px; border: 1.5px solid #dc2626; color: #dc2626; font-size: 0.68rem; font-weight: 800; letter-spacing: 0.06em; border-radius: 2px;">VS § 203 StGB • STRENG VERTRAULICH</div>` : c.securityLevel === 'erhoeht' ? `<div style="display: inline-block; margin-top: 6px; padding: 2px 8px; border: 1.5px solid #d97706; color: #b45309; font-size: 0.68rem; font-weight: 800; letter-spacing: 0.06em; border-radius: 2px;">VERTRAULICH</div>` : ''}
          </div>
        </div>
        <div style="border-top: 1px solid #b8862d; margin-bottom: 18px; position: relative; z-index: 1;"></div>

        ${recipientHtml ? `
          <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 24px; margin: 14px 0 28px 0; font-family: 'Segoe UI', Arial, sans-serif;">
            <div style="min-width: 85mm;">
              <div style="font-size: 7.5pt; color: #64748b; text-decoration: underline; margin-bottom: 6px;">Kanzlei Dr. jur. Lars Baumann • Kurfürstendamm 182 • 10707 Berlin</div>
              <div style="font-size: 10pt; font-weight: 600; color: #0f172a; line-height: 1.45;">${recipientHtml}</div>
            </div>
            <div style="min-width: 58mm; font-size: 8.2pt; color: #334155; line-height: 1.6; border-left: 1px solid #cbd5e1; padding-left: 12px;">
              <div><span style="color: #64748b;">Unser Zeichen:</span> <strong style="color: #0f172a;">${c.az}</strong></div>
              <div><span style="color: #64748b;">Bearbeiter:</span> Dr. jur. Lars Baumann</div>
              <div><span style="color: #64748b;">Durchwahl:</span> 907-999-3919</div>
              <div><span style="color: #64748b;">Datum:</span> ${dateNow}</div>
              <div style="color: #1e3a8a; font-weight: 600; margin-top: 2px;">✉ Versand via beA</div>
            </div>
          </div>
        ` : ''}

        <div style="font-weight: 700; font-size: 11pt; color: #0f172a; margin-bottom: 18px; line-height: 1.4;">
          ${this.escapeHtml(subjectLine)}
        </div>

        <div class="letterhead-body-text" style="white-space: normal; hyphens: auto; text-align: justify;">${salutationHtml}${formattedBody}</div>

        <div class="letterhead-footer-sign">
          <div style="display: flex; flex-direction: column; align-items: center; gap: 4px;">
            <img src="assets/logo.jpg" alt="Kanzleisiegel Dr. jur. Lars Baumann" style="width: 86px; height: 86px; border-radius: 50%; object-fit: cover; border: 2px solid #b8862d; box-shadow: 0 4px 14px rgba(0, 0, 0, 0.2);">
            <span style="font-size: 0.68rem; text-transform: uppercase; letter-spacing: 0.08em; color: #64748b; font-weight: 600;">Kanzleisiegel</span>
          </div>
          <div class="signature-block">
            <div class="signature-svg">Dr. Lars Baumann</div>
            <div style="font-size: 0.85rem; font-weight: 600; color: #334155; margin-top: 4px;">
              Dr. jur. Lars Baumann<br>
              Rechtsanwalt • Fachanwalt für Strafrecht
            </div>
            <div style="font-size: 0.7rem; color: #059669; font-weight: 600; margin-top: 3px;">
              ✓ Qualifizierte elektronische Signatur (§ 32a StPO)
            </div>
          </div>
        </div>

        <div style="margin-top: 26px; padding-top: 10px; border-top: 1px solid #cbd5e1; display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; font-family: 'Segoe UI', Arial, sans-serif; font-size: 6.8pt; color: #64748b; line-height: 1.45; position: relative; z-index: 1;">
          <div>
            <strong style="color: #334155;">Kanzlei Dr. jur. Lars Baumann</strong><br>
            Kurfürstendamm 182<br>
            10707 Berlin
          </div>
          <div>
            <strong style="color: #334155;">Kontakt &amp; beA</strong><br>
            Tel: 907-999-3919<br>
            baumann@kanzlei-berlin-strafrecht.de
          </div>
          <div>
            <strong style="color: #334155;">Zulassung &amp; Kammer</strong><br>
            Rechtsanwaltskammer Berlin<br>
            Fachanwalt für Strafrecht • Gerichtsstand Berlin
          </div>
        </div>
      </div>
    `;

    const safeAz = (c.az || 'Akte').replace(/[^a-zA-Z0-9_-]/g, '-');
    document.title = `Schriftsatz_${safeAz}`;
    this.openModal('modalOfficialDocument');
  }

  exportPowerOfAttorney(caseId) {
    const c = this.cases.find(item => item.id === caseId);
    if (!c) return;
    const modalBody = document.getElementById('officialDocContent');
    if (!modalBody) return;

    const dateNow = new Date().toLocaleDateString('de-DE');
    const isCriminal = (c.caseType || '').toLowerCase().includes('straf') || (c.caseType || '').toLowerCase().includes('polizei');

    modalBody.innerHTML = `
      <div class="official-letterhead-card" style="font-family: 'Georgia', 'Times New Roman', serif; font-size: 10.6pt; line-height: 1.55; color: #0f172a; padding: 18mm 20mm 16mm 24mm; position: relative; overflow: hidden;">
        <img src="assets/logo.jpg" alt="" style="position: absolute; top: 50%; left: 50%; transform: translate(-50%, -50%); width: 320px; height: 320px; border-radius: 50%; opacity: 0.04; pointer-events: none; z-index: 0;">
        <div style="position: absolute; left: 6mm; top: 105mm; width: 5mm; border-top: 1px solid #94a3b8;"></div>
        <div style="position: absolute; left: 6mm; top: 148.5mm; width: 7mm; border-top: 1px solid #94a3b8;"></div>

        <div class="letterhead-header" style="position: relative; z-index: 1; align-items: center; border-bottom: 2px solid #0f172a; padding-bottom: 12px; margin-bottom: 3px;">
          <div style="display: flex; align-items: center; gap: 14px;">
            <img src="assets/logo.jpg" alt="Kanzlei Logo" style="width: 58px; height: 58px; border-radius: 50%; object-fit: cover; border: 1.5px solid #b8862d;">
            <div>
              <div class="letterhead-firm-title" style="font-size: 1.25rem; letter-spacing: 0.04em;">KANZLEI DR. JUR. LARS BAUMANN</div>
              <div class="letterhead-firm-sub" style="font-family: 'Segoe UI', Arial, sans-serif; font-size: 0.78rem;">Rechtsanwalt • Fachanwalt für Strafrecht & Zivilrecht</div>
              <div class="letterhead-firm-sub" style="font-family: 'Segoe UI', Arial, sans-serif; font-size: 0.76rem;">Kurfürstendamm 182 • 10707 Berlin • Tel: 907-999-3919</div>
            </div>
          </div>
          <div style="text-align: right; font-family: 'Segoe UI', Arial, sans-serif;">
            <div style="font-size: 0.92rem; font-weight: 700; color: #1e3a8a;">AZ: ${c.az}</div>
            <div style="font-size: 0.78rem; color: #64748b;">Berlin, den ${dateNow}</div>
          </div>
        </div>
        <div style="border-top: 1px solid #b8862d; margin-bottom: 22px; position: relative; z-index: 1;"></div>

        <h2 style="text-align: center; font-size: 1.35rem; letter-spacing: 0.08em; text-transform: uppercase; margin: 0 0 18px 0; color: #0f172a; position: relative; z-index: 1;">
          ${isCriminal ? 'Strafprozessvollmacht' : 'Prozess- & Vertretungsvollmacht'}
        </h2>

        <div style="background: #f8fafc; border-left: 3px solid #b8862d; padding: 12px 16px; margin-bottom: 18px; font-size: 0.95rem; position: relative; z-index: 1;">
          <strong>Vollmachtgeber (Mandant):</strong> ${this.escapeHtml(c.clientName)}${c.clientPhone ? ` (Tel: ${this.escapeHtml(c.clientPhone)})` : ''}<br>
          <strong>Gegen / Behörde:</strong> ${this.escapeHtml(c.opponent)}<br>
          <strong>Angelegenheit:</strong> ${this.escapeHtml(c.caseType)} (Aktenzeichen: ${c.az})
        </div>

        <div style="text-align: justify; position: relative; z-index: 1;">
          <p style="margin: 0 0 12px 0;">
            Hiermit wird <strong>Herrn Rechtsanwalt Dr. jur. Lars Baumann</strong>, Kurfürstendamm 182, 10707 Berlin, in der oben bezeichneten Angelegenheit umfassende Vollmacht zur außergerichtlichen und gerichtlichen Vertretung und Verteidigung in allen Instanzen erteilt.
          </p>
          <p style="margin: 0 0 12px 0;">
            Die Vollmacht umfasst insbesondere die Befugnis zur Akteneinsicht (§ 147 StPO), zur Entgegennahme von Zustellungen und Ladungen (§ 145a StPO, § 81 ZPO), zur Stellung von Anträgen, Rechtsmitteln und Rechtsbehelfen, zur Abgabe und Entgegennahme von Willenserklärungen sowie zum Abschluss von Vergleichen und zur Unterbevollmächtigung.
          </p>
          <p style="margin: 0 0 24px 0;">
            Der Vollmachtgeber wurde über die anwaltliche Gebührenordnung sowie die geltende Schweigepflicht gemäß § 203 StGB belehrt.
          </p>
        </div>

        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 36px; margin-top: 34px; position: relative; z-index: 1;">
          <div>
            <div style="border-bottom: 1px solid #334155; height: 42px;"></div>
            <div style="font-size: 0.8rem; color: #475569; margin-top: 6px;">
              Berlin, den ${dateNow}<br>
              <strong>Unterschrift Mandant (${this.escapeHtml(c.clientName)})</strong>
            </div>
          </div>
          <div style="display: flex; flex-direction: column; align-items: flex-end;">
            <div class="signature-svg" style="line-height: 1;">Dr. Lars Baumann</div>
            <div style="border-top: 1px solid #334155; width: 100%; text-align: right; font-size: 0.8rem; color: #475569; padding-top: 6px; margin-top: 4px;">
              <strong>Dr. jur. Lars Baumann</strong><br>
              Rechtsanwalt (Vollmacht angenommen)
            </div>
          </div>
        </div>

        <div style="margin-top: 28px; padding-top: 10px; border-top: 1px solid #cbd5e1; display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; font-family: 'Segoe UI', Arial, sans-serif; font-size: 6.8pt; color: #64748b; line-height: 1.45; position: relative; z-index: 1;">
          <div>
            <strong style="color: #334155;">Kanzlei Dr. jur. Lars Baumann</strong><br>
            Kurfürstendamm 182<br>
            10707 Berlin
          </div>
          <div>
            <strong style="color: #334155;">Kontakt &amp; beA</strong><br>
            Tel: 907-999-3919<br>
            baumann@kanzlei-berlin-strafrecht.de
          </div>
          <div>
            <strong style="color: #334155;">Zulassung &amp; Kammer</strong><br>
            Rechtsanwaltskammer Berlin<br>
            Fachanwalt für Strafrecht • Gerichtsstand Berlin
          </div>
        </div>
      </div>
    `;

    const safeAz = (c.az || 'Akte').replace(/[^a-zA-Z0-9_-]/g, '-');
    document.title = `Vollmacht_${safeAz}`;
    this.openModal('modalOfficialDocument');
  }

  sanitizeRichHtml(raw) {
    if (!raw) return '';
    const allowed = new Set(['B', 'STRONG', 'I', 'EM', 'U', 'BR', 'P', 'DIV', 'UL', 'OL', 'LI']);
    const tmp = document.createElement('div');
    tmp.innerHTML = raw;
    const clean = (node) => {
      Array.from(node.childNodes).forEach(child => {
        if (child.nodeType === 1) {
          if (!allowed.has(child.tagName)) {
            const text = document.createTextNode(child.textContent || '');
            node.replaceChild(text, child);
          } else {
            Array.from(child.attributes).forEach(attr => child.removeAttribute(attr.name));
            clean(child);
          }
        }
      });
    };
    clean(tmp);
    return tmp.innerHTML;
  }

  async saveEvidenceNote(caseId, fileId, note) {
    const c = this.cases.find(item => item.id === caseId);
    if (!c) return;
    if (!c.evidenceNotes || typeof c.evidenceNotes !== 'object') c.evidenceNotes = {};
    c.evidenceNotes[fileId] = this.sanitizeRichHtml(note || '').trim();
    localStorage.setItem(this.storageKey, JSON.stringify(this.cases));
    await this.syncSettingToCloud('evidenceNotes_' + caseId, c.evidenceNotes);
    this.showToast('Beweis-Notiz gespeichert!', 'success');
  }

  async promptEvidenceNote(caseId, fileId) {
    const c = this.cases.find(item => item.id === caseId);
    if (!c) return;
    const current = (c.evidenceNotes && c.evidenceNotes[fileId]) || '';
    const updated = prompt('Notiz / Info zu diesem Beweismittel (z. B. Tatzeit, Quelle, Relevanz):', current);
    if (updated === null) return;
    await this.saveEvidenceNote(caseId, fileId, updated);
    this.openCaseDetail(caseId, 'beweise');
  }

  async exportDefenseDossier(caseId) {
    const c = this.cases.find(item => item.id === caseId);
    if (!c) return;
    const modalBody = document.getElementById('officialDocContent');
    if (!modalBody) return;

    const files = await this.storage.getFilesByCaseId(c.id);
    const dateNow = new Date().toLocaleDateString('de-DE');
    const notesMap = c.evidenceNotes || {};

    const evidenceBlocks = files.length > 0
      ? files.map((f, idx) => `
          <div style="border: 1px solid #cbd5e1; border-left: 3px solid #1e3a8a; border-radius: 3px; padding: 10px 14px; margin-bottom: 12px; page-break-inside: avoid; background: #ffffff;">
            <div style="display: flex; justify-content: space-between; align-items: baseline; gap: 12px; border-bottom: 1px solid #e2e8f0; padding-bottom: 5px; margin-bottom: 6px; font-family: 'Segoe UI', Arial, sans-serif;">
              <strong style="font-size: 9.2pt; color: #0f172a;">Anlage B-${idx + 1}: ${this.escapeHtml(f.name)}</strong>
              <span style="font-size: 7.8pt; color: #64748b; white-space: nowrap;">Erfasst am ${new Date(f.uploadedAt).toLocaleDateString('de-DE')}</span>
            </div>
            <div style="font-size: 9.4pt; color: #1e293b; text-align: justify; line-height: 1.55;">
              ${notesMap[f.id] ? this.sanitizeRichHtml(notesMap[f.id]) : '<span style="color:#94a3b8; font-style: italic;">Keine ergänzende Beweiswürdigung hinterlegt.</span>'}
            </div>
          </div>
        `).join('')
      : `<p style="color: #64748b; font-style: italic; margin: 0 0 16px 0;">Keine Beweismittel in der Akte hinterlegt.</p>`;

    modalBody.innerHTML = `
      ${c.notes ? `
        <div class="no-print" style="margin-bottom: 14px; padding: 10px 14px; background: rgba(15, 23, 42, 0.85); border: 1px solid rgba(197, 160, 89, 0.35); border-radius: 8px; display: flex; justify-content: space-between; align-items: center; gap: 12px; color: #e2e8f0; font-size: 0.86rem;">
          <label style="display: flex; align-items: center; gap: 8px; cursor: pointer; margin: 0;">
            <input type="checkbox" id="toggleInternalDossierPart" onchange="document.getElementById('dossierPartB').style.display = this.checked ? 'block' : 'none';">
            <span><strong>🔒 Interne Kanzlei-Notizen (Teil B)</strong> mit in dieses PDF aufnehmen</span>
          </label>
          <span style="font-size: 0.76rem; color: #94a3b8;">Standard: Aus (reine Gerichtsvorlage)</span>
        </div>
      ` : ''}
      <div class="official-letterhead-card" style="font-family: 'Georgia', 'Times New Roman', serif; font-size: 10.4pt; line-height: 1.5; color: #0f172a; padding: 18mm 20mm 16mm 24mm; position: relative; overflow: hidden;">
        <img src="assets/logo.jpg" alt="" style="position: absolute; top: 50%; left: 50%; transform: translate(-50%, -50%); width: 320px; height: 320px; border-radius: 50%; opacity: 0.04; pointer-events: none; z-index: 0;">

        <!-- DECKBLATT (SEITE 1) -->
        <div style="min-height: 230mm; display: flex; flex-direction: column; justify-content: space-between; page-break-after: always; position: relative; z-index: 1;">
          <div style="text-align: center; padding-top: 12mm;">
            <img src="assets/logo.jpg" alt="Kanzlei Logo" style="width: 96px; height: 96px; border-radius: 50%; object-fit: cover; border: 2.5px solid #b8862d; box-shadow: 0 6px 18px rgba(0,0,0,0.15); margin-bottom: 14px;">
            <div style="font-size: 1.45rem; font-weight: 700; letter-spacing: 0.08em; color: #0f172a;">KANZLEI DR. JUR. LARS BAUMANN</div>
            <div style="font-family: 'Segoe UI', Arial, sans-serif; font-size: 0.85rem; color: #475569; margin-top: 4px;">Rechtsanwalt • Fachanwalt für Strafrecht &amp; Zivilrecht • Berlin</div>
            <div style="width: 120px; height: 2px; background: #b8862d; margin: 22px auto;"></div>
          </div>

          <div style="border: 1.5px solid #0f172a; border-top: 4px solid #b8862d; padding: 26px 30px; background: #f8fafc; text-align: center;">
            <div style="font-family: 'Segoe UI', Arial, sans-serif; font-size: 0.78rem; letter-spacing: 0.14em; text-transform: uppercase; color: #1e3a8a; font-weight: 700; margin-bottom: 8px;">
              Offizielle Verfahrensakte der Verteidigung
            </div>
            <h1 style="font-size: 1.85rem; letter-spacing: 0.06em; text-transform: uppercase; margin: 0 0 10px 0; color: #0f172a;">
              Verteidigungskonvolut
            </h1>
            <div style="font-family: var(--font-mono); font-size: 1.05rem; font-weight: 700; color: #1e3a8a; margin-bottom: 18px;">
              Aktenzeichen: ${c.az}
            </div>
            <div style="font-size: 0.96rem; color: #1e293b; line-height: 1.7; text-align: left; border-top: 1px solid #cbd5e1; padding-top: 14px;">
              <strong>Mandant / Beschuldigter:</strong> ${this.escapeHtml(c.clientName)}<br>
              <strong>Gegenseite / Behörde:</strong> ${this.escapeHtml(c.opponent)}<br>
              <strong>Rechtsgebiet / Gegenstand:</strong> ${this.escapeHtml(c.caseType)}<br>
              <strong>Erstellungsdatum:</strong> Berlin, den ${dateNow}
            </div>
          </div>

          <div style="font-size: 9.2pt; color: #334155; text-align: justify; line-height: 1.6; margin: 18px 0;">
            <strong>Vorbemerkung:</strong> Dieses Verteidigungskonvolut dient der strukturierten Darstellung des verfahrensrelevanten Sachverhalts, der benannten Zeugen sowie der systematischen Übersicht sämtlicher durch die Verteidigung gesicherter Beweismittel. <strong>Teil A</strong> ist zur offiziellen Vorlage bei Gericht bzw. der Staatsanwaltschaft bestimmt. <strong>Teil B</strong> enthält ausschließlich vertrauliche kanzleiinterne Vermerke (§ 203 StGB) und ist vor einer Weitergabe an Dritte abzutrennen.
          </div>

          <div style="border-top: 1px solid #cbd5e1; padding-top: 10px; display: flex; justify-content: space-between; font-family: 'Segoe UI', Arial, sans-serif; font-size: 7.5pt; color: #64748b;">
            <span>Kanzlei Dr. jur. Lars Baumann • Kurfürstendamm 182 • 10707 Berlin</span>
            <span>Tel: 907-999-3919 • ${c.securityLevel === 'vs' ? 'VS § 203 StGB' : 'Vertraulich'}</span>
          </div>
        </div>

        <!-- TEIL A: GERICHTSVORLAGE -->
        <div style="position: relative; z-index: 1;">
          <div style="display: flex; justify-content: space-between; align-items: center; border-bottom: 2px solid #0f172a; padding-bottom: 8px; margin-bottom: 16px; font-family: 'Segoe UI', Arial, sans-serif;">
            <strong style="color: #1e3a8a; font-size: 0.9rem; letter-spacing: 0.05em;">TEIL A — ZUR VORLAGE BEI GERICHT / STAATSANWALTSCHAFT</strong>
            <span style="font-size: 0.8rem; color: #64748b;">AZ: ${c.az} • ${dateNow}</span>
          </div>

          <h3 style="font-size: 10.5pt; border-bottom: 1px solid #cbd5e1; padding-bottom: 4px; margin: 0 0 8px 0; color: #1e3a8a;">I. Sachverhalt &amp; Mandantenbegehren</h3>
          <p style="margin: 0 0 10px 0; text-align: justify;">${this.escapeHtml(c.description || 'Kein Sachverhalt hinterlegt.').replace(/\n/g, '<br>')}</p>
          ${c.demands ? `<p style="margin: 0 0 14px 0;"><strong>Forderung / Verteidigungsziel:</strong> ${this.escapeHtml(c.demands)}</p>` : ''}

          <h3 style="font-size: 10.5pt; border-bottom: 1px solid #cbd5e1; padding-bottom: 4px; margin: 16px 0 8px 0; color: #1e3a8a;">II. Zeugen &amp; Beteiligte</h3>
          <p style="margin: 0 0 14px 0;">${this.escapeHtml(c.witnesses || 'Keine Zeugen benannt.').replace(/\n/g, '<br>')}</p>

          <h3 style="font-size: 10.5pt; border-bottom: 1px solid #cbd5e1; padding-bottom: 4px; margin: 16px 0 10px 0; color: #1e3a8a;">III. Beweismittelverzeichnis &amp; Würdigung (${files.length} Anlagen)</h3>
          <div style="margin-bottom: 20px;">${evidenceBlocks}</div>

          <div class="letterhead-footer-sign" style="margin-top: 24px;">
            <div style="display: flex; flex-direction: column; align-items: center; gap: 4px;">
              <img src="assets/logo.jpg" alt="Kanzleisiegel" style="width: 82px; height: 82px; border-radius: 50%; object-fit: cover; border: 2px solid #b8862d; box-shadow: 0 4px 14px rgba(0, 0, 0, 0.2);">
              <span style="font-size: 0.68rem; text-transform: uppercase; letter-spacing: 0.08em; color: #64748b; font-weight: 600;">Kanzleisiegel</span>
            </div>
            <div class="signature-block">
              <div class="signature-svg">Dr. Lars Baumann</div>
              <div style="font-size: 0.85rem; font-weight: 600; color: #334155; margin-top: 4px;">
                Dr. jur. Lars Baumann<br>
                Rechtsanwalt • Fachanwalt für Strafrecht
              </div>
            </div>
          </div>
        </div>

        <!-- TEIL B: KANZLEI-INTERNE HANDAKTE (GETRENNT, STANDARDMÄSSIG AUSGEBLENDET) -->
        ${c.notes ? `
          <div id="dossierPartB" style="display: none; page-break-before: always; margin-top: 32px; padding-top: 18px; border-top: 2px dashed #dc2626; position: relative; z-index: 1;">
            <div style="background: #fef2f2; border: 1.5px solid #dc2626; border-left: 5px solid #b91c1c; padding: 10px 14px; margin-bottom: 16px; font-family: 'Segoe UI', Arial, sans-serif;">
              <div style="font-size: 0.88rem; font-weight: 800; color: #991b1b; letter-spacing: 0.04em;">🔒 TEIL B — NUR FÜR DEN KANZLEI-INTERNEN GEBRAUCH</div>
              <div style="font-size: 0.78rem; color: #7f1d1d;">Streng vertrauliche Handakte (§ 203 StGB). Nicht zur Weitergabe an Gericht, Staatsanwaltschaft oder Gegenseite bestimmt.</div>
            </div>
            <h3 style="font-size: 10.5pt; border-bottom: 1px solid #cbd5e1; padding-bottom: 4px; margin: 0 0 10px 0; color: #991b1b;">Interne Verteidigungsstrategie &amp; Kanzleivermerke</h3>
            <p style="margin: 0; text-align: justify; line-height: 1.6;">${this.escapeHtml(c.notes).replace(/\n/g, '<br>')}</p>
          </div>
        ` : ''}

        <div style="margin-top: 28px; padding-top: 10px; border-top: 1px solid #cbd5e1; display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; font-family: 'Segoe UI', Arial, sans-serif; font-size: 6.8pt; color: #64748b; line-height: 1.45; position: relative; z-index: 1;">
          <div><strong style="color: #334155;">Kanzlei Dr. jur. Lars Baumann</strong><br>Kurfürstendamm 182<br>10707 Berlin</div>
          <div><strong style="color: #334155;">Kontakt &amp; beA</strong><br>Tel: 907-999-3919<br>baumann@kanzlei-berlin-strafrecht.de</div>
          <div><strong style="color: #334155;">Zulassung &amp; Kammer</strong><br>Rechtsanwaltskammer Berlin<br>Fachanwalt für Strafrecht • Gerichtsstand Berlin</div>
        </div>
      </div>
    `;

    const safeAz = (c.az || 'Akte').replace(/[^a-zA-Z0-9_-]/g, '-');
    document.title = `Verteidigungskonvolut_${safeAz}`;
    this.openModal('modalOfficialDocument');
  }

  switchDetailTab(tabName, clickedBtn) {
    document.querySelectorAll('.case-tabs-nav .tab-link').forEach(btn => btn.classList.remove('active'));
    document.querySelectorAll('.tab-content-panel').forEach(p => p.classList.remove('active'));

    clickedBtn.classList.add('active');
    const panel = document.getElementById(`tab-${tabName}`);
    if (panel) panel.classList.add('active');
    this.currentDetailTab = tabName;
  }

  saveFieldChange(caseId, field, value) {
    const c = this.cases.find(item => item.id === caseId);
    if (!c) return;

    c[field] = value;
    this.saveCases(c);
    this.showToast(`Gespeichert: ${field}`, 'info');
  }

  updateCaseStatus(caseId, newStatus) {
    const c = this.cases.find(item => item.id === caseId);
    if (!c) return;
    c.status = newStatus;
    this.saveCases(c);
    this.showToast(`Status auf "${newStatus}" aktualisiert!`, 'success');
  }

  deleteCaseConfirm(caseId) {
    const c = this.cases.find(item => item.id === caseId);
    if (!c) return;

    if (confirm(`Achtung: Akte ${c.az} (${c.clientName}) unwiderruflich vernichten? Alle Notizen und Beweise werden gelöscht.`)) {
      this.cases = this.cases.filter(item => item.id !== caseId);
      this.saveCases();
      this.apiFetch(`/api/cases?id=${encodeURIComponent(caseId)}`, { method: 'DELETE' }).catch(() => { });
      this.showToast(`Akte ${c.az} vernichtet.`, 'info');
      this.navigate('dashboard');
    }
  }

  clearAllCasesPrompt() {
    if (this.cases.length === 0) {
      this.showToast('Das Aktenregister ist bereits leer.', 'info');
      return;
    }
    const entered = prompt('ACHTUNG: Möchten Sie wirklich ALLE Akten aus dem Kanzleiregister löschen?\n\nGeben Sie zur Bestätigung "LEEREN" ein:');
    if (entered === 'LEEREN') {
      this.cases = [];
      this.saveCases();
      this.apiFetch('/api/cases?id=ALL', { method: 'DELETE' }).catch(() => { });
      this.renderCasesTable();
      this.updateMetrics();
      this.showToast('Alle Akten wurden vollständig aus dem Register entfernt.', 'success');
    }
  }

  // --- MULTIMEDIA UPLOAD ---
  handleDragOver(e) {
    e.preventDefault();
    e.currentTarget.classList.add('dragover');
  }

  handleDragLeave(e) {
    e.preventDefault();
    e.currentTarget.classList.remove('dragover');
  }

  handleDrop(e, caseId) {
    e.preventDefault();
    e.currentTarget.classList.remove('dragover');

    const files = e.dataTransfer.files;
    if (files.length > 0) {
      this.processUploadedFiles(files, caseId);
    }
  }

  handleFileInput(e, caseId) {
    const files = e.target.files;
    if (files.length > 0) {
      this.processUploadedFiles(files, caseId);
    }
  }

  async processUploadedFiles(fileList, caseId) {
    const currentCase = this.cases.find(c => c.id === caseId);
    if (!currentCase) return;

    let processedCount = 0;

    for (let i = 0; i < fileList.length; i++) {
      const file = fileList[i];
      let category = 'document';
      if (file.type.startsWith('image/')) category = 'image';
      else if (file.type.startsWith('video/')) category = 'video';

      try {
        const base64Data = await this.readFileAsDataURL(file);

        const fileRecord = {
          id: 'file_' + Date.now() + '_' + Math.random().toString(36).substr(2, 6),
          caseId: caseId,
          name: file.name,
          type: file.type || 'application/octet-stream',
          category: category,
          size: file.size,
          data: base64Data,
          uploadedAt: new Date().toISOString()
        };

        await this.storage.saveFile(fileRecord);
        processedCount++;
      } catch (err) {
        console.error('Error processing file:', err);
        this.showToast(`Fehler bei ${file.name}`, 'error');
      }
    }

    if (processedCount > 0) {
      currentCase.filesCount = (currentCase.filesCount || 0) + processedCount;
      this.saveCases();
      this.showToast(`${processedCount} Beweismittel zu Akte ${currentCase.az} hinzugefügt!`, 'success');

      await this.renderCaseDetailView(currentCase);
      const activeTabBtn = document.querySelector(`.case-tabs-nav .tab-link:nth-child(2)`);
      if (activeTabBtn) this.switchDetailTab('evidence', activeTabBtn);
    }
  }

  readFileAsDataURL(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(file);
    });
  }

  async removeFile(fileId) {
    if (!confirm('Dieses Beweismittel unwiderruflich aus der Akte löschen?')) return;
    await this.storage.deleteFile(fileId);
    this.showToast('Beweismittel gelöscht.', 'info');

    const currentCase = this.cases.find(c => c.id === this.currentCaseId);
    if (currentCase) {
      const remaining = await this.storage.getFilesByCaseId(currentCase.id);
      currentCase.filesCount = remaining.length;
      this.saveCases();
      await this.renderCaseDetailView(currentCase);
      const activeTabBtn = document.querySelector(`.case-tabs-nav .tab-link:nth-child(2)`);
      if (activeTabBtn) this.switchDetailTab('evidence', activeTabBtn);
    }
  }

  // --- LIGHTBOX & VIDEO MODALS ---
  async openLightbox(fileId) {
    const record = await this.storage.getFileById(fileId);
    if (!record) return;

    const img = document.getElementById('lightboxImage');
    const title = document.getElementById('lightboxTitle');
    const meta = document.getElementById('lightboxMeta');
    const downloadBtn = document.getElementById('lightboxDownloadBtn');

    img.src = record.data;
    title.textContent = `Beweisfoto: ${record.name}`;
    meta.textContent = `${this.formatFileSize(record.size)} • Hochgeladen: ${new Date(record.uploadedAt).toLocaleString('de-DE')}`;
    downloadBtn.onclick = () => {
      const a = document.createElement('a');
      a.href = record.data;
      a.download = record.name;
      a.click();
    };

    this.openModal('modalLightbox');
  }

  closeLightbox() {
    this.closeModal('modalLightbox');
  }

  async openVideoModal(fileId) {
    const record = await this.storage.getFileById(fileId);
    if (!record) return;

    const video = document.getElementById('activeBeweisPlayer');
    const title = document.getElementById('videoModalTitle');
    const meta = document.getElementById('videoModalMeta');
    const downloadBtn = document.getElementById('videoDownloadBtn');

    video.src = record.data;
    title.textContent = `Beweisvideo / Footage: ${record.name}`;
    meta.textContent = `${this.formatFileSize(record.size)} • ${new Date(record.uploadedAt).toLocaleString('de-DE')}`;

    downloadBtn.onclick = () => {
      const a = document.createElement('a');
      a.href = record.data;
      a.download = record.name;
      a.click();
    };

    this.openModal('modalVideoPlayer');
  }

  closeVideoModal() {
    const video = document.getElementById('activeBeweisPlayer');
    if (video) {
      video.pause();
      video.src = '';
    }
    this.closeModal('modalVideoPlayer');
  }

  applySchriftsatzTemplate(caseId, templateType) {
    const c = this.cases.find(item => item.id === caseId);
    if (!c) return;

    const dateNow = new Date().toLocaleDateString('de-DE');
    let text = '';

    if (templateType === 'kanzleischreiben') {
      text = `in vorbezeichneter Angelegenheit nehme ich Bezug auf unser Gespräch und teile Ihnen Folgendes mit:\n\n[Hier Ihren Text für das Kanzleischreiben einfügen]\n\nFür Rückfragen stehe ich Ihnen jederzeit gerne unter der Rufnummer 907-999-3919 zur Verfügung.`;
      const salEl = document.getElementById('letterSalutation');
      if (salEl && !salEl.value) salEl.value = 'Sehr geehrte Damen und Herren,';
      this.saveLetterMeta(caseId);
    } else if (templateType === 'haftbeschwerde') {
      text = SchriftsatzTemplates.getHaftbeschwerde(c, dateNow);
    } else if (templateType === 'dienstbeschwerde') {
      text = SchriftsatzTemplates.getDienstbeschwerde(c, dateNow);
    } else if (templateType === 'schadensersatz') {
      text = SchriftsatzTemplates.getSchadensersatz(c, dateNow);
    } else if (templateType === 'akteneinsicht') {
      text = SchriftsatzTemplates.getAkteneinsicht(c, dateNow);
    } else if (templateType === 'verteidigungsanzeige') {
      text = SchriftsatzTemplates.getVerteidigungsanzeige(c, dateNow);
    } else if (templateType === 'einspruch') {
      text = SchriftsatzTemplates.getEinspruch(c, dateNow);
    } else if (templateType === 'mahnbescheid') {
      text = SchriftsatzTemplates.getMahnbescheid(c, dateNow);
    } else if (templateType === 'einstellung') {
      text = SchriftsatzTemplates.getEinstellung(c, dateNow);
    } else if (templateType === 'abmahnung') {
      text = SchriftsatzTemplates.getAbmahnung(c, dateNow);
    } else if (templateType === 'strafanzeige') {
      text = SchriftsatzTemplates.getStrafanzeige(c, dateNow);
    }

    const field = document.getElementById('detailSchriftsatz');
    if (field) {
      field.innerHTML = this.escapeHtml(text).replace(/\n/g, '<br>');
      this.updatePleadingStats();
      this.saveFieldChange(caseId, 'schriftsatz', field.innerHTML);
    }
  }

  saveLetterMeta(caseId) {
    const c = this.cases.find(item => item.id === caseId);
    if (!c) return;
    c.letterMeta = {
      recipient: document.getElementById('letterRecipient')?.value.trim() || '',
      address: document.getElementById('letterAddress')?.value.trim() || '',
      subject: document.getElementById('letterSubject')?.value.trim() || '',
      salutation: document.getElementById('letterSalutation')?.value.trim() || ''
    };
    this.saveCases(c);
  }

  updatePleadingStats() {
    const field = document.getElementById('detailSchriftsatz');
    const statsEl = document.getElementById('pleadingStats');
    if (!field || !statsEl) return;
    const txt = (field.innerText || field.value || '').trim();
    const words = txt ? txt.split(/\s+/).length : 0;
    const chars = txt.length;
    const pages = Math.max(1, Math.ceil(chars / 1800));
    statsEl.textContent = `${words} Wörter • ${chars} Zeichen • ca. ${pages} Seite${pages > 1 ? 'n' : ''}`;
  }

  async attachPleadingToCase(caseId) {
    const c = this.cases.find(item => item.id === caseId);
    const field = document.getElementById('detailSchriftsatz');
    if (!c || !field) return;
    const plainText = (field.innerText || field.value || '').trim();
    const content = this.sanitizeRichHtml(field.innerHTML || '');
    if (!plainText) {
      this.showToast('Bitte zuerst einen Schriftsatz formulieren.', 'error');
      return;
    }

    const lines = plainText.split('\n').map(l => l.trim()).filter(l => l.length > 0);
    const titleLine = (lines[0] && /^An (das|die)$/i.test(lines[0]) && lines[1]) ? lines[1] : (lines[0] || 'Schriftsatz');
    const now = new Date();
    const timestamp = `${now.toLocaleDateString('de-DE')}, ${now.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}`;

    if (!Array.isArray(c.pleadingsHistory)) c.pleadingsHistory = [];
    c.pleadingsHistory.unshift({
      id: 'pl_' + Date.now(),
      timestamp,
      title: titleLine.slice(0, 65),
      preview: plainText.replace(/\s+/g, ' ').slice(0, 110) + (plainText.length > 110 ? '...' : ''),
      content
    });
    c.schriftsatz = content;
    localStorage.setItem(this.storageKey, JSON.stringify(this.cases));
    this.updateMetrics();
    await this.syncSettingToCloud('pleadings_' + caseId, c.pleadingsHistory);
    await this.syncCaseToCloud(c);
    this.openCaseDetail(caseId, 'schriftsatz');
    this.showToast('Schriftsatz mit Zeitstempel an Akte angehängt!', 'success');
  }

  loadPleadingFromHistory(caseId, entryId) {
    const c = this.cases.find(item => item.id === caseId);
    if (!c || !Array.isArray(c.pleadingsHistory)) return;
    const entry = c.pleadingsHistory.find(p => p.id === entryId);
    if (!entry) return;
    c.schriftsatz = entry.content;
    this.saveCases(c);
    const field = document.getElementById('detailSchriftsatz');
    if (field) {
      field.innerHTML = /<[a-z][\s\S]*>/i.test(entry.content || '') ? this.sanitizeRichHtml(entry.content) : this.escapeHtml(entry.content || '').replace(/\n/g, '<br>');
      this.updatePleadingStats();
    }
    this.exportOfficialDocument(caseId);
  }

  async deletePleadingHistory(caseId, entryId) {
    const c = this.cases.find(item => item.id === caseId);
    if (!c || !Array.isArray(c.pleadingsHistory)) return;
    c.pleadingsHistory = c.pleadingsHistory.filter(p => p.id !== entryId);
    localStorage.setItem(this.storageKey, JSON.stringify(this.cases));
    await this.syncSettingToCloud('pleadings_' + caseId, c.pleadingsHistory);
    this.saveCases(c);
    this.openCaseDetail(caseId, 'schriftsatz');
  }

  toggleRedaction(caseId) {
    if (!this.unredactedCases) this.unredactedCases = new Set();
    if (this.unredactedCases.has(caseId)) {
      this.unredactedCases.delete(caseId);
    } else {
      this.unredactedCases.add(caseId);
    }
    this.openCaseDetail(caseId);
  }

  exportAllDatabase() {
    const dataStr = 'data:text/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(this.cases, null, 2));
    const dlAnchor = document.createElement('a');
    dlAnchor.setAttribute('href', dataStr);
    dlAnchor.setAttribute('download', `Kanzlei_Lars_Baumann_Berlin_Backup_${new Date().toISOString().slice(0, 10)}.json`);
    dlAnchor.click();
    this.showToast('Datenbank-Backup heruntergeladen!', 'success');
  }

  openModal(modalId) {
    const m = document.getElementById(modalId);
    if (m) m.classList.add('active');
  }

  closeModal(modalId) {
    const m = document.getElementById(modalId);
    if (m) m.classList.remove('active');
    if (modalId === 'modalOfficialDocument') {
      document.title = 'Kanzlei Dr. jur. Lars Baumann • Strafrecht & Zivilrecht Berlin';
    }
  }

  showToast(message, type = 'info') {
    const container = document.getElementById('toastContainer');
    if (!container) return;

    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;

    let icon = 'ℹ️';
    if (type === 'success') icon = '✓';
    if (type === 'error') icon = '⚠️';

    toast.innerHTML = `<span>${icon}</span> <span>${this.escapeHtml(message)}</span>`;
    container.appendChild(toast);

    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transform = 'translateX(100%)';
      toast.style.transition = 'all 0.3s ease';
      setTimeout(() => toast.remove(), 300);
    }, 3500);
  }

  formatFileSize(bytes) {
    if (!bytes || bytes === 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
  }

  escapeHtml(str) {
    if (!str) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }
}

const app = new KanzleiApp();
window.app = app;

document.addEventListener('DOMContentLoaded', () => {
  app.init();
});
