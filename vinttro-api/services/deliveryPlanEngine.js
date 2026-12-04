// services/deliveryPlanEngine.js

/**
 * Stub function to fetch current OU status (Open/Closed/After-Hours)
 * Later, this can read schedules from Redis or MariaDB.
 */
async function getOuState(ouName) {
    console.log(`🔍 Checking state for Operating Unit: "${ouName}"`);
    return 'open'; // Stubbed for now
}

function getBaseUrl() {
    return (process.env.PUBLIC_API_URL || 'https://services.prod.vinttro.co.uk').replace(/\/+$/, '');
}

/**
 * Strategy Registry: Handlers for each step action type
 */

// vinttro-api/services/deliveryPlanEngine.js
const twilio = require('twilio');
const redisClient = require('./redis');
const agentStatusService = require('./agentStatusService');

const accountSid = process.env.TWILIO_ACCOUNT_SID;
const apiKeySid = process.env.TWILIO_API_KEY_SID;
const apiKeySecret = process.env.TWILIO_API_KEY_SECRET;
const authToken = process.env.TWILIO_AUTH_TOKEN;
const twilioFromNumber = process.env.TWILIO_PHONE_NUMBER;

// Initialize Twilio client using either API Key/Secret OR Auth Token
let twilioClient = null;
if (apiKeySid && apiKeySecret && accountSid) {
    twilioClient = twilio(apiKeySid, apiKeySecret, { accountSid });
} else if (accountSid && authToken) {
    twilioClient = twilio(accountSid, authToken);
}

// Helper: Normalize UK numbers (+4407... -> +447...)
function normalizePhoneNumber(phone) {
    if (!phone) return phone;
    let cleaned = phone.replace(/\s+/g, '');
    if (cleaned.startsWith('+440')) {
        cleaned = '+44' + cleaned.slice(4);
    }
    return cleaned;
}

// Helper: Determine target channel type
function getTargetType(destination) {
    if (!destination) return null;
    if (destination.includes('@')) return 'webrtc';
    if (/^\+?[0-9\s\-]{7,15}$/.test(destination.trim())) return 'pstn';
    return 'unknown';
}

// Helper: Determine target channel type
function getTargetType(destination) {
    if (!destination) return null;
    if (destination.includes('@')) return 'webrtc';
    if (/^\+?[0-9\s\-]{7,15}$/.test(destination.trim())) return 'pstn';
    return 'unknown';
}

// Helper: Filter queue members using agent status in Redis
async function getEligibleQueueMembers(members = []) {
    if (!Array.isArray(members) || members.length === 0) {
        return [];
    }

    const evaluated = await Promise.all(
        members.map(async (member) => {
            const target = member?.dial1 || member?.email || member?.agentGUID;
            if (!target) {
                return {
                    member,
                    status: null,
                    eligible: false,
                    notificationTier: 'none',
                    reason: 'Missing dial1 target'
                };
            }

            try {
                const status = await agentStatusService.getStatusByIdentifier(target);
                const canReceive = Boolean(status?.routing?.canReceiveCall);
                console.log(
                    `[DeliveryPlan Debug] dial1=${target} -> resolved=${status?.agentGUID}, state=${status?.state}, uiPresence=${status?.uiPresence}, canReceive=${status?.routing?.canReceiveCall}`
                );


                return {
                    member,
                    status,
                    eligible: canReceive,
                    notificationTier: status?.routing?.notificationTier || 'none',
                    reason: status?.routing?.reason || 'Unknown routing state'
                };
            } catch (err) {
                console.error(`[DeliveryPlan] Status lookup failed for ${target}:`, err.message);
                return {
                    member,
                    status: null,
                    eligible: false,
                    notificationTier: 'none',
                    reason: 'Status lookup error'
                };
            }
        })
    );

    const eligible = evaluated.filter((item) => item.eligible);
    const skipped = evaluated.filter((item) => !item.eligible);

    if (skipped.length > 0) {
        console.log(
            '[DeliveryPlan] Skipped queue members:',
            skipped.map((s) => `${s.member?.dial1 || 'unknown'} (${s.reason})`).join(', ')
        );
    }

    return eligible;
}

const actionHandlers = {
    /**
     * Action: QUEUE / DISTRIBUTE CALL
     */
    queue: async (step, context) => {
        const { callPayload, io } = context;
        const { name, distribution, members = [] } = step;
        const clientName = callPayload.client_name || callPayload.callerId || 'a customer';

        console.log(`📞 [Plan Action: QUEUE] "${name}" (${distribution})`);

        const eligibleEntries = await getEligibleQueueMembers(members);
        if (eligibleEntries.length === 0) {
            console.warn(`⚠️ [Plan Action: QUEUE] No eligible agents in "${name}"`);
            return { status: 'no_eligible_agents', eligibleCount: 0 };
        }

        for (const entry of eligibleEntries) {
            const { member, notificationTier } = entry;
            const targets = [member.dial1, member.dial2].filter(Boolean);

            for (const target of targets) {
                const targetType = getTargetType(target);

                // --- BRANCH A: WebRTC (Socket.IO via Email) ---
                if (targetType === 'webrtc') {
                    if (io) {
                        const roomSockets = io.sockets.adapter.rooms.get(target);
                        if (roomSockets && roomSockets.size > 0) {
                            console.log(`🔔 WebRTC Ringing: ${member.name} (${target}) [tier: ${notificationTier}]`);
                            io.to(target).emit('incoming_call', {
                                ...callPayload,
                                queue_name: name,
                                notification_tier: notificationTier
                            });
                        } else {
                            console.log(`💤 WebRTC Offline: ${member.name} (${target})`);
                        }
                    }
                }

                // --- BRANCH B: PSTN Probe Call (Outbound Phone Call) ---
                else if (targetType === 'pstn') {
                    const formattedTarget = normalizePhoneNumber(target);
                    console.log(`📱 Initiating PSTN Probe Call to: ${member.name} (${formattedTarget})`);

                    if (twilioClient && twilioFromNumber) {
                        try {
                            const baseUrl = getBaseUrl();
                            const fromNumber = process.env.TWILIO_PHONE_NUMBER || process.env.TWILIO_CALLER_ID;
                            const agentIdentifier =
                                member.email ||
                                member.agentGUID ||
                                entry.status?.agentGUID ||
                                (typeof member.dial1 === 'string' && member.dial1.includes('@') ? member.dial1 : null) ||
                                entry.status?.email ||
                                member.name;

                            const callbackUrl =
                                `${baseUrl}/api/communicator/accept-probe` +
                                `?roomId=${encodeURIComponent(callPayload.roomId)}` +
                                `&callId=${encodeURIComponent(callPayload.call_id)}` +
                                `&agentName=${encodeURIComponent(member.name)}` +
                                `&agentId=${encodeURIComponent(agentIdentifier || member.name)}`;

                            const twiml = new twilio.twiml.VoiceResponse();
                            const gather = twiml.gather({
                                numDigits: 1,
                                action: callbackUrl,
                                method: 'POST',
                                timeout: 10
                            });
                            gather.say(`This is an inbound call from ${clientName}. Press 1 to accept.`);
                            twiml.say('Call acceptance timed out. Goodbye.');

                            const probeCall = await twilioClient.calls.create({
                                twiml: twiml.toString(),
                                to: formattedTarget,
                                from: fromNumber
                            });

                            // Store the Probe Call SID in Redis set for cleanup later
                            await redisClient.sAdd(`call:${callPayload.call_id}:probes`, probeCall.sid);
                            await redisClient.expire(`call:${callPayload.call_id}:probes`, 3600);

                            console.log(`✅ [PSTN Probe Queued] Sid: ${probeCall.sid}`);
                        } catch (err) {
                            console.error(`❌ PSTN Probe call failed to ${formattedTarget}:`, err.message);
                        }
                    }
                }
            }
        }

        return { status: 'distribution_initiated', eligibleCount: eligibleEntries.length };
    }
};


/**
 * Main Delivery Plan Processor
 */
async function processDeliveryPlan(callPayload, routeRecord, reqApp) {
    const io = reqApp.get('io');
    const deliveryPlan = routeRecord?.delivery_plan;

    if (!deliveryPlan) {
        console.warn('⚠️ No delivery plan attached to route record. Defaulting to park.');
        return null;
    }

    // 1. Evaluate Operating Unit State
    const ouState = await getOuState(routeRecord.ou); // 'open'
    const planForState = deliveryPlan[ouState];

    if (!planForState || !Array.isArray(planForState.steps)) {
        console.warn(`⚠️ No plan steps defined for OU state: "${ouState}"`);
        return null;
    }

    console.log(`🚀 Executing Delivery Plan for state [${ouState.toUpperCase()}] (${planForState.steps.length} steps)`);

    // 2. Context shared across all step executions
    const context = {
        callPayload,
        routeRecord,
        io,
        ouState
    };

    // 3. Execute Steps Sequentially
    const stepResults = [];
    for (const step of planForState.steps) {
        const handler = actionHandlers[step.action];

        if (handler) {
            try {
                const result = await handler(step, context);
                stepResults.push({ action: step.action, success: true, result });
            } catch (err) {
                console.error(`❌ Step execution failed [${step.action}]:`, err.message);
                stepResults.push({ action: step.action, success: false, error: err.message });
                break; // Stop execution on step failure if needed
            }
        } else {
            console.warn(`⚠️ Unknown step action handler: "${step.action}"`);
        }
    }

    return stepResults;
}


/**
 * Atomically claims an inbound call, cancels remaining PSTN probes, and notifies WebRTC clients.
 */
async function claimAndCleanupCall(
    callId,
    answeredByAgent,
    channel,
    reqApp,
    currentProbeSid = null,
    answeredByName = null
) {
    const redisKey = `call:${callId}`;
    const rawCallData = await redisClient.get(redisKey);

    if (!rawCallData) {
        return { success: false, reason: 'call_not_found' };
    }

    const callPayload = JSON.parse(rawCallData);

    // 1. Atomic Check: Has another agent already claimed this call?
    if (callPayload.status === 'answered' || callPayload.status === 'connected') {
        console.log(`⚠️ Call ${callId} was already claimed by ${callPayload.answered_by}`);
        return { success: false, reason: 'already_answered', answeredBy: callPayload.answered_by };
    }

    const nowIso = new Date().toISOString();
    const legs = Array.isArray(callPayload.legs) ? [...callPayload.legs] : [];
    legs.push({
        leg_type: channel === 'pstn' ? 'pstn_probe_accept' : 'webrtc_accept',
        agent_id: answeredByAgent,
        agent_name: answeredByName || answeredByAgent,
        channel,
        probe_sid: currentProbeSid || null,
        status: 'answered',
        timestamp: nowIso
    });

    // 2. Update Call State in Redis (including first_agent, last_agent, and legs)
    callPayload.status = 'answered';
    callPayload.answered_by = answeredByAgent;
    if (answeredByName) {
        callPayload.answered_by_name = answeredByName;
    }
    callPayload.answered_via = channel; // 'webrtc' or 'pstn'
    callPayload.answered_at = nowIso;
    callPayload.first_agent = callPayload.first_agent || answeredByAgent;
    callPayload.last_agent = answeredByAgent;
    callPayload.legs = legs;
    callPayload.last_updated = nowIso;

    await redisClient.setEx(redisKey, 43200, JSON.stringify(callPayload));

    // 2b. Start agent call session & mark Busy in Redis
    if (answeredByAgent) {
        try {
            await agentStatusService.startCallSession(answeredByAgent, {
                callGUID: callId,
                channel: channel || 'pstn',
                clientGUID: callPayload.client_id || null,
                leadGUID: callPayload.lead_id || null,
                opportunityGUID: callPayload.opportunity_id || null,
                dtStart: nowIso
            });
        } catch (statusErr) {
            console.error(`[ClaimCall] Failed to start session for ${answeredByAgent}:`, statusErr.message);
        }
    }

    // 3. Cancel outstanding Twilio PSTN Probes
    const probesKey = `call:${callId}:probes`;
    const probeSids = await redisClient.sMembers(probesKey);

    if (probeSids && probeSids.length > 0 && twilioClient) {
        for (const probeSid of probeSids) {
            if (probeSid === currentProbeSid) continue;

            try {
                console.log(`🛑 Canceling pending PSTN probe call: ${probeSid}`);
                await twilioClient.calls(probeSid).update({ status: 'completed' });
            } catch (err) {
                console.log(`ℹ️ Probe ${probeSid} teardown notice: ${err.message}`);
            }
        }
        await redisClient.del(probesKey);
    }

    // 4. Broadcast 'dismiss_incoming_call' event so UI clients clear alerts and see who answered
    const io = reqApp.get('io');
    if (io) {
        const claimMeta = {
            call_id: callId,
            answered_by: answeredByAgent,
            answered_by_name: answeredByName || answeredByAgent,
            answered_via: channel,
            channel,
            reason: 'answered'
        };

        io.emit('dismiss_incoming_call', claimMeta);

        io.emit('call_updated', {
            ...callPayload,
            ...claimMeta
        });
    }

    return { success: true, callPayload };
}



module.exports = {
    getOuState,
    processDeliveryPlan,
    claimAndCleanupCall
};