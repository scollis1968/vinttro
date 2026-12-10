/**
 * VISP Header Bar — Search / Create & Unknown Caller Triage Panel
 * Mounts directly beneath the VISP header bar without blocking call controls.
 */
window.VispUnknownCallerBar = (() => {
  const cfg = (typeof window !== 'undefined' && window.vinttroConfig) ? window.vinttroConfig : {};
  const rawNodeUrl = cfg.nodeApiUrl || cfg.apiBase || '';
  const NODE_BASE = rawNodeUrl
    ? String(rawNodeUrl).replace(/\/api\/?$/, '').replace(/\/+$/, '')
    : null;

  const SUITECRM_BASE = cfg.suiteCrmUrl
    ? String(cfg.suiteCrmUrl).replace(/\/+$/, '')
    : (typeof window !== 'undefined' && window.location ? window.location.origin : '');

  function requireNodeBase() {
    if (!NODE_BASE) {
      const msg = '[VispUnknownCallerBar] Missing vinttroConfig.nodeApiUrl or apiBase; refusing to guess an environment URL.';
      console.error(msg);
      throw new Error(msg);
    }
    return NODE_BASE;
  }

  function buildApiUrl(path) {
    const cleanPath = path.startsWith('/') ? path : `/${path}`;
    return `${requireNodeBase()}${cleanPath}`;
  }

  function buildSuiteCrmDetailUrl(moduleType, recordId) {
    const safeModule = moduleType === 'Contacts' ? 'Contacts' : 'Leads';
    const baseCrm = CONFIG.suiteCrmBaseUrl.replace(/\/+$/, '');
    return `${baseCrm}/index.php?module=${encodeURIComponent(safeModule)}&action=DetailView&record=${encodeURIComponent(recordId)}`;
  }

  function buildVispClientViewUrl(clientId) {
    if (!clientId) return null;
    const origin = (typeof window !== 'undefined' && window.location && window.location.origin)
      ? window.location.origin.replace(/\/+$/, '')
      : 'http://localhost:8083';
    return `${origin}/visp/client-view/?client_id=${encodeURIComponent(clientId)}`;
  }

  function extractCreatedRecordId(data) {
    if (!data || typeof data !== 'object') return null;
    return (
      data.client_id ||
      data.record_id ||
      data.id ||
      data.created_id ||
      data.primary_account_id ||
      data.commercial_account_id ||
      data.private_account_id ||
      data.data?.client_id ||
      data.data?.record_id ||
      data.data?.id ||
      data.record?.id ||
      null
    );
  }

  const CONFIG = {
    headerHeightPx: 56,
    suiteCrmBaseUrl: SUITECRM_BASE
  };

  const state = {
    isOpen: false,
    isMinimized: false,
    mode: 'manual', // 'manual' | 'call'
    view: 'SEARCH', // 'SEARCH' | 'SCENARIO_1' | 'SCENARIO_3'
    callId: null,
    rawCli: '',
    displayCli: 'Withheld / Unknown',
    startedAt: null,
    callEnded: false,
    timerId: null,
    autoCloseTimerId: null,
    query: '',
    results: [],
    searching: false,
    notes: '',
    showDismissMenu: false,
    submitting: false,
    configError: null
  };

  let debounceTimer = null;
  let searchAbortController = null;

  function isCallMode() {
    return state.mode === 'call';
  }

  // --- Formatting & Validation Helpers ---
  const esc = (v) =>
    String(v || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  function formatClientTitle(hit) {
    const baseName = hit.account_name || hit.contact_name || 'Unnamed Client';
    const hasPrivateTag = /\(private\)/i.test(baseName);
    const label = hit.is_private && !hasPrivateTag ? `${baseName} (Private)` : baseName;
    if (hit.contact_name && hit.contact_name.toLowerCase() !== baseName.toLowerCase()) {
      return `${label} · via ${hit.contact_name}`;
    }
    return label;
  }

  function toE164(cli) {
    const digits = String(cli || '').replace(/[^\d+]/g, '');
    if (/^0[1237]\d{9}$/.test(digits)) return '+44' + digits.slice(1);
    return digits;
  }

  function formatUkCli(cli) {
    const e164 = toE164(cli);
    if (/^\+447\d{9}$/.test(e164)) return '0' + e164.slice(3, 7) + ' ' + e164.slice(7);
    if (/^\+44[123]\d{9}$/.test(e164)) return '0' + e164.slice(3, 7) + ' ' + e164.slice(7);
    return cli || 'Withheld / Unknown';
  }

  function inferPhoneSlot(cli) {
    return toE164(cli).startsWith('+447') ? 'phone_mobile' : 'phone_work';
  }

  function elapsedText() {
    const sec = state.startedAt ? Math.max(0, Math.floor((Date.now() - state.startedAt) / 1000)) : 0;
    return `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;
  }

  function elapsedSeconds() {
    return state.startedAt ? Math.max(1, Math.floor((Date.now() - state.startedAt) / 1000)) : 0;
  }

  // --- Scoped Styles ---
  function ensureStyles() {
    if (document.getElementById('visp-uc-styles')) return;
    const style = document.createElement('style');
    style.id = 'visp-uc-styles';
    style.textContent = `
      #visp-uc-panel {
        position: fixed;
        top: ${CONFIG.headerHeightPx + 8}px;
        right: 16px;
        width: 400px;
        max-height: calc(100vh - ${CONFIG.headerHeightPx + 24}px);
        background: #ffffff;
        border: 1px solid #cbd5e1;
        border-radius: 10px;
        box-shadow: 0 12px 32px rgba(15, 23, 42, 0.18);
        z-index: 9500;
        display: flex;
        flex-direction: column;
        font-family: inherit;
        font-size: 13px;
        color: #1e293b;
        overflow: hidden;
      }
      #visp-uc-panel.minimized {
        width: auto;
        max-height: none;
      }
      .vuc-head {
        background: #0f172a;
        color: #f8fafc;
        padding: 10px 14px;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
      }
      .vuc-cli { font-size: 15px; font-weight: 700; }
      .vuc-status {
        display: inline-flex; align-items: center; gap: 6px;
        font-size: 11px; color: #cbd5e1; margin-top: 2px;
      }
      .vuc-dot { width: 7px; height: 7px; border-radius: 50%; background: #22c55e; }
      .vuc-dot.ended { background: #ef4444; }
      .vuc-head-btn {
        background: rgba(255,255,255,0.12); border: none; color: #fff;
        padding: 4px 8px; border-radius: 5px; cursor: pointer; font-size: 12px;
      }
      .vuc-head-btn:hover {
        background: rgba(255,255,255,0.2);
      }
      .vuc-body { padding: 14px; overflow-y: auto; flex: 1; }
      .vuc-foot {
        background: #f8fafc; border-top: 1px solid #e2e8f0;
        padding: 10px 14px; position: relative;
      }
      .vuc-notes {
        width: 100%; box-sizing: border-box; border: 1px solid #cbd5e1;
        border-radius: 6px; padding: 6px 8px; font-size: 12.5px;
        min-height: 44px; resize: vertical;
      }
      .vuc-foot-row {
        display: flex; justify-content: space-between; align-items: center; margin-top: 6px;
      }
      .vuc-dismiss-btn {
        background: none; border: none; color: #dc2626; font-size: 12px;
        font-weight: 600; cursor: pointer; padding: 2px 0;
      }
      .vuc-popover {
        position: absolute; bottom: 38px; left: 14px; background: #fff;
        border: 1px solid #cbd5e1; border-radius: 8px; padding: 6px;
        box-shadow: 0 8px 20px rgba(0,0,0,0.15); display: flex; gap: 6px;
      }
      .vuc-field { margin-bottom: 11px; }
      .vuc-label { display: block; font-size: 12px; font-weight: 600; color: #334155; margin-bottom: 4px; }
      .vuc-req { color: #dc2626; }
      .vuc-input, .vuc-select {
        width: 100%; box-sizing: border-box; padding: 7px 9px;
        border: 1px solid #cbd5e1; border-radius: 6px; font-size: 13px; background: #fff;
      }
      .vuc-input:focus, .vuc-select:focus {
        outline: none; border-color: #2563eb; box-shadow: 0 0 0 2px rgba(37,99,235,0.15);
      }
      .vuc-card {
        border: 1px solid #e2e8f0; border-radius: 7px; padding: 9px 11px;
        margin-bottom: 7px; cursor: pointer; transition: 0.15s ease;
      }
      .vuc-card:hover { border-color: #2563eb; background: #eff6ff; }
      .vuc-card-top { display: flex; justify-content: space-between; font-weight: 600; gap: 8px; }
      .vuc-card-sub { font-size: 11.5px; color: #64748b; margin-top: 2px; }
      .vuc-tag {
        font-size: 10px; font-weight: 700; text-transform: uppercase;
        background: #e2e8f0; color: #334155; padding: 2px 6px; border-radius: 4px;
        white-space: nowrap;
      }
      .vuc-tag--opp { background: #dbeafe; color: #1d4ed8; }
      button.vuc-tag-btn {
        border: 1px solid #cbd5e1; cursor: pointer; font-family: inherit; line-height: 1.2;
      }
      button.vuc-tag-btn:hover {
        background: #dbeafe; border-color: #93c5fd; color: #1d4ed8;
      }
      .vuc-btn {
        width: 100%; padding: 8px 12px; border-radius: 6px; font-weight: 600;
        font-size: 13px; cursor: pointer; border: 1px solid transparent;
      }
      .vuc-btn-primary { background: #2563eb; color: #fff; }
      .vuc-btn-primary:disabled { background: #93c5fd; cursor: not-allowed; }
      .vuc-btn-alt { background: #f1f5f9; color: #0f172a; border-color: #cbd5e1; margin-top: 7px; }
      .vuc-btn-alt:hover { background: #e2e8f0; }
      .vuc-back {
        background: none; border: none; color: #2563eb; font-weight: 600;
        font-size: 12px; cursor: pointer; padding: 0; margin-bottom: 10px;
      }
      .vuc-alert {
        background: #fef3c7; border: 1px solid #f59e0b; color: #92400e;
        padding: 8px 10px; border-radius: 6px; font-size: 12px; margin-bottom: 11px;
      }
      .vuc-guard {
        background: #fef2f2; border: 1px solid #fecaca; padding: 8px 10px;
        border-radius: 6px; font-size: 12px; margin-bottom: 11px;
      }
      .vuc-seg { display: flex; border: 1px solid #cbd5e1; border-radius: 6px; overflow: hidden; }
      .vuc-seg button {
        flex: 1; padding: 6px; border: none; background: #f8fafc; font-weight: 600; cursor: pointer;
      }
      .vuc-seg button.active { background: #2563eb; color: #fff; }
      .vuc-toast {
        position: fixed; top: ${CONFIG.headerHeightPx + 12}px; right: 16px;
        background: #16a34a; color: #fff; padding: 10px 14px; border-radius: 8px;
        font-weight: 600; z-index: 9600; box-shadow: 0 6px 16px rgba(0,0,0,0.16);
      }
    `;
    document.head.appendChild(style);
  }

  function toast(msg) {
    const el = document.createElement('div');
    el.className = 'vuc-toast';
    el.textContent = msg;
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 2600);
  }

  function getHost() {
    let el = document.getElementById('visp-uc-panel');
    if (!el) {
      el = document.createElement('div');
      el.id = 'visp-uc-panel';
      document.body.appendChild(el);
    }
    return el;
  }

  // --- Render Shell ---
  function render() {
    const host = getHost();
    if (!state.isOpen) {
      host.style.display = 'none';
      return;
    }
    host.style.display = 'flex';
    const onCall = isCallMode();
    const showMinimizedPill = onCall && state.isMinimized;
    host.className = showMinimizedPill ? 'minimized' : '';

    if (showMinimizedPill) {
      host.innerHTML = `
        <div class="vuc-head">
          <div style="display:flex; align-items:center; gap:8px;">
            <span class="vuc-dot ${state.callEnded ? 'ended' : ''}"></span>
            <span style="font-weight:600;">${esc(state.displayCli)}</span>
            <span id="vuc-timer" style="font-size:11px; color:#cbd5e1;">${elapsedText()}</span>
          </div>
          <button type="button" class="vuc-head-btn" id="vuc-expand">Expand</button>
        </div>
      `;
      document.getElementById('vuc-expand').onclick = () => {
        state.isMinimized = false;
        render();
      };
      return;
    }

    const headerTitle = onCall ? state.displayCli : 'Search / Create';
    const headActionLabel = onCall ? 'Minimize' : 'Close';
    const headActionTitle = onCall ? 'Minimize to pill' : 'Close panel';
    const headActionId = onCall ? 'vuc-minimize' : 'vuc-close';

    host.innerHTML = `
      <div class="vuc-head">
        <div>
          <div class="vuc-cli">${esc(headerTitle)}</div>
          ${onCall ? `
            <div class="vuc-status">
              <span class="vuc-dot ${state.callEnded ? 'ended' : ''}"></span>
              <span>${state.callEnded ? 'Call Ended' : 'Unknown Caller'}</span>
              <span>&bull;</span>
              <span id="vuc-timer">${elapsedText()}</span>
            </div>
          ` : ''}
        </div>
        <button type="button" class="vuc-head-btn" id="${headActionId}" title="${esc(headActionTitle)}">${headActionLabel}</button>
      </div>

      <div class="vuc-body" id="vuc-body"></div>

      ${onCall ? `
        <div class="vuc-foot">
          <textarea class="vuc-notes" id="vuc-notes" placeholder="Quick call notes (saved to SuiteCRM Call)...">${esc(state.notes)}</textarea>
          <div class="vuc-foot-row">
            <button type="button" class="vuc-dismiss-btn" id="vuc-dismiss">Dismiss / Not a Client</button>
            <span style="font-size:11px; color:#64748b;">Syncs to SuiteCRM</span>
          </div>
          ${state.showDismissMenu ? `
            <div class="vuc-popover">
              <button type="button" class="vuc-btn-alt" style="margin:0; padding:5px 9px; font-size:12px;" id="vuc-wrong">Wrong Number</button>
              <button type="button" class="vuc-btn-alt" style="margin:0; padding:5px 9px; font-size:12px; color:#dc2626;" id="vuc-spam">Spam / Cold Call</button>
            </div>
          ` : ''}
        </div>
      ` : ''}
    `;

    if (onCall) {
      document.getElementById('vuc-minimize').onclick = () => { state.isMinimized = true; render(); };
      document.getElementById('vuc-notes').oninput = (e) => { state.notes = e.target.value; };
      document.getElementById('vuc-dismiss').onclick = () => {
        state.showDismissMenu = !state.showDismissMenu;
        render();
      };
      if (state.showDismissMenu) {
        document.getElementById('vuc-wrong').onclick = () => dismissCall('dismissed_wrong_number');
        document.getElementById('vuc-spam').onclick = () => dismissCall('dismissed_spam');
      }
    } else {
      document.getElementById('vuc-close').onclick = () => close();
    }

    const body = document.getElementById('vuc-body');
    if (state.configError) {
      body.innerHTML = `<div class="vuc-guard"><strong>Configuration Error:</strong> ${esc(state.configError)}</div>`;
      return;
    }

    if (state.view === 'SEARCH') renderSearch(body);
    else if (state.view === 'SCENARIO_1') renderScenario1(body);
    else if (state.view === 'SCENARIO_3') renderScenario3(body);
  }

  // --- View A: Search-First via /api/clients/search ---
  function renderSearchResultsList(listEl) {
    if (!listEl) return;

    if (state.searching) {
      listEl.innerHTML = `<p style="color:#64748b; font-size:12px;">Searching clients...</p>`;
      return;
    }

    if (state.query.trim().length < 3) {
      listEl.innerHTML = `<p style="color:#64748b; font-size:12px;">Type 3+ characters to search by client, postcode, or reg.</p>`;
      return;
    }

    if (!state.results.length) {
      listEl.innerHTML = `<p style="color:#64748b; font-size:12px;">No matching clients, postcodes, or reg numbers found.</p>`;
      return;
    }

    listEl.innerHTML = state.results.map((hit, i) => {
      const oppLabel = hit.match?.opportunity_label;
      const tagText = hit.match?.field === 'opp' ? 'Opp / Reg' : hit.match?.field === 'postcode' ? 'Postcode' : 'Client';
      const tagClass = hit.match?.field === 'opp' ? 'vuc-tag vuc-tag--opp' : 'vuc-tag';
      const clientId = hit.client_id || hit.id || '';
      const isClientMatch = tagText === 'Client' && Boolean(clientId);

      const badgeHtml = isClientMatch
        ? `<button type="button" class="${tagClass} vuc-tag-btn" data-client-id="${esc(clientId)}" title="Open Client View">Client</button>`
        : `<span class="${tagClass}">${esc(tagText)}</span>`;

      return `
        <div class="vuc-card" data-i="${i}" data-client-id="${esc(clientId)}">
          <div class="vuc-card-top">
            <span>${esc(formatClientTitle(hit))}</span>
            ${badgeHtml}
          </div>
          ${oppLabel ? `<div class="vuc-card-sub" style="color:#1d4ed8; font-weight:500;">Opp: ${esc(oppLabel)}</div>` : ''}
          <div class="vuc-card-sub">${esc(hit.primary_address || 'No address')}</div>
          <div class="vuc-card-sub">Phone: ${esc(hit.phone || 'None')}</div>
        </div>
      `;
    }).join('');

    listEl.querySelectorAll('.vuc-tag-btn[data-client-id]').forEach((btn) => {
      btn.onclick = (e) => {
        e.stopPropagation();
        const url = buildVispClientViewUrl(btn.dataset.clientId);
        if (url) {
          window.location.assign(url);
        }
      };
    });

    listEl.querySelectorAll('.vuc-card').forEach((card) => {
      card.onclick = () => {
        const hit = state.results[Number(card.dataset.i)];
        const clientId = hit?.client_id || hit?.id || card.dataset.clientId;
        const url = buildVispClientViewUrl(clientId);
        if (url) {
          window.location.assign(url);
        }
      };
    });
  }

  function renderSearch(body) {
    body.innerHTML = `
      <div class="vuc-field">
        <label class="vuc-label">Search Clients, Postcodes &amp; Regs</label>
        <input type="text" class="vuc-input" id="vuc-search-box" placeholder="Name, postcode, or reg (3+ chars)..." value="${esc(state.query)}" autocomplete="off" />
      </div>
      <div id="vuc-search-results"></div>
      <div style="border-top:1px solid #e2e8f0; margin-top:12px; padding-top:10px;">
        <button type="button" class="vuc-btn vuc-btn-alt" id="vuc-btn-s1">+ New Contact / Lead</button>
        <button type="button" class="vuc-btn vuc-btn-alt" id="vuc-btn-s3">+ Known Acturis Client (Not in CRM)</button>
      </div>
    `;

    const listEl = document.getElementById('vuc-search-results');
    renderSearchResultsList(listEl);

    const input = document.getElementById('vuc-search-box');
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);

    input.oninput = (e) => {
      state.query = e.target.value;
      clearTimeout(debounceTimer);
      if (searchAbortController) {
        searchAbortController.abort();
        searchAbortController = null;
      }

      const trimmed = state.query.trim();
      if (trimmed.length < 3) {
        state.results = [];
        state.searching = false;
        renderSearchResultsList(listEl);
        return;
      }

      debounceTimer = setTimeout(async () => {
        const controller = new AbortController();
        searchAbortController = controller;
        state.searching = true;
        renderSearchResultsList(listEl);

        try {
          const url = `${buildApiUrl('/api/clients/search')}?q=${encodeURIComponent(trimmed)}&limit=5`;
          const res = await fetch(url, { signal: controller.signal });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const json = await res.json();
          state.results = (json.results || []).slice(0, 5);
        } catch (err) {
          if (err.name === 'AbortError') return;
          state.results = [];
        } finally {
          if (!controller.signal.aborted) {
            state.searching = false;
            renderSearchResultsList(listEl);
          }
        }
      }, 200);
    };

    document.getElementById('vuc-btn-s1').onclick = () => { state.view = 'SCENARIO_1'; render(); };
    document.getElementById('vuc-btn-s3').onclick = () => { state.view = 'SCENARIO_3'; render(); };
  }

  // --- View B: Scenario 1 (New Contact / Lead) ---
  function renderScenario1(body) {
    let moduleType = 'Leads';
    let first = '';
    let last = '';
    let email = '';
    let lob = '';
    let company = '';
    const slot = inferPhoneSlot(state.rawCli);

    function paint() {
      const valid = first.trim() && last.trim() && lob && (lob !== 'Commercial' || company.trim());
      const submitLabel = state.submitting
        ? 'Creating...'
        : (isCallMode() ? 'Create & Link Call' : `Create ${moduleType === 'Leads' ? 'Lead' : 'Contact'}`);

      body.innerHTML = `
        <button type="button" class="vuc-back" id="vuc-back">&larr; Back to Search</button>

        <div class="vuc-field">
          <label class="vuc-label">Create As</label>
          <div class="vuc-seg">
            <button type="button" class="${moduleType === 'Leads' ? 'active' : ''}" id="s1-lead">Lead</button>
            <button type="button" class="${moduleType === 'Contacts' ? 'active' : ''}" id="s1-contact">Contact</button>
          </div>
        </div>

        <div class="vuc-field">
          <label class="vuc-label">First Name <span class="vuc-req">*</span></label>
          <input type="text" class="vuc-input" id="s1-first" value="${esc(first)}" />
        </div>

        <div class="vuc-field">
          <label class="vuc-label">Last Name <span class="vuc-req">*</span></label>
          <input type="text" class="vuc-input" id="s1-last" value="${esc(last)}" />
        </div>

        <div class="vuc-field">
          <label class="vuc-label">Email Address</label>
          <input type="email" class="vuc-input" id="s1-email" value="${esc(email)}" />
        </div>

        <div class="vuc-field">
          <label class="vuc-label">Line of Business <span class="vuc-req">*</span></label>
          <select class="vuc-select" id="s1-lob">
            <option value="">Select...</option>
            <option value="Personal_Lines" ${lob === 'Personal_Lines' ? 'selected' : ''}>Personal Lines</option>
            <option value="Commercial" ${lob === 'Commercial' ? 'selected' : ''}>Commercial</option>
            <option value="Motor" ${lob === 'Motor' ? 'selected' : ''}>Motor</option>
            <option value="Property" ${lob === 'Property' ? 'selected' : ''}>Property</option>
            <option value="Other" ${lob === 'Other' ? 'selected' : ''}>Other</option>
          </select>
        </div>

        <div class="vuc-field">
          <label class="vuc-label">Company / Trading Name ${lob === 'Commercial' ? '<span class="vuc-req">*</span>' : ''}</label>
          <input type="text" class="vuc-input" id="s1-comp" value="${esc(company)}" />
        </div>

        <button type="button" class="vuc-btn vuc-btn-primary" id="s1-save" ${!valid || state.submitting ? 'disabled' : ''}>
          ${esc(submitLabel)}
        </button>
      `;

      document.getElementById('vuc-back').onclick = () => { state.view = 'SEARCH'; render(); };
      document.getElementById('s1-lead').onclick = () => { moduleType = 'Leads'; paint(); };
      document.getElementById('s1-contact').onclick = () => { moduleType = 'Contacts'; paint(); };
      document.getElementById('s1-first').oninput = (e) => { first = e.target.value; toggleBtn(); };
      document.getElementById('s1-last').oninput = (e) => { last = e.target.value; toggleBtn(); };
      document.getElementById('s1-email').oninput = (e) => { email = e.target.value; };
      document.getElementById('s1-lob').onchange = (e) => { lob = e.target.value; paint(); };
      document.getElementById('s1-comp').oninput = (e) => { company = e.target.value; toggleBtn(); };

      function toggleBtn() {
        const ok = first.trim() && last.trim() && lob && (lob !== 'Commercial' || company.trim());
        document.getElementById('s1-save').disabled = !ok || state.submitting;
      }

      document.getElementById('s1-save').onclick = () =>
        submitToVisp({
          scenario: 'scenario_1',
          mode: state.mode,
          target_module: moduleType,
          first_name: first.trim(),
          last_name: last.trim(),
          email1: email.trim(),
          product_c: lob,
          account_name: company.trim(),
          phone_slot: slot,
          formatted_cli: state.displayCli,
          raw_cli_e164: state.rawCli,
          notes: state.notes,
          duration_seconds: elapsedSeconds(),
          telephony_call_id: state.callId
        }, `${moduleType === 'Leads' ? 'Lead' : 'Contact'} created in SuiteCRM`, {
          redirectKind: 'visp_client_view'
        });
    }

    paint();
  }

  // --- View C: Scenario 3 (Existing Acturis Client Stub) ---
  function renderScenario3(body) {
    let fullName = '';
    let postcode = '';
    let acturisRef = '';
    let company = '';
    let verified = true;

    function paint() {
      const valid = fullName.trim() && (postcode.trim() || acturisRef.trim());
      body.innerHTML = `
        <button type="button" class="vuc-back" id="vuc-back">&larr; Back to Search</button>

        <div class="vuc-alert">
          <strong>Compliance Reminder:</strong> Full fact-find skipped. Verify caller identity before discussing policy details.
        </div>

        <div class="vuc-field">
          <label class="vuc-label">Client Full Name <span class="vuc-req">*</span></label>
          <input type="text" class="vuc-input" id="s3-name" placeholder="e.g., David Thornton" value="${esc(fullName)}" />
        </div>

        <div class="vuc-field">
          <label class="vuc-label">Matching Key (Postcode OR Acturis Ref) <span class="vuc-req">*</span></label>
          <div style="display:flex; gap:8px;">
            <input type="text" class="vuc-input" id="s3-pc" placeholder="Postcode (WR1 2AB)" value="${esc(postcode)}" />
            <input type="text" class="vuc-input" id="s3-ref" placeholder="Acturis Ref" value="${esc(acturisRef)}" />
          </div>
        </div>

        <div class="vuc-field">
          <label class="vuc-label">Company / Trading Name</label>
          <input type="text" class="vuc-input" id="s3-comp" value="${esc(company)}" />
        </div>

        <div class="vuc-field">
          <label style="display:flex; align-items:flex-start; gap:7px; font-size:12px; cursor:pointer;">
            <input type="checkbox" id="s3-ver" ${verified ? 'checked' : ''} style="margin-top:2px;" />
            <span>Known client &ndash; skip full fact-find &amp; queue Acturis cleanup task</span>
          </label>
        </div>

        <button type="button" class="vuc-btn vuc-btn-primary" id="s3-save" ${!valid || state.submitting ? 'disabled' : ''}>
          ${state.submitting ? 'Queuing...' : 'Save Stub & Queue Cleanup'}
        </button>
      `;

      document.getElementById('vuc-back').onclick = () => { state.view = 'SEARCH'; render(); };
      document.getElementById('s3-name').oninput = (e) => { fullName = e.target.value; toggleBtn(); };
      document.getElementById('s3-pc').oninput = (e) => { postcode = e.target.value.toUpperCase(); toggleBtn(); };
      document.getElementById('s3-ref').oninput = (e) => { acturisRef = e.target.value.toUpperCase(); toggleBtn(); };
      document.getElementById('s3-comp').oninput = (e) => { company = e.target.value; };
      document.getElementById('s3-ver').onchange = (e) => { verified = e.target.checked; };

      function toggleBtn() {
        const ok = fullName.trim() && (postcode.trim() || acturisRef.trim());
        document.getElementById('s3-save').disabled = !ok || state.submitting;
      }

      document.getElementById('s3-save').onclick = () => {
        const parts = fullName.trim().split(/\s+/);
        const last = parts.length > 1 ? parts.pop() : parts[0];
        const first = parts.length ? parts.join(' ') : '';

        submitToVisp({
          scenario: 'scenario_3',
          mode: state.mode,
          first_name: first,
          last_name: last,
          primary_address_postalcode: postcode.trim(),
          acturis_ref_c: acturisRef.trim(),
          account_name: company.trim(),
          known_client_verified_c: verified,
          phone_slot: inferPhoneSlot(state.rawCli),
          formatted_cli: state.displayCli,
          raw_cli_e164: state.rawCli,
          notes: state.notes,
          duration_seconds: elapsedSeconds(),
          telephony_call_id: state.callId
        }, 'Stub saved & Acturis cleanup queued');
      };
    }

    paint();
  }

  // --- API & Lifecycle Actions ---
  async function submitToVisp(payload, successMsg, options = {}) {
    state.submitting = true;
    render();
    try {
      const submitUrl = buildApiUrl('/api/communicator/crm-unknown-caller');
      const res = await fetch(submitUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      if (!res.ok) throw new Error('VISP API error');

      let resJson = null;
      try {
        resJson = await res.json();
      } catch (_) {
        resJson = null;
      }

      toast(successMsg);

      const createdId = extractCreatedRecordId(resJson);
      const redirectUrl = resJson?.redirect_url
        || (options.redirectKind === 'visp_client_view' && createdId
          ? buildVispClientViewUrl(createdId)
          : (options.redirectModule && createdId
            ? buildSuiteCrmDetailUrl(options.redirectModule, createdId)
            : null));

      if (redirectUrl) {
        if (isCallMode() && !state.callEnded) {
          state.isMinimized = true;
          render();
        } else {
          close();
        }
        window.location.assign(redirectUrl);
        return;
      }

      if (!isCallMode() || state.callEnded) close();
      else {
        state.isMinimized = true;
        render();
      }
    } catch (err) {
      alert(err && err.message && err.message.includes('Missing vinttroConfig')
        ? err.message
        : 'Failed to sync with SuiteCRM via VISP. Please try again.');
    } finally {
      state.submitting = false;
      if (state.isOpen) render();
    }
  }

  async function dismissCall(outcome) {
    if (!isCallMode()) {
      close();
      return;
    }
    if (outcome === 'dismissed_spam') {
      try {
        const submitUrl = buildApiUrl('/api/communicator/crm-unknown-caller');
        fetch(submitUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            scenario: 'scenario_4_spam',
            raw_cli_e164: state.rawCli,
            formatted_cli: state.displayCli,
            telephony_call_id: state.callId,
            duration_seconds: elapsedSeconds()
          })
        }).catch(() => {});
      } catch (err) {
        // Error already logged by requireNodeBase()
      }
    }
    close();
  }

  function clearTimers() {
    clearInterval(state.timerId);
    clearTimeout(state.autoCloseTimerId);
    state.timerId = null;
    state.autoCloseTimerId = null;
  }

  function close() {
    clearTimers();
    state.isOpen = false;
    state.isMinimized = false;
    state.showDismissMenu = false;
    render();
  }

  // --- Public Hooks for VISP Header Bar ---
  return {
    openManual({ view = 'SEARCH', query = '' } = {}) {
      ensureStyles();
      clearTimers();
      Object.assign(state, {
        isOpen: true,
        isMinimized: false,
        mode: 'manual',
        view,
        callId: null,
        rawCli: '',
        displayCli: 'Withheld / Unknown',
        startedAt: null,
        callEnded: false,
        query,
        results: [],
        searching: false,
        notes: '',
        showDismissMenu: false,
        submitting: false,
        configError: NODE_BASE ? null : 'Missing vinttroConfig.nodeApiUrl or apiBase.'
      });
      render();
    },

    onCallAnswered({ cli, callId, isKnownCrmMatch = false }) {
      if (isKnownCrmMatch) return;
      ensureStyles();
      clearTimers();
      Object.assign(state, {
        isOpen: true,
        isMinimized: false,
        mode: 'call',
        view: 'SEARCH',
        callId: callId || `visp-${Date.now()}`,
        rawCli: toE164(cli),
        displayCli: formatUkCli(cli),
        startedAt: Date.now(),
        callEnded: false,
        query: '',
        results: [],
        searching: false,
        notes: '',
        showDismissMenu: false,
        submitting: false,
        configError: NODE_BASE ? null : 'Missing vinttroConfig.nodeApiUrl or apiBase.'
      });

      state.timerId = setInterval(() => {
        const el = document.getElementById('vuc-timer');
        if (el && !state.callEnded) el.textContent = elapsedText();
      }, 1000);

      render();
    },

    onCallEnded() {
      if (!isCallMode()) return;
      state.callEnded = true;
      clearInterval(state.timerId);
      state.timerId = null;
      render();
      if (state.view === 'SEARCH' && !state.isMinimized) {
        clearTimeout(state.autoCloseTimerId);
        state.autoCloseTimerId = setTimeout(() => {
          if (state.isOpen && isCallMode() && state.callEnded && state.view === 'SEARCH') close();
        }, 30000);
      }
    }
  };
})();

(() => {
  const BUTTON_ID = 'visp-header-lookup-btn';
  const HEADER_SELECTOR = '#visp-header';

  function createHeaderButton() {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.id = BUTTON_ID;
    btn.className = 'visp-header-btn';
    btn.setAttribute('aria-expanded', 'false');
    btn.setAttribute('aria-controls', 'visp-uc-panel');
    btn.title = 'Search clients, postcodes, regs, or create a Lead/Contact';
    btn.innerHTML = `
      <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
        <circle cx="8.5" cy="8.5" r="5.75"></circle>
        <path d="M13 13l4.25 4.25" stroke-linecap="round"></path>
      </svg>
      <span>Search / Create</span>
    `;
    return btn;
  }

  function syncButtonState() {
    const btn = document.getElementById(BUTTON_ID);
    const panel = document.getElementById('visp-uc-panel');
    if (!btn) return;
    const isVisible = Boolean(panel && panel.style.display !== 'none');
    btn.setAttribute('aria-expanded', isVisible ? 'true' : 'false');
    btn.classList.toggle('is-active', isVisible);
  }

  function bindButton(btn) {
    if (!btn || btn.dataset.vucBound === 'true') return;
    btn.dataset.vucBound = 'true';

    btn.addEventListener('click', (event) => {
      event.preventDefault();
      const api = window.VispUnknownCallerBar;
      if (!api || typeof api.openManual !== 'function') {
        console.warn('[visp-header] VispUnknownCallerBar.openManual is not available yet.');
        return;
      }

      api.openManual({ view: 'SEARCH' });
      syncButtonState();
    });
  }

  function initHeaderButton() {
    const existingBtn = document.getElementById(BUTTON_ID);
    if (existingBtn) {
      bindButton(existingBtn);
      syncButtonState();
      return true;
    }

    const header = document.querySelector(HEADER_SELECTOR);
    if (!header) return false;

    const searchSlot = header.querySelector('[data-visp-search], input[type="search"], .visp-search');
    const btn = createHeaderButton();
    if (searchSlot && searchSlot.parentElement) {
      searchSlot.parentElement.insertBefore(btn, searchSlot);
    } else {
      header.appendChild(btn);
    }

    bindButton(btn);
    syncButtonState();
    return true;
  }

  if (!initHeaderButton()) {
    const observer = new MutationObserver(() => {
      if (initHeaderButton()) {
        observer.disconnect();
      }
    });
    observer.observe(document.documentElement, { childList: true, subtree: true });
    setTimeout(() => observer.disconnect(), 15000);
  }
})();