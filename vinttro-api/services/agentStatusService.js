const redisClient = require('./redis');

const STATUS_KEY_PREFIX = 'agent:status:';
const EMAIL_GUID_MAP_PREFIX = 'agent:guid_by_email:';
const STATUS_TTL_SECONDS = 86400; // 24 hours; refreshed on updates

const UI_PRESENCE_MAP = {
    available: { state: 'Available', manualState: 'Available' },
    away: { state: 'Unavailable', manualState: 'Unavailable' },
    dnd: { state: 'Unavailable', manualState: 'Unavailable' }
};

function normalizeIdentifier(value) {
    if (value === undefined || value === null) return '';
    return String(value).trim().toLowerCase();
}

function getStatusKey(agentGUID) {
    return `${STATUS_KEY_PREFIX}${agentGUID}`;
}

function createDefaultStatus(agentGUID) {
    const now = new Date().toISOString();
    return {
        agentGUID,
        state: 'Unavailable',
        manualState: 'Unavailable',
        uiPresence: 'away',
        reasonCode: 'default_away',
        override: {
            active: false,
            reason: null,
            expiresAt: null
        },
        dtState: now,
        lastHeartbeatAt: now,
        capacity: {
            maxCalls: 1,
            maxChats: 3
        },
        activeSessions: [],
        focus: {
            clientGUID: null,
            leadGUID: null,
            opportunityGUID: null,
            callGUID: null,
            chatGUID: null
        },
        onCalls: [],
        onLeads: [],
        onOpportunities: [],
        onClients: [],
        version: 1
    };
}

function computeRouting(status) {
    const nowMs = Date.now();
    const overrideActive =
        Boolean(status.override?.active) &&
        (!status.override?.expiresAt || new Date(status.override.expiresAt).getTime() > nowMs);

    const effectiveState = overrideActive ? status.override.reason || status.state : status.state;
    const activeCallsCount = Array.isArray(status.onCalls) ? status.onCalls.length : 0;
    const maxCalls = status.capacity?.maxCalls ?? 1;

    if (effectiveState === 'Unavailable' || status.state === 'Unavailable' || status.state === 'WrapUp') {
        return {
            canReceiveCall: false,
            notificationTier: 'none',
            reason: `Agent state is ${status.state}`
        };
    }

    if (activeCallsCount >= maxCalls) {
        return {
            canReceiveCall: false,
            notificationTier: 'none',
            reason: 'At max call capacity'
        };
    }

    const hasOtherActiveWork =
        (Array.isArray(status.onLeads) && status.onLeads.length > 0) ||
        (Array.isArray(status.onOpportunities) && status.onOpportunities.length > 0) ||
        (Array.isArray(status.activeSessions) && status.activeSessions.some(s => s.status === 'active'));

    if (status.state === 'Busy' || hasOtherActiveWork) {
        return {
            canReceiveCall: true,
            notificationTier: 'subtle',
            reason: 'Agent has active work or is busy on another channel'
        };
    }

    return {
        canReceiveCall: true,
        notificationTier: 'full',
        reason: 'Agent is available with no active work'
    };
}

function enrichStatus(rawObj) {
    return {
        ...rawObj,
        routing: computeRouting(rawObj)
    };
}

async function readRawOrDefault(agentGUID) {
    const key = getStatusKey(agentGUID);
    const raw = await redisClient.get(key);
    if (!raw) {
        return { key, data: createDefaultStatus(agentGUID), isNew: true };
    }
    return { key, data: JSON.parse(raw), isNew: false };
}

exports.resolveAgentKey = async (identifier) => {
    const normalized = normalizeIdentifier(identifier);
    if (!normalized) return null;

    if (normalized.includes('@')) {
        const mappedGuid = await redisClient.get(`${EMAIL_GUID_MAP_PREFIX}${normalized}`);
        if (mappedGuid) {
            return String(mappedGuid).trim();
        }
    }

    return normalized;
};

exports.getStatusByIdentifier = async (identifier) => {
    const key = await exports.resolveAgentKey(identifier);
    if (!key) return null;
    return exports.getStatus(key);
};

exports.getStatus = async (agentGUID) => {
    const resolvedKey = normalizeIdentifier(agentGUID);
    const { key, data, isNew } = await readRawOrDefault(resolvedKey);

    // Expire stale override if past expiresAt
    if (data.override?.active && data.override?.expiresAt) {
        const expMs = new Date(data.override.expiresAt).getTime();
        if (!Number.isNaN(expMs) && expMs <= Date.now()) {
            data.override = { active: false, reason: null, expiresAt: null };
            data.state = data.manualState || 'Available';
            data.dtState = new Date().toISOString();
            data.version = (data.version || 1) + 1;
            await redisClient.setEx(key, STATUS_TTL_SECONDS, JSON.stringify(data));
            return enrichStatus(data);
        }
    }

    if (isNew) {
        await redisClient.setEx(key, STATUS_TTL_SECONDS, JSON.stringify(data));
    }

    return enrichStatus(data);
};

exports.setManualStatus = async (agentGUID, { uiPresence, reasonCode = null, expectedVersion }) => {
    const mapped = UI_PRESENCE_MAP[uiPresence];
    if (!mapped) {
        throw new Error(`Unsupported uiPresence: ${uiPresence}`);
    }

    const resolvedKey = normalizeIdentifier(agentGUID);
    const { key, data } = await readRawOrDefault(resolvedKey);
    const currentVersion = data.version || 1;

    if (expectedVersion !== undefined && expectedVersion !== null && Number(expectedVersion) !== currentVersion) {
        return {
            conflict: true,
            current: enrichStatus(data)
        };
    }

    const now = new Date().toISOString();
    const overrideActive =
        Boolean(data.override?.active) &&
        (!data.override?.expiresAt || new Date(data.override.expiresAt).getTime() > Date.now());

    const updated = {
        ...data,
        manualState: mapped.manualState,
        uiPresence,
        reasonCode,
        state: overrideActive ? data.state : mapped.state,
        dtState: now,
        version: currentVersion + 1
    };

    await redisClient.setEx(key, STATUS_TTL_SECONDS, JSON.stringify(updated));

    return {
        conflict: false,
        status: enrichStatus(updated)
    };
};

exports.setOverride = async (agentGUID, { action, state, reason, expiresAt = null, expectedVersion }) => {
    const resolvedKey = normalizeIdentifier(agentGUID);
    const { key, data } = await readRawOrDefault(resolvedKey);
    const currentVersion = data.version || 1;

    if (expectedVersion !== undefined && expectedVersion !== null && Number(expectedVersion) !== currentVersion) {
        return {
            conflict: true,
            current: enrichStatus(data)
        };
    }

    const now = new Date().toISOString();
    let updated;

    if (action === 'clear') {
        updated = {
            ...data,
            override: { active: false, reason: null, expiresAt: null },
            state: data.manualState || 'Available',
            dtState: now,
            version: currentVersion + 1
        };
    } else if (action === 'set') {
        updated = {
            ...data,
            override: { active: true, reason: reason || state, expiresAt },
            state: state || data.state,
            dtState: now,
            version: currentVersion + 1
        };
    } else {
        throw new Error(`Invalid override action: ${action}`);
    }

    await redisClient.setEx(key, STATUS_TTL_SECONDS, JSON.stringify(updated));
    return {
        conflict: false,
        status: enrichStatus(updated)
    };
};

exports.updateHeartbeat = async (agentGUID, { dtHeartbeat } = {}) => {
    const resolvedKey = normalizeIdentifier(agentGUID);
    const { key, data } = await readRawOrDefault(resolvedKey);
    const updated = {
        ...data,
        lastHeartbeatAt: dtHeartbeat || new Date().toISOString()
    };
    await redisClient.setEx(key, STATUS_TTL_SECONDS, JSON.stringify(updated));
    return enrichStatus(updated);
};

exports.startCallSession = async (agentGUID, {
    callGUID,
    sessionID = null,
    channel = 'webrtc',
    clientGUID = null,
    leadGUID = null,
    opportunityGUID = null,
    dtStart = null
} = {}) => {
    const resolvedKey = await exports.resolveAgentKey(agentGUID);
    if (!resolvedKey || !callGUID) {
        return null;
    }

    const { key, data } = await readRawOrDefault(resolvedKey);
    const now = dtStart || new Date().toISOString();

    const onCalls = Array.isArray(data.onCalls) ? [...data.onCalls] : [];
    const activeSessions = Array.isArray(data.activeSessions) ? [...data.activeSessions] : [];

    const existingSessionIdx = activeSessions.findIndex(
        (s) => s.callGUID === callGUID || (sessionID && s.sessionID === sessionID)
    );

    const alreadyOnCall = onCalls.includes(callGUID);
    if (!alreadyOnCall) {
        onCalls.push(callGUID);
    }

    if (existingSessionIdx >= 0) {
        activeSessions[existingSessionIdx] = {
            ...activeSessions[existingSessionIdx],
            channel: channel || activeSessions[existingSessionIdx].channel,
            status: 'active',
            clientGUID: clientGUID || activeSessions[existingSessionIdx].clientGUID || null,
            leadGUID: leadGUID || activeSessions[existingSessionIdx].leadGUID || null,
            opportunityGUID: opportunityGUID || activeSessions[existingSessionIdx].opportunityGUID || null,
            callGUID
        };
    } else {
        activeSessions.push({
            sessionID: sessionID || `sess_${callGUID}`,
            channel,
            status: 'active',
            dtStart: now,
            dtEnd: null,
            clientGUID: clientGUID || null,
            leadGUID: leadGUID || null,
            opportunityGUID: opportunityGUID || null,
            callGUID,
            chatGUID: null
        });
    }

    const addUnique = (arr, val) => {
        if (!val) return arr;
        const copy = Array.isArray(arr) ? [...arr] : [];
        if (!copy.includes(val)) copy.push(val);
        return copy;
    };

    const onClients = addUnique(data.onClients, clientGUID);
    const onLeads = addUnique(data.onLeads, leadGUID);
    const onOpportunities = addUnique(data.onOpportunities, opportunityGUID);

    const maxCalls = data.capacity?.maxCalls ?? 1;
    const shouldBeBusy = onCalls.length >= maxCalls;

    const updated = {
        ...data,
        state: shouldBeBusy ? 'Busy' : data.state,
        dtState: shouldBeBusy && data.state !== 'Busy' ? now : data.dtState,
        activeSessions,
        onCalls,
        onClients,
        onLeads,
        onOpportunities,
        focus: {
            ...(data.focus || {}),
            callGUID,
            clientGUID: clientGUID || data.focus?.clientGUID || null,
            leadGUID: leadGUID || data.focus?.leadGUID || null,
            opportunityGUID: opportunityGUID || data.focus?.opportunityGUID || null
        },
        version: (data.version || 1) + 1
    };

    await redisClient.setEx(key, STATUS_TTL_SECONDS, JSON.stringify(updated));
    return enrichStatus(updated);
};

exports.endCallSession = async (agentIdentifier, {
    callGUID,
    sessionID = null,
    dtEnd = null,
    wrapUp = false
} = {}) => {
    if (!agentIdentifier || (!callGUID && !sessionID)) {
        return null;
    }

    const resolvedKey = await exports.resolveAgentKey(agentIdentifier);
    if (!resolvedKey) {
        return null;
    }

    const { key, data } = await readRawOrDefault(resolvedKey);
    const now = dtEnd || new Date().toISOString();

    const onCalls = Array.isArray(data.onCalls)
        ? data.onCalls.filter((id) => id !== callGUID)
        : [];

    const activeSessions = Array.isArray(data.activeSessions)
        ? data.activeSessions.filter((s) => {
            const matchesCall = callGUID && s.callGUID === callGUID;
            const matchesSession = sessionID && s.sessionID === sessionID;
            return !(matchesCall || matchesSession);
        })
        : [];

    const maxCalls = data.capacity?.maxCalls ?? 1;
    const stillBusy = onCalls.length >= maxCalls;

    // Preserve explicit manual/away/DND states if set; otherwise return to Available (or WrapUp)
    const manualState = data.manualState || data.uiPresence || null;
    const isBlockedByManual = ['away', 'dnd', 'offline', 'break', 'lunch'].includes(
        String(manualState || '').toLowerCase()
    );

    let nextState = data.state;
    if (stillBusy) {
        nextState = 'Busy';
    } else if (wrapUp) {
        nextState = 'WrapUp';
    } else if (!isBlockedByManual) {
        nextState = 'Available';
    }

    const updated = {
        ...data,
        state: nextState,
        dtState: nextState !== data.state ? now : data.dtState,
        activeSessions,
        onCalls,
        focus: {
            ...(data.focus || {}),
            callGUID: data.focus?.callGUID === callGUID ? null : (data.focus?.callGUID || null)
        },
        version: (data.version || 1) + 1
    };

    await redisClient.setEx(key, STATUS_TTL_SECONDS, JSON.stringify(updated));
    return enrichStatus(updated);
};