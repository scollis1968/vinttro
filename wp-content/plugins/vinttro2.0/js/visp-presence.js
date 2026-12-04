class VispPresenceController {
    constructor(options = {}) {
        this.apiBase = (options.apiBase || '/api/agents').replace(/\/+$/, '');
        this.toggleEl = document.getElementById('vinttro-presence-toggle');
        this.menuEl = document.getElementById('vinttro-presence-menu');
        this.badgeEl = document.getElementById('vinttro-presence-badge');

        if (!this.toggleEl || !this.menuEl || !this.badgeEl) return;

        this.agentGUID = options.agentGUID || this.toggleEl.dataset.agentGuid;
        this.currentVersion = null;
        this.currentUiPresence = 'away';
        this.isSaving = false;

        this.bindEvents();
        if (this.agentGUID) {
            this.refreshStatus();
        }
    }

    bindEvents() {
        // Toggle dropdown on pill click (ignore clicks on links inside ACCOUNT section)
        this.toggleEl.addEventListener('click', (e) => {
            if (e.target.closest('a')) return;

            const optionEl = e.target.closest('.vinttro-presence-option');
            if (optionEl) {
                e.stopPropagation();
                const nextPresence = optionEl.dataset.status;
                if (nextPresence) {
                    this.setPresence(nextPresence);
                }
                this.closeMenu();
                return;
            }

            e.stopPropagation();
            this.toggleMenu();
        });

        // Close menu when clicking outside
        document.addEventListener('click', (e) => {
            if (!this.toggleEl.contains(e.target)) {
                this.closeMenu();
            }
        });
    }

    toggleMenu() {
        this.menuEl.classList.toggle('is-open');
    }

    closeMenu() {
        this.menuEl.classList.remove('is-open');
    }

    renderPresence(uiPresence) {
        this.currentUiPresence = uiPresence;

        // Sync badge class: status-available, status-away, status-dnd
        this.badgeEl.classList.remove('status-available', 'status-away', 'status-dnd');
        this.badgeEl.classList.add(`status-${uiPresence}`);

        // Mark active option in menu
        const options = this.menuEl.querySelectorAll('.vinttro-presence-option');
        options.forEach((opt) => {
            opt.classList.toggle('is-active', opt.dataset.status === uiPresence);
        });
    }

    applyServerStatus(statusObj) {
        if (!statusObj) return;
        this.currentVersion = statusObj.version ?? this.currentVersion;
        const resolvedPresence =
            statusObj.uiPresence ||
            (statusObj.state === 'Available' ? 'available' : 'away');
        this.renderPresence(resolvedPresence);
    }

    async refreshStatus() {
        try {
            const res = await fetch(`${this.apiBase}/${encodeURIComponent(this.agentGUID)}/status`, {
                method: 'GET',
                credentials: 'include',
                headers: { 'Accept': 'application/json' }
            });
            if (!res.ok) throw new Error(`GET status failed (${res.status})`);
            const data = await res.json();
            this.applyServerStatus(data);
        } catch (err) {
            console.error('[VISP Presence] Failed to fetch initial status:', err);
        }
    }

    async setPresence(nextPresence) {
        if (!this.agentGUID || this.isSaving) return;

        const previousPresence = this.currentUiPresence;
        const expectedVersion = this.currentVersion;

        // 1. Optimistic UI update immediately
        this.renderPresence(nextPresence);
        this.isSaving = true;
        this.toggleEl.classList.add('is-updating');

        try {
            const res = await fetch(`${this.apiBase}/${encodeURIComponent(this.agentGUID)}/status/manual`, {
                method: 'PUT',
                credentials: 'include',
                headers: {
                    'Content-Type': 'application/json',
                    'Accept': 'application/json'
                },
                body: JSON.stringify({
                    uiPresence: nextPresence,
                    expectedVersion
                })
            });

            if (res.status === 409) {
                const conflictData = await res.json();
                // Sync to authoritative server state on version conflict
                if (conflictData.status) {
                    this.applyServerStatus(conflictData.status);
                } else {
                    await this.refreshStatus();
                }
                return;
            }

            if (!res.ok) {
                throw new Error(`PUT manual status failed (${res.status})`);
            }

            const updatedStatus = await res.json();
            this.applyServerStatus(updatedStatus);
        } catch (err) {
            console.error('[VISP Presence] Optimistic update failed, rolling back:', err);
            // 2. Roll back optimistic UI on error
            this.renderPresence(previousPresence);
        } finally {
            this.isSaving = false;
            this.toggleEl.classList.remove('is-updating');
        }
    }
}

document.addEventListener('DOMContentLoaded', () => {
    const toggleEl = document.getElementById('vinttro-presence-toggle');
    if (!toggleEl) return;

    const cfg = window.vinttroConfig || {};
    const nodeBase = cfg.nodeApiUrl
        ? cfg.nodeApiUrl.replace(/\/+$/, '')
        : '';
    const apiBase = nodeBase
        ? `${nodeBase}/api/agents`
        : '/api/agents';

    const agentGUID =
        (toggleEl.dataset.agentGuid && toggleEl.dataset.agentGuid.trim()) ||
        (cfg.agentGUID && String(cfg.agentGUID).trim()) ||
        (toggleEl.dataset.agentEmail && toggleEl.dataset.agentEmail.trim()) ||
        cfg.agentId;

    window.vispPresence = new VispPresenceController({
        apiBase,
        agentGUID
    });
});