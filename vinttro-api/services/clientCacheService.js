// vinttro-api/services/clientCacheService.js
const redisClient = require('./redis');
const suitecrmService = require('./suitecrm');
const {
    buildSearchIndexData,
    writeVersionedSearchIndex,
    indexClientInActiveSearch
} = require('./clientSearchService');

/**
 * Normalizes phone numbers to standard E.164 international format.
 */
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

/**
 * Extracts a concise tab label (VRM or Postcode) for the visp-client tab bar,
 * falling back to the full Opportunity name when neither is present.
 */
function buildOpportunityTabLabel(oppAttr) {
    // 1. Explicit vehicle registration field if populated
    if (oppAttr.vehicle_reg_c && String(oppAttr.vehicle_reg_c).trim().toUpperCase() !== 'UNKNOWN') {
        return String(oppAttr.vehicle_reg_c).trim().toUpperCase();
    }

    // 2. Trailing parenthetical identifier from Acturis-style names e.g. "Stowe - Private Car (B21SUP)"
    const name = String(oppAttr.name || '').trim();
    const parenMatch = name.match(/\(([^)]+)\)\s*$/);
    if (parenMatch && parenMatch[1]) {
        const extracted = parenMatch[1].trim();
        if (extracted.toLowerCase() !== 'vehicle' && extracted.toLowerCase() !== 'unknown') {
            return extracted.toUpperCase();
        }
    }

    // 3. Explicit postcode field if populated (for household/property policies)
    if (oppAttr.postcode_c && String(oppAttr.postcode_c).trim()) {
        return String(oppAttr.postcode_c).trim().toUpperCase();
    }

    // 4. Fallback to full Opportunity name
    return name || 'Policy';
}

/**
 * Retrieve client details by CLI (Caller ID) from client_cli index
 */
async function getClientByCli(rawCli) {
    const cli = normalizeCli(rawCli);
    if (!cli) return null;

    try {
        // 1. Get current active dataset version
        const activeVersion = await redisClient.get('client_cli:active_version');
        const redisKey = activeVersion
            ? `client_cli:${activeVersion}:${cli}`
            : `client_cli:${cli}`;

        const rawData = await redisClient.get(redisKey);

        if (rawData) {
            const matches = JSON.parse(rawData);
            return {
                cli,
                matches,
                // Convenient shorthand for single-match callers
                client_name: matches[0]?.contact_name || null,
                client_id: matches[0]?.client_id || null,
                account_name: matches[0]?.account_name || null,
                contact_id: matches[0]?.contact_id || null
            };
        }

        // 2. Fallback check for legacy single client records (client:<cli>)
        const legacyData = await redisClient.get(`client:${cli}`);
        if (legacyData) {
            return { cli, ...JSON.parse(legacyData) };
        }
    } catch (err) {
        console.error(`[ClientCache] Error looking up phone ${cli}:`, err.message);
    }

    return null;
}

/**
 * Extracts lightweight policy fields from a visp_policy record for client_summary
 * (intentionally omits risk_detail to keep Redis payloads small).
 */
function buildPolicySummary(policyRecord) {
    if (!policyRecord) return null;
    const p = policyRecord.attributes || policyRecord;
    return {
        id: policyRecord.id,
        name: p.name || '',
        acturis_version_ref: p.acturis_version_ref || '',
        acturis_root_policy_ref: p.acturis_root_policy_ref || '',
        insurer_policy_no: p.insurer_policy_no || '',
        primary_insurer: p.primary_insurer || '',
        policy_status: p.policy_status || '',
        business_event: p.business_event || '',
        account_exec: p.account_exec || '',
        inception_date: p.inception_date || '',
        effective_date: p.effective_date || '',
        expiry_date: p.expiry_date || '',
        cancellation_date: p.cancellation_date || '',
        gwp: p.gwp ?? null,
        total_client_invoice: p.total_client_invoice ?? null,
        total_client_outstanding: p.total_client_outstanding ?? null,
        is_latest: p.is_latest ?? '0'
    };
}

/**
 * Full Nightly/Daytime Sync: Pulls Accounts, Contacts, Relationships & Opportunities
 * from SuiteCRM and atomically swaps the Redis dataset.
 */
async function syncClientsFromSuiteCRM() {
    const startTime = Date.now();

    // 1. Fetch Accounts, Contacts, Opportunities & Policies in parallel
    const [accounts, contacts, opportunities, policies] = await Promise.all([
        suitecrmService.getAllAccounts(),
        suitecrmService.getAllContacts(),
        suitecrmService.getAllOpportunities(),
        typeof suitecrmService.getAllModuleRecords === 'function'
            ? suitecrmService.getAllModuleRecords('visp_policy')
            : Promise.resolve([])
    ]);

    const policyByVersionRef = new Map();
    for (const pol of policies || []) {
        const vRef = String(pol.attributes?.acturis_version_ref || '').trim();
        if (vRef) policyByVersionRef.set(vRef, pol);
    }

    if (!contacts || contacts.length === 0) {
        return { success: false, message: 'No contacts retrieved from SuiteCRM' };
    }

    // 2. Resolve many-to-many links: Map<contactId, Set<accountId>>
    const contactToAccounts = await suitecrmService.getContactAccountLinks(accounts, contacts);

    const newVersion = `v_${Date.now()}`;
    const phoneMap = new Map();      // Normalized CLI -> Array of { contact_id, contact_name, client_id, account_name }
    const summaryMap = new Map();    // accountId -> Client Summary object
    const accountLookup = new Map(); // accountId -> Account record

    for (const acc of accounts) {
        accountLookup.set(acc.id, acc);
    }

    // 3. Index Opportunities by account_id
    const oppsByClientId = new Map();
    for (const opp of opportunities) {
        const oppAttr = opp.attributes || opp;
        const accId = oppAttr.account_id || opp.relationships?.accounts?.data?.id;
        if (!accId) continue;

        const versionRef = String(oppAttr.acturis_version_ref_c || '').replace(/^OPP-/i, '').trim();
        const linkedPolicy = versionRef ? policyByVersionRef.get(versionRef) : null;

        if (!oppsByClientId.has(accId)) {
            oppsByClientId.set(accId, []);
        }
        oppsByClientId.get(accId).push({
            id: opp.id,
            type: (oppAttr.policy_type_c || oppAttr.opportunity_type || 'business').toLowerCase(),
            tab_label: buildOpportunityTabLabel(oppAttr),
            tab_tooltip: oppAttr.description || oppAttr.name || '',
            status: oppAttr.sales_stage || 'active',
            product: oppAttr.product_c || null,
            policy: buildPolicySummary(linkedPolicy),
            raw: oppAttr
        });
    }

    // 4. Seed client_summary for every Account using its own details + opportunities
    for (const acc of accounts) {
        const accAttr = acc.attributes || {};
        const addressParts = [
            accAttr.billing_address_street,
            accAttr.billing_address_city,
            accAttr.billing_address_postalcode
        ].filter(Boolean);
        const isPrivate = String(accAttr.industry || '').trim().toLowerCase() === 'private';

        summaryMap.set(acc.id, {
            client_id: acc.id,
            client_name: accAttr.name || 'Unnamed Account',
            is_private: isPrivate,
            details: {
                phone: normalizeCli(accAttr.phone_office) || accAttr.phone_office || '',
                email: accAttr.email1 || '',
                primary_address: addressParts.join(', ')
            },
            opportunities: oppsByClientId.get(acc.id) || [],
            retail: {
                active_offers_count: 0,
                offers: []
            },
            cached_at: new Date().toISOString()
        });
    }

    // 5. Map each Contact across ALL linked Accounts (Personal + Business)
    for (const record of contacts) {
        const attr = record.attributes || {};
        const contactId = record.id;
        const contactName = `${attr.first_name || ''} ${attr.last_name || ''}`.trim() || 'Unknown Contact';

        const phoneFields = [attr.phone_work, attr.phone_mobile, attr.phone_home, attr.phone_other, attr.phone_fax];
        const normalizedPhones = [];
        for (const rawPhone of phoneFields) {
            const normalized = normalizeCli(rawPhone);
            if (normalized && !normalizedPhones.includes(normalized)) {
                normalizedPhones.push(normalized);
            }
        }

        // Collect all Account IDs linked to this Contact
        const linkedAccountIds = contactToAccounts.get(contactId) || new Set();

        // Build match entries (one per linked Account, or a single unlinked entry if none)
        const accountEntries = linkedAccountIds.size > 0
            ? Array.from(linkedAccountIds).map(accId => {
                const accRecord = accountLookup.get(accId);
                return {
                    client_id: accId,
                    account_name: accRecord?.attributes?.name || attr.account_name || null
                };
            })
            : [{ client_id: null, account_name: null }];

        // Backfill missing Account contact details from linked Contact if Account record was sparse
        for (const entry of accountEntries) {
            if (!entry.client_id) continue;

            if (!summaryMap.has(entry.client_id)) {
                summaryMap.set(entry.client_id, {
                    client_id: entry.client_id,
                    client_name: entry.account_name || contactName,
                    details: { phone: '', email: '', primary_address: '' },
                    opportunities: oppsByClientId.get(entry.client_id) || [],
                    retail: { active_offers_count: 0, offers: [] },
                    cached_at: new Date().toISOString()
                });
            }

            const summary = summaryMap.get(entry.client_id);
            if (!summary.details.phone && normalizedPhones[0]) {
                summary.details.phone = normalizedPhones[0];
            }
            if (!summary.details.email && attr.email1) {
                summary.details.email = attr.email1;
            }
            if (!summary.details.primary_address) {
                const contactAddr = [
                    attr.primary_address_street,
                    attr.primary_address_city,
                    attr.primary_address_postalcode
                ].filter(Boolean).join(', ');
                if (contactAddr) summary.details.primary_address = contactAddr;
            }
        }

        // Populate phoneMap deduplicated by BOTH contact_id AND client_id
        for (const normalized of normalizedPhones) {
            if (!phoneMap.has(normalized)) {
                phoneMap.set(normalized, []);
            }
            const existingList = phoneMap.get(normalized);

            for (const entry of accountEntries) {
                const alreadyExists = existingList.some(
                    item => item.contact_id === contactId && item.client_id === entry.client_id
                );
                if (!alreadyExists) {
                    existingList.push({
                        contact_id: contactId,
                        contact_name: contactName,
                        client_id: entry.client_id,
                        account_name: entry.account_name
                    });
                }
            }
        }
    }

    // 6. Pipeline-write both client_cli and client_summary in batches
    let pipeline = redisClient.multi();
    let commandCount = 0;
    const BATCH_SIZE = 1000;

    for (const [cli, matches] of phoneMap.entries()) {
        pipeline.set(`client_cli:${newVersion}:${cli}`, JSON.stringify(matches));
        commandCount++;

        if (commandCount % BATCH_SIZE === 0) {
            await pipeline.exec();
            pipeline = redisClient.multi();
        }
    }

    for (const [clientId, summary] of summaryMap.entries()) {
        pipeline.set(`client_summary:${clientId}`, JSON.stringify(summary));
        commandCount++;

        if (commandCount % BATCH_SIZE === 0) {
            await pipeline.exec();
            pipeline = redisClient.multi();
        }
    }

    if (commandCount % BATCH_SIZE !== 0) {
        await pipeline.exec();
    }

    // 6b. Build and write versioned search index (ZSET + Trigrams) before swapping active_version
    const searchIndexData = buildSearchIndexData({
        accounts,
        contacts,
        contactToAccounts,
        oppsByClientId
    });
    await writeVersionedSearchIndex(newVersion, searchIndexData);

    // 7. Atomic Pointer Swap for CLI & Search indexes
    const previousVersion = await redisClient.get('client_cli:active_version');
    await redisClient.set('client_cli:active_version', newVersion);

    // 8. Async Cleanup of Old CLI & Search Version Keys
    if (previousVersion) {
        cleanupOldVersionKeys(`client_cli:${previousVersion}:*`).catch(err =>
            console.error('[ClientCache Cleanup Warning]:', err.message)
        );
        cleanupOldVersionKeys(`client_search:${previousVersion}:*`).catch(err =>
            console.error('[ClientSearch Cleanup Warning]:', err.message)
        );
    }

    const duration = ((Date.now() - startTime) / 1000).toFixed(2);
    console.log(`✅ [ClientCache Sync Completed] ${phoneMap.size} numbers & ${summaryMap.size} client summaries indexed in ${duration}s`);

    return {
        total_accounts: accounts.length,
        total_contacts: contacts.length,
        total_opportunities: opportunities.length,
        indexed_phone_numbers: phoneMap.size,
        indexed_client_summaries: summaryMap.size,
        active_version: newVersion,
        duration_seconds: parseFloat(duration)
    };
}

/**
 * Asynchronously unlinks previous version keys using Redis SCAN
 */
async function cleanupOldVersionKeys(pattern) {
    let cursor = 0;
    let keysToDelete = [];

    do {
        const reply = await redisClient.scan(cursor, { MATCH: pattern, COUNT: 500 });
        cursor = reply.cursor;
        keysToDelete = keysToDelete.concat(reply.keys);

        if (keysToDelete.length >= 1000) {
            await redisClient.unlink(keysToDelete);
            keysToDelete = [];
        }
    } while (cursor !== 0);

    if (keysToDelete.length > 0) {
        await redisClient.unlink(keysToDelete);
    }
}

/**
 * Single contact update for SuiteCRM after_save hook
 */
async function saveClientRecord(data) {
    const activeVersion = await redisClient.get('client_cli:active_version') || 'v_live';
    const cli = normalizeCli(data.cli);

    if (!cli) throw new Error('A valid phone number (CLI) is required');

    const key = `client_cli:${activeVersion}:${cli}`;
    const rawExisting = await redisClient.get(key);
    let existingMatches = rawExisting ? JSON.parse(rawExisting) : [];

    const newMatch = {
        contact_id: data.contact_id || data.id,
        contact_name: data.contact_name || `${data.first_name || ''} ${data.last_name || ''}`.trim(),
        client_id: data.client_id || data.account_id || null,
        account_name: data.account_name || null
    };
    if (newMatch.client_id) {
        await indexClientInActiveSearch({
            clientId: newMatch.client_id,
            contactName: newMatch.contact_name,
            companyName: newMatch.account_name,
            postcode: data.postcode || data.primary_address_postalcode || ''
        });
    }
    existingMatches = existingMatches.filter(
        m => !(m.contact_id === newMatch.contact_id && m.client_id === newMatch.client_id)
    );
    existingMatches.push(newMatch);

    await redisClient.set(key, JSON.stringify(existingMatches));
    return { key, clientPayload: existingMatches };
}

/**
 * Delete client/contact from current version
 */
async function deleteClientRecord(rawCli) {
    const cli = normalizeCli(rawCli);
    if (!cli) return { removed: false };

    const activeVersion = await redisClient.get('client_cli:active_version') || 'v_live';
    const redisKey = `client_cli:${activeVersion}:${cli}`;
    const removed = await redisClient.del(redisKey);
    return { redisKey, removed: removed > 0 };
}

/**
 * Save or overwrite the structured Client Summary document for the Agent Dashboard
 */
async function saveClientSummary(clientId, summaryData, ttlSeconds = 0) {
    if (!clientId) throw new Error('clientId is required to cache client summary');
    if (!summaryData || typeof summaryData !== 'object') {
        throw new Error('summaryData must be a valid object');
    }

    const key = `client_summary:${clientId}`;

    // Inject/standardize metadata
    const payload = {
        ...summaryData,
        client_id: clientId,
        cached_at: new Date().toISOString()
    };

    const serialized = JSON.stringify(payload);

    if (ttlSeconds > 0) {
        await redisClient.setex(key, ttlSeconds, serialized);
    } else {
        await redisClient.set(key, serialized);
    }

    return { key, client_id: clientId, cached_at: payload.cached_at };
}

/**
 * Fetch the Client Summary document by Client ID for the Agent Dashboard
 */
async function getClientSummary(clientId) {
    if (!clientId) return null;

    const key = `client_summary:${clientId}`;
    const rawData = await redisClient.get(key);

    if (!rawData) return null;

    try {
        return JSON.parse(rawData);
    } catch (err) {
        console.error(`[ClientCache] Error parsing summary for ${clientId}:`, err.message);
        return null;
    }
}

/**
 * Create a new Opportunity record in SuiteCRM linked to the client's Account.
 */
async function createOpportunity(clientId, data) {
    const accountId = data.accountId || clientId;
    const attributes = {
        name: data.name,
        sales_stage: data.salesStage || 'Negotiation/Review',
        product_c: data.product || '',
        description: data.description || '',
        account_id: accountId
    };

    if (data.amount !== null && data.amount !== undefined && !Number.isNaN(Number(data.amount))) {
        attributes.amount = String(data.amount);
        attributes.amount_usdollar = String(data.amount);
    }

    if (data.dateClosed) {
        attributes.date_closed = data.dateClosed;
    }

    const relationships = {
        accounts: {
            data: { type: 'Accounts', id: accountId }
        }
    };

    if (typeof suitecrmService.createRecord === 'function') {
        const res = await suitecrmService.createRecord('Opportunities', attributes, relationships);
        return res?.data || res;
    }

    if (typeof suitecrmService.createOpportunity === 'function') {
        const res = await suitecrmService.createOpportunity({ ...attributes, relationships });
        return res?.data || res;
    }

    throw new Error(
        'suitecrmService.createRecord is not defined; check vinttro-api/services/suitecrm.js and wire the SuiteCRM POST/create helper.'
    );
}

/**
 * Targeted single-client sync: Builds and caches client_summary:<clientId>
 * in Redis from SuiteCRM without running a full dataset sync.
 */
async function syncClientFromSuiteCRM(clientId) {
    if (!clientId) {
        throw new Error('clientId is required for single-client sync');
    }

    const accountRes = await suitecrmService.getRecordById('Accounts', clientId);
    const accountRecord = accountRes?.data;
    if (!accountRecord) {
        return { success: false, message: `Account ${clientId} not found in SuiteCRM` };
    }

    const accAttr = accountRecord.attributes || {};
    const addressParts = [
        accAttr.billing_address_street,
        accAttr.billing_address_city,
        accAttr.billing_address_postalcode
    ].filter(Boolean);
    const isPrivate = String(accAttr.industry || '').trim().toLowerCase() === 'private';

    let opportunities = [];
    if (typeof suitecrmService.getAllOpportunities === 'function') {
        try {
            const [allOpps, allPolicies] = await Promise.all([
                suitecrmService.getAllOpportunities(),
                typeof suitecrmService.getAllModuleRecords === 'function'
                    ? suitecrmService.getAllModuleRecords('visp_policy')
                    : Promise.resolve([])
            ]);

            const policyByVersionRef = new Map();
            for (const pol of allPolicies || []) {
                const vRef = String(pol.attributes?.acturis_version_ref || '').trim();
                if (vRef) policyByVersionRef.set(vRef, pol);
            }

            const clientOpps = (allOpps || []).filter((opp) => {
                const oppAttr = opp.attributes || opp;
                const linkedAccId = oppAttr.account_id || opp.relationships?.accounts?.data?.id;
                return String(linkedAccId) === String(clientId);
            });

            opportunities = clientOpps.map((opp) => {
                const oppAttr = opp.attributes || opp;
                const versionRef = String(oppAttr.acturis_version_ref_c || '').replace(/^OPP-/i, '').trim();
                const linkedPolicy = versionRef ? policyByVersionRef.get(versionRef) : null;

                return {
                    id: opp.id,
                    type: (oppAttr.policy_type_c || oppAttr.opportunity_type || 'business').toLowerCase(),
                    tab_label: buildOpportunityTabLabel(oppAttr),
                    tab_tooltip: oppAttr.description || oppAttr.name || '',
                    status: oppAttr.sales_stage || 'active',
                    product: oppAttr.product_c || null,
                    policy: buildPolicySummary(linkedPolicy),
                    raw: oppAttr
                };
            });
        } catch (err) {
            console.warn(`[ClientCache] Could not load opportunities for ${clientId}:`, err.message);
        }
    }

    const summaryData = {
        client_id: clientId,
        client_name: accAttr.name || 'Unnamed Account',
        is_private: isPrivate,
        details: {
            phone: normalizeCli(accAttr.phone_office) || accAttr.phone_office || '',
            email: accAttr.email1 || '',
            primary_address: addressParts.join(', ')
        },
        opportunities,
        retail: {
            active_offers_count: 0,
            offers: []
        }
    };

    const saved = await saveClientSummary(clientId, summaryData);
    return { success: true, opportunities_count: opportunities.length, ...saved };
}

module.exports = {
    normalizeCli,
    getClientByCli,
    syncClientsFromSuiteCRM,
    syncClientFromSuiteCRM,
    saveClientRecord,
    deleteClientRecord,
    saveClientSummary,
    getClientSummary,
    createOpportunity
};