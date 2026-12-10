(function($) {
    "use strict";

    $(document).ready(function() {
        console.log("👉 VINTTRO UNIFIED COMMUNICATOR ENGINE ACTIVE (SYNCHRONIZED CTI MODE)");

        const cfg = (typeof window !== 'undefined' && window.vinttroConfig) ? window.vinttroConfig : {};
        const rawNodeUrl = cfg.nodeApiUrl || cfg.apiBase || '';
        const NODE_URL = rawNodeUrl
            ? String(rawNodeUrl).replace(/\/api\/?$/, '').replace(/\/+$/, '')
            : null;

        function requireNodeUrl() {
            if (!NODE_URL) {
                const msg = '[VINTTRO] Missing vinttroConfig.nodeApiUrl / apiBase; check VINTTRO_NODE_URL in wp-config.php.';
                console.error(msg);
                throw new Error(msg);
            }
            return NODE_URL;
        }
        const AGENT_ID = (typeof vinttroConfig !== 'undefined' && vinttroConfig.agentId) 
            ? vinttroConfig.agentId 
            : 'agent_dev_1';

        const AGENT_PHONE_URL = (typeof vinttroConfig !== 'undefined' && vinttroConfig.agentPhoneUrl)
            ? vinttroConfig.agentPhoneUrl
            : '/visp/agent-phone';

        let activeCallPayload = null;
        let callTimerInterval = null;
        let callStartTime = null;

        function mergeCallPayload(existing, incoming) {
            if (!incoming && !existing) return null;
            if (!incoming) return existing;
            if (!existing) return incoming;

            return {
                ...existing,
                ...incoming,
                callerId: incoming.callerId || incoming.from || existing.callerId || existing.from || null,
                from: incoming.from || incoming.callerId || existing.from || existing.callerId || null,
                client_name: incoming.client_name || existing.client_name || null,
                account_name: incoming.account_name || existing.account_name || null,
                client_id: incoming.client_id || existing.client_id || null,
                contact_id: incoming.contact_id || existing.contact_id || null,
                client_matches: (incoming.client_matches && incoming.client_matches.length)
                    ? incoming.client_matches
                    : (existing.client_matches || [])
            };
        }

        // ==========================================================
        // 1. BROADCASTCHANNEL IPC (Synchronized Inter-tab Bus)
        // ==========================================================
        const ctiBus = new BroadcastChannel('vinttro_cti_bus');

        ctiBus.onmessage = function(event) {
            const data = event.data;
            const { action, payload, status, text, muted } = data;

            // Full State Hydration (When this tab loads or phone window announces state)
            if (action === 'FULL_STATE_SYNC') {
                updateWebRTCHealthUI(data.phoneStatus, data.phoneText);
                if (data.phoneStatus === 'online') {
                    $('#vinttro-btn-launch-phone').hide();
                } else {
                    $('#vinttro-btn-launch-phone').show();
                }

                if (data.callState === 'RINGING' && data.callData) {
                    handleIncomingCallEvent(data.callData);
                } else if (data.callState === 'ACTIVE' && data.callData) {
                    activeCallPayload = mergeCallPayload(activeCallPayload, data.callData);
                    setCallBarState('active', {
                        ...getCallerDisplayPayload(activeCallPayload),
                        roomId: activeCallPayload.roomId,
                        channel: data.channel || activeCallPayload.answered_via || 'webrtc'
                    });
                    startCallTimer(data.callStartTime);
                    applyMuteUI(data.isMuted);
                    launchUnknownCallerDrawer(activeCallPayload);
                } else if (data.callState === 'IDLE') {
                    setCallBarState('idle');
                }
            }
            else if (action === 'PHONE_STATUS') {
                updateWebRTCHealthUI(status, text);
                if (status === 'online') {
                    $('#vinttro-btn-launch-phone').hide();
                } else {
                    $('#vinttro-btn-launch-phone').show();
                }
            } 
            else if (action === 'INCOMING_CALL_RINGING') {
                handleIncomingCallEvent(payload);
            } 
            else if (action === 'SYNC_CALL_ACTIVE') {
                const channel =
                    payload?.channel ||
                    payload?.answeredVia ||
                    payload?.callData?.answered_via ||
                    payload?.callData?.channel ||
                    'webrtc';

                stopRingtoneAudio();
                activeCallPayload = mergeCallPayload(activeCallPayload, payload.callData);
                setCallBarState('active', {
                    ...getCallerDisplayPayload(activeCallPayload),
                    roomId: payload.roomId || activeCallPayload?.roomId,
                    channel
                });
                startCallTimer(payload.callStartTime);
                $('#vinttro-incoming-call-card').slideUp(200);
                console.log('[Accept Click activeCallPayload]:', activeCallPayload);
                launchUnknownCallerDrawer(activeCallPayload);

                window.dispatchEvent(new CustomEvent('vinttro:call-active', {
                    detail: {
                        channel,
                        isMobile: channel === 'pstn',
                        callData: activeCallPayload,
                        callStartTime: payload.callStartTime
                    }
                }));
            }
            else if (action === 'SYNC_CALL_ENDED' || action === 'SYNC_CALL_DISMISSED') {
                stopRingtoneAudio();
                setCallBarState('idle');
                $('#vinttro-incoming-call-card').slideUp(200);
                if (window.VispUnknownCallerBar) window.VispUnknownCallerBar.onCallEnded();
            }
            else if (action === 'MUTE_STATE_CHANGED') {
                applyMuteUI(muted);
            }
            else if (action === 'SYNC_CONTACT_SELECTION') {
                // Sync dropdown across all open tabs
                if (activeCallPayload) {
                    activeCallPayload.selected_index = payload.selectedIndex;
                    activeCallPayload.selected_contact_id = payload.contactId;
                    activeCallPayload.selected_client_id = payload.clientId;
                    activeCallPayload.client_name = payload.clientName;
                    activeCallPayload.account_name = payload.accountName;
                }
                $('.vinttro-contact-selector')
                    .val(payload.selectedIndex)
                    .removeClass('unassigned')
                    .addClass('assigned');
            }
        };

        // Hydrate this tab immediately upon opening
        ctiBus.postMessage({ action: 'REQUEST_STATE' });

        function applyMuteUI(isMuted) {
            const $muteBtn = $('#vinttro-hdr-mute');
            $muteBtn.data('muted', isMuted);
            if (isMuted) {
                $muteBtn.html('🔇 Unmute').css('background', '#eab308');
            } else {
                $muteBtn.html('🎙️ Mute').css('background', '#334155');
            }
        }

        // Softphone window launcher
        function launchSoftphone() {
            const winWidth = 360;
            const winHeight = 540;
            const left = (window.screen.width || 1200) - winWidth - 30;
            const top = 50;

            const phoneWin = window.open(
                AGENT_PHONE_URL,
                'VinttroAgentPhone',
                `width=${winWidth},height=${winHeight},top=${top},left=${left},resizable=yes,scrollbars=no,status=no`
            );

            if (phoneWin) {
                phoneWin.focus();
            } else {
                alert('Popup blocked! Please allow popups for this site to open your softphone.');
            }
        }

        $(document).on('click', '#vinttro-btn-launch-phone, #vinttro-webrtc-health-btn', function(e) {
            if ($(e.target).closest('#vinttro-open-devices').length) return;
            launchSoftphone();
        });

        // Normalize phone numbers to E.164 format (+44...)
        function normalizeCli(rawNumber) {
            if (!rawNumber) return null;

            let cleaned = String(rawNumber).replace(/[^\d+]/g, '');
            if (!cleaned) return null;

            if (cleaned.startsWith('0')) {
                cleaned = '+44' + cleaned.slice(1);
            }

            if (!cleaned.startsWith('+')) {
                cleaned = '+' + cleaned;
            }

            return cleaned;
        }

        // Global Click-to-Dial Handler (supports data-vinttro-dial & tel: links)
        $(document).on('click', '[data-vinttro-dial], a[href^="tel:"]', function(e) {
            e.preventDefault();
            e.stopPropagation();

            const $el = $(this);
            const rawNumber = $el.attr('data-vinttro-dial') || ($el.attr('href') || '').replace(/^tel:/i, '');
            const to = normalizeCli(rawNumber);
            if (!to) return;

            const dialPayload = {
                to: to,
                clientId: $el.attr('data-client-id') || null,
                clientName: $el.attr('data-client-name') || to
            };

            const isPhoneOnline = $('#vinttro-health-dot').hasClass('health-online');
            if (isPhoneOnline) {
                ctiBus.postMessage({ action: 'OUTBOUND_DIAL', payload: dialPayload });
            } else {
                // Softphone isn't open yet: queue dial for 15s and launch softphone window
                localStorage.setItem('vinttro_pending_dial', JSON.stringify({
                    ...dialPayload,
                    expiresAt: Date.now() + 15000
                }));
                launchSoftphone();
            }
        });

        // Multi-Match Dropdown Builder
        function buildMultiMatchSelectHtml(matches, selectedIdx = '') {
            const isAssigned = selectedIdx !== '' && selectedIdx !== null && selectedIdx !== undefined;
            const statusClass = isAssigned ? 'assigned' : 'unassigned';
            
            const optionsHtml = matches.map((m, index) => {
                const label = m.account_name ? `${m.contact_name} (${m.account_name})` : m.contact_name;
                const isSelected = String(index) === String(selectedIdx) ? 'selected' : '';
                return `<option value="${index}" ${isSelected}>${label}</option>`;
            }).join('');

            const placeholderSelected = !isAssigned ? 'selected' : '';

            return `
                <select class="contact-select-dropdown vinttro-contact-selector ${statusClass}">
                    <option value="" disabled ${placeholderSelected}>-- ⚠️ Select Contact (${matches.length} Matches) --</option>
                    ${optionsHtml}
                </select>
            `;
        }

        function getCallerDisplayPayload(payload) {
            if (!payload) return { callerId: 'Unknown Caller' };

            const matches = payload.client_matches || [];
            if (matches.length > 1) {
                const selectedIdx = payload.selected_index !== undefined ? payload.selected_index : '';
                return { callerHtml: buildMultiMatchSelectHtml(matches, selectedIdx) };
            }

            return { callerId: getCallDisplayName(payload) };
        }

        // Global Multi-Match Dropdown Change Handler (Works during ringing, active call & after page navigation)
        $(document).on('change', '.vinttro-contact-selector', function() {
            if (!activeCallPayload || !activeCallPayload.client_matches) return;

            const idx = $(this).val();
            const selected = activeCallPayload.client_matches[idx];
            if (!selected) return;

            activeCallPayload.selected_index = idx;
            activeCallPayload.selected_contact_id = selected.contact_id;
            activeCallPayload.selected_client_id = selected.client_id;
            activeCallPayload.client_name = selected.contact_name;
            activeCallPayload.account_name = selected.account_name;

            $('.vinttro-contact-selector')
                .val(idx)
                .removeClass('unassigned')
                .addClass('assigned');

            // Broadcast contact change to all other tabs and phone window
            ctiBus.postMessage({
                action: 'UPDATE_CONTACT_SELECTION',
                payload: {
                    selectedIndex: idx,
                    contactId: selected.contact_id,
                    clientId: selected.client_id,
                    clientName: selected.contact_name,
                    accountName: selected.account_name
                }
            });

            // If AgentDashboard is already open on this page, switch its client record live
            if (selected.client_id) {
                window.dispatchEvent(new CustomEvent('vinttro:switch-client', {
                    detail: { clientId: selected.client_id }
                }));

                if (window.location.pathname.includes('/visp/client-view')) {
                    const url = new URL(window.location.href);
                    url.searchParams.set('client_id', selected.client_id);
                    window.history.replaceState({}, '', url.toString());
                }
            }
        });

        // ==========================================================
        // 2. CTI HEADER STATE & TIMER HELPERS
        // ==========================================================
        function setCallBarState(state, data = {}) {
            const $bar = $('#vinttro-header-call-bar');
            const $idle = $('.segment-idle');
            const $ringing = $('.segment-ringing');
            const $active = $('.segment-active');

            $bar.removeClass('state-idle state-ringing state-active').addClass(`state-${state}`);

            const hasClient = activeCallPayload && (
                activeCallPayload.selected_client_id || 
                activeCallPayload.client_id || 
                (activeCallPayload.client_matches && activeCallPayload.client_matches.length > 0)
            );
            
            const popBtn = hasClient 
                ? `<button type="button" class="vinttro-open-client-btn" title="Open Client" style="background:transparent; border:none; cursor:pointer; font-size:16px; padding:0; flex-shrink:0; line-height:1; transition:transform 0.1s;" onmouseover="this.style.transform='scale(1.15)'" onmouseout="this.style.transform='scale(1)'">🗂️</button>` 
                : '';

            if (state === 'idle') {
                $idle.show();
                $ringing.hide();
                $active.hide();
                stopCallTimer();
                $('#vinttro-hdr-mute').html('🎙️ Mute').css('background', '#334155').data('muted', false);
                activeCallPayload = null;
                window.activeRingingCallId = null;
            } else if (state === 'ringing') {
                $idle.hide();
                $active.hide();
                $ringing.css('display', '').show();

                const content = data.callerHtml || (data.callerId || 'Unknown Caller');
                $('#vinttro-hdr-caller-id').html(
                    `<span style="display:inline-flex; align-items:center; gap:6px; flex-wrap:nowrap;">${content}${popBtn}</span>`
                );
            } else if (state === 'active') {
                $idle.hide();
                $ringing.hide();
                $active.show();

                const mobileTag = data.channel === 'pstn'
                    ? `<span style="font-size:11px; padding:1px 6px; border-radius:9999px; background:#0284c7; color:#fff; flex-shrink:0;">Mobile</span>`
                    : '';
                const content = data.callerHtml || (data.callerId || 'In Call');
                $('#vinttro-hdr-active-party').html(
                    `<span style="display:inline-flex; align-items:center; gap:6px; flex-wrap:nowrap;">${mobileTag}${content}${popBtn}</span>`
                );
            }
        }

        // Shared timestamp timer ensures all tabs tick identically
        function startCallTimer(startTime) {
            stopCallTimer();
            callStartTime = startTime || Date.now();
            function tick() {
                const elapsed = Math.max(0, Math.floor((Date.now() - callStartTime) / 1000));
                const mins = String(Math.floor(elapsed / 60)).padStart(2, '0');
                const secs = String(elapsed % 60).padStart(2, '0');
                $('#vinttro-hdr-timer').text(`${mins}:${secs}`);
            }
            tick();
            callTimerInterval = setInterval(tick, 1000);
        }

        function stopCallTimer() {
            if (callTimerInterval) {
                clearInterval(callTimerInterval);
                callTimerInterval = null;
            }
            $('#vinttro-hdr-timer').text('00:00');
        }

        function updateWebRTCHealthUI(status, label) {
            const $dot = $('#vinttro-health-dot');
            const $text = $('#vinttro-health-text');
            $dot.removeClass('health-online health-connecting health-offline').addClass(`health-${status}`);
            $text.text(label);
        }

        function getCallDisplayName(payload) {
            if (!payload) return 'Unknown Caller';
            const name = payload.client_name || payload.clientName || payload.caller_name || payload.callerName || payload.contact_name || payload.contactName;
            return (name && name.trim() !== '') ? name : (payload.callerId || payload.from || payload.fromNumber || 'Unknown Caller');
        }

        function handleIncomingCallEvent(payload) {
            if (!payload) return;

            stopCallTimer();
            activeCallPayload = payload;
            window.activeRingingCallId = payload.call_id || payload.callSid;

            const matches = payload.client_matches || [];
            const isMultiMatch = matches.length > 1;

            if (isMultiMatch) {
                const selectedIdx = activeCallPayload.selected_index !== undefined ? activeCallPayload.selected_index : '';
                const selectHtml = buildMultiMatchSelectHtml(matches, selectedIdx);
                setCallBarState('ringing', { callerHtml: selectHtml });
                $('#incoming-caller-id').html(selectHtml);
                $('#incoming-call-subtext').text(`⚠️ ${matches.length} Matches | Select Contact`);
            } else {
                const displayName = getCallDisplayName(payload);
                activeCallPayload.selected_contact_id = payload.contact_id || null;
                activeCallPayload.selected_client_id = payload.client_id || null;

                setCallBarState('ringing', { callerId: displayName });
                $('#incoming-caller-id').text(displayName);
                $('#incoming-call-subtext').text('Inbound Call Waiting');
            }

            $('#vinttro-room-id').val(payload.roomId || '');
            $('#vinttro-incoming-call-card').slideDown(200);
            playRingtone();
        }
        // ==========================================================
        // 3. CALL CONTROLS (REMOTE TO SOFTPHONE WINDOW)
        // ==========================================================

        // Manual Screen-Pop Click (Opens client view in same window)
        $(document).on('click', '.vinttro-open-client-btn', function(e) {
            e.preventDefault();
            e.stopPropagation();
            
            if (!activeCallPayload) return;
            
            const clientId = activeCallPayload.selected_client_id 
                || activeCallPayload.client_id 
                || (activeCallPayload.client_matches && activeCallPayload.client_matches[0]?.client_id);
            
            if (clientId) {
                window.location.href = `/visp/client-view?client_id=${encodeURIComponent(clientId)}`;
            }
        });

        // ANSWER CALL
        $(document).on('click', '#vinttro-hdr-accept, #vinttro-accept-incoming', async function() {
            if (!activeCallPayload) return;

            const callId = activeCallPayload.call_id || activeCallPayload.callSid;
            const targetRoomName = activeCallPayload.roomId;
            const matches = activeCallPayload.client_matches || [];
            const isMultiMatch = matches.length > 1;

            stopRingtoneAudio();

            // 1. Claim Call in Backend
            try {
                await fetch(`${requireNodeUrl()}/api/communicator/accept-webrtc`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        callId: callId,
                        agentId: AGENT_ID,
                        contactId: activeCallPayload.selected_contact_id || null,
                        clientId: activeCallPayload.selected_client_id || null
                    })
                });
            } catch (err) {
                console.error('⚠️ Call claim report failed:', err.message);
            }

            // 2. Instruct Pop-out Softphone to Connect Audio and Broadcast Sync
            ctiBus.postMessage({
                action: 'ANSWER_CALL',
                payload: {
                    roomId: targetRoomName,
                    displayName: getCallDisplayName(activeCallPayload)
                }
            });

            // 3. Local UI Transition
            if (isMultiMatch) {
                const activeSelectHtml = buildMultiMatchSelectHtml(matches, activeCallPayload.selected_index);
                setCallBarState('active', { callerHtml: activeSelectHtml, roomId: targetRoomName });
            } else {
                setCallBarState('active', { callerId: getCallDisplayName(activeCallPayload), roomId: targetRoomName });
            }

            startCallTimer(Date.now());
            $('#vinttro-incoming-call-card').slideUp(200);
            launchUnknownCallerDrawer(activeCallPayload);
        });

        // DISMISS / REJECT CALL
        $(document).on('click', '#vinttro-hdr-reject, #vinttro-reject-incoming', function() {
            stopRingtoneAudio();
            setCallBarState('idle');
            $('#vinttro-incoming-call-card').slideUp(200);
            ctiBus.postMessage({ action: 'REJECT_CALL' });
        });

        // END / HANG UP CALL
        $(document).on('click', '#vinttro-hdr-end, #vinttro-rtc-disconnect', function() {
            ctiBus.postMessage({ action: 'HANGUP_CALL' });
            setCallBarState('idle');
            if (window.VispUnknownCallerBar) window.VispUnknownCallerBar.onCallEnded();
        });

        // MUTE / UNMUTE MICROPHONE
        $(document).on('click', '#vinttro-hdr-mute', function() {
            const isCurrentlyMuted = $(this).data('muted') === true;
            const newMuteState = !isCurrentlyMuted;

            ctiBus.postMessage({
                action: 'MUTE_TOGGLE',
                payload: { muted: newMuteState }
            });
            applyMuteUI(newMuteState);
        });

        // Audio Chime Helpers
        function playRingtone() {
            try {
                if (!window.vinttroAudioCtx) {
                    window.vinttroAudioCtx = new (window.AudioContext || window.webkitAudioContext)();
                }
                if (window.vinttroAudioCtx.state === 'suspended') {
                    window.vinttroAudioCtx.resume();
                }
                window.vinttroOsc = window.vinttroAudioCtx.createOscillator();
                window.vinttroGain = window.vinttroAudioCtx.createGain();
                window.vinttroOsc.type = 'sine';
                window.vinttroOsc.frequency.setValueAtTime(440, window.vinttroAudioCtx.currentTime);
                window.vinttroGain.gain.setValueAtTime(0.1, window.vinttroAudioCtx.currentTime);
                window.vinttroOsc.connect(window.vinttroGain);
                window.vinttroGain.connect(window.vinttroAudioCtx.destination);
                window.vinttroOsc.start();
            } catch (e) {
                console.log('Audio chime blocked or unavailable:', e.message);
            }
        }

        function stopRingtoneAudio() {
            try {
                if (window.vinttroOsc) {
                    window.vinttroOsc.stop();
                    window.vinttroOsc.disconnect();
                    window.vinttroOsc = null;
                }
            } catch (e) {}
        }

        function launchUnknownCallerDrawer(payload) {
            if (!payload || typeof window.VispUnknownCallerBar === 'undefined') return;

            const hasClient = Boolean(
                payload.selected_client_id ||
                payload.client_id ||
                (payload.client_matches && payload.client_matches.length > 0)
            );
            if (hasClient) return;

            const callerNumber = payload.callerId || payload.from || payload.cli || '';
            const existingCli = window.VispUnknownCallerBar._state?.rawCli || '';
            const resolvedCallId = payload.call_id || payload.callSid || null;
            const sameCallId = resolvedCallId && resolvedCallId === window.VispUnknownCallerBar._state?.callId;

            if (!callerNumber && sameCallId && existingCli) {
                return;
            }

            window.VispUnknownCallerBar.onCallAnswered({
                cli: callerNumber,
                callId: resolvedCallId || `vinttro-${Date.now()}`,
                isKnownCrmMatch: Boolean(payload.client_id || payload.contact_id)
            });
        }
    });
})(jQuery);