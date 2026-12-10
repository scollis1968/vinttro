// vinttro-api/controllers/unknownCallerController.js
const suitecrm = require('../services/suitecrm');
const {
    normalizeCli,
    saveClientRecord,
    saveClientSummary,
    getClientSummary
} = require('../services/clientCacheService');
const { indexClientInActiveSearch } = require('../services/clientSearchService');

const ALLOWED_PHONE_SLOTS = new Set(['phone_mobile', 'phone_work', 'phone_other']);
const ALLOWED_ACCOUNT_PHONE_SLOTS = new Set(['phone_office', 'phone_alternate']);

function resolveAccountPhoneSlot(requestedSlot) {
    if (ALLOWED_ACCOUNT_PHONE_SLOTS.has(requestedSlot)) {
        return requestedSlot;
    }
    // Contacts/Leads use phone_mobile/phone_work/phone_other; Accounts standard fields are phone_office/phone_alternate
    return 'phone_alternate';
}

function sanitizeIncomingCli(rawCliE164 = '', formattedCli = '') {
    const rawStr = String(rawCliE164 || '').trim();
    const fmtStr = String(formattedCli || '').trim();

    const isPlaceholderLabel = (val) =>
        !val ||
        /^(withheld|unknown|anonymous|private|restricted|unavailable|n\/a)/i.test(val) ||
        !/\d{5,}/.test(val.replace(/[^\d+]/g, ''));

    const cleanFormatted = isPlaceholderLabel(fmtStr) ? '' : fmtStr;
    const cleanRaw = isPlaceholderLabel(rawStr) ? '' : rawStr;
    const normalized = normalizeCli(cleanRaw || cleanFormatted) || '';
    const displayPhone = cleanFormatted || normalized || '';

    return {
        normalizedCli: normalized,
        displayPhone
    };
}

/**
 * Ensures client_summary:<clientId> exists in Redis and reflects newly created/linked data
 * so opening the client on a callback works immediately without waiting for a full sync.
 */
async function ensureClientSummaryCached({
    clientId,
    clientName = '',
    isPrivate = false,
    phone = '',
    email = '',
    primaryAddress = '',
    newOpportunity = null
}) {
    if (!clientId) return null;

    const existing = await getClientSummary(clientId);
    const opportunities = Array.isArray(existing?.opportunities)
        ? [...existing.opportunities]
        : [];

    if (newOpportunity && newOpportunity.id) {
        const alreadyListed = opportunities.some((opp) => opp.id === newOpportunity.id);
        if (!alreadyListed) {
            opportunities.push(newOpportunity);
        }
    }

    const summaryPayload = {
        ...(existing || {}),
        client_id: clientId,
        client_name: existing?.client_name || clientName || 'Client',
        is_private: typeof existing?.is_private === 'boolean' ? existing.is_private : Boolean(isPrivate),
        details: {
            phone: existing?.details?.phone || phone || '',
            email: existing?.details?.email || email || '',
            primary_address: existing?.details?.primary_address || primaryAddress || ''
        },
        opportunities,
        retail: existing?.retail || {
            active_offers_count: 0,
            offers: []
        }
    };

    await saveClientSummary(clientId, summaryPayload);
    return summaryPayload;
}

/**
 * Handles Scenario 2: Existing Client / Opportunity matched via search,
 * saves the new inbound CLI to the chosen phone slot, logs the Call in SuiteCRM
 * (linked to Account and optional Opportunity), and refreshes Redis.
 */
async function handleScenario2(req, res) {
    try {
        const {
            target_client_id,
            target_id,
            target_opportunity_id = null,
            account_name = '',
            contact_name = '',
            phone_slot = 'phone_work',
            collision_choice = 'other',
            formatted_cli = '',
            raw_cli_e164 = '',
            call_subject = '',
            notes = '',
            duration_seconds = 0,
            telephony_call_id = null
        } = req.body || {};

        const clientId = String(target_client_id || target_id || '').trim();
        if (!clientId) {
            return res.status(400).json({ error: 'target_client_id or target_id is required for scenario_2' });
        }

        const { normalizedCli, displayPhone } = sanitizeIncomingCli(raw_cli_e164, formatted_cli);
        if (!normalizedCli) {
            return res.status(400).json({ error: 'A valid phone number (raw_cli_e164 or formatted_cli) is required' });
        }

        const requestedSlot = ALLOWED_PHONE_SLOTS.has(phone_slot) ? phone_slot : 'phone_work';
        const effectiveDisplayPhone = displayPhone || normalizedCli;

        // 1. Fetch current Account record from SuiteCRM so we respect existing numbers & get canonical name
        let accountRecord = null;
        let currentAttr = {};
        if (typeof suitecrm.getRecord === 'function') {
            accountRecord = await suitecrm.getRecord('Accounts', clientId);
            currentAttr = accountRecord?.attributes || accountRecord || {};
        }

        const resolvedAccountName =
            currentAttr.name ||
            String(account_name || '').trim() ||
            String(contact_name || '').trim() ||
            'Client';

        // 2. Choose phone slot without clobbering an occupied slot unless explicitly replacing
        let finalSlot = requestedSlot;
        const existingInRequestedSlot = String(currentAttr[requestedSlot] || '').trim();

        if (
            existingInRequestedSlot &&
            existingInRequestedSlot !== effectiveDisplayPhone &&
            existingInRequestedSlot !== normalizedCli
        ) {
            if (collision_choice === 'replace') {
                finalSlot = requestedSlot;
            } else if (!String(currentAttr.phone_other || '').trim()) {
                finalSlot = 'phone_other';
            }
        }

        await suitecrm.updateRecord('Accounts', clientId, {
            [finalSlot]: effectiveDisplayPhone
        });

        // 3. Create SuiteCRM Call activity & link to Account (and Opportunity if present)
        const subjectText =
            String(call_subject || '').trim() ||
            `Inbound call from ${effectiveDisplayPhone} — ${resolvedAccountName}`;

        const descriptionParts = [];
        if (notes && String(notes).trim()) descriptionParts.push(String(notes).trim());
        descriptionParts.push(`CLI: ${effectiveDisplayPhone} (${normalizedCli})`);
        if (telephony_call_id) descriptionParts.push(`Call ID: ${telephony_call_id}`);
        if (target_opportunity_id) descriptionParts.push(`Opportunity ID: ${target_opportunity_id}`);

        const callAttributes = {
            name: subjectText,
            status: 'Held',
            direction: 'Inbound',
            duration_hours: Math.floor(Number(duration_seconds || 0) / 3600),
            duration_minutes: Math.max(1, Math.round((Number(duration_seconds || 0) % 3600) / 60)),
            description: descriptionParts.join('\n'),
            parent_type: 'Accounts',
            parent_id: clientId
        };

        let createdCall = null;
        if (typeof suitecrm.createRecord === 'function') {
            createdCall = await suitecrm.createRecord('Calls', callAttributes);
        }

        const callId = createdCall?.id || createdCall?.data?.id || null;

        // Link Call -> Account and Call -> Opportunity via SuiteCRM relationships if helper exists
        if (callId && typeof suitecrm.relateRecords === 'function') {
            await suitecrm.relateRecords('Calls', callId, 'accounts', clientId);

            if (target_opportunity_id) {
                await suitecrm.relateRecords('Calls', callId, 'opportunities', String(target_opportunity_id).trim());
            }
        }

        // 4. Keep Redis CLI cache, client_summary, and search index in sync immediately
        await saveClientRecord({
            cli: normalizedCli,
            client_id: clientId,
            account_name: resolvedAccountName,
            contact_name: String(contact_name || '').trim() || null
        });

        const addressParts = [
            currentAttr.billing_address_street,
            currentAttr.billing_address_city,
            currentAttr.billing_address_postalcode
        ].filter(Boolean);

        const cachedSummary = await ensureClientSummaryCached({
            clientId,
            clientName: resolvedAccountName,
            isPrivate: String(currentAttr.industry || '').trim().toLowerCase() === 'private',
            phone: normalizeCli(currentAttr.phone_office) || normalizedCli,
            email: currentAttr.email1 || '',
            primaryAddress: addressParts.join(', ')
        });

        if (cachedSummary) {
            await indexClientInActiveSearch({
                clientId,
                contactName: String(contact_name || '').trim(),
                companyName: resolvedAccountName,
                postcode: currentAttr.billing_address_postalcode || '',
                opportunities: cachedSummary.opportunities || []
            });
        }

        return res.status(200).json({
            success: true,
            scenario: 'scenario_2',
            client_id: clientId,
            opportunity_id: target_opportunity_id || null,
            call_id: callId,
            phone_slot_updated: finalSlot,
            cli: normalizedCli
        });
    } catch (err) {
        console.error('[Unknown Caller Scenario 2 Error]:', err);
        return res.status(500).json({
            error: err.message || 'Failed to link caller to client/opportunity'
        });
    }
}

/**
 * Handles Scenario 1: Create new Lead or Contact in SuiteCRM and index CLI + summary in Redis.
 */
async function handleScenario1(req, res) {
    try {
        const {
            first_name = '',
            last_name = '',
            email1 = '',
            line_of_business_c = '',
            product_c = '',
            account_name = '',
            phone_slot = 'phone_mobile',
            formatted_cli = '',
            raw_cli_e164 = '',
            notes = '',
            duration_seconds = 0,
            telephony_call_id = null
        } = req.body || {};

        const first = String(first_name).trim();
        const last = String(last_name).trim();
        const fullName = `${first} ${last}`.trim();
        const selectedProduct = String(product_c || line_of_business_c || '').trim();
        const companyName = String(account_name).trim();

        const { normalizedCli, displayPhone } = sanitizeIncomingCli(raw_cli_e164, formatted_cli);
        console.log('[handleScenario1 CLI]', {
            raw_cli_e164,
            formatted_cli,
            normalizedCli,
            displayPhone
        });

        const trimmedEmail = String(email1 || '').trim();
        const trimmedNotes = String(notes || '').trim();

        const contactPhoneSlot = ALLOWED_PHONE_SLOTS.has(phone_slot) ? phone_slot : 'phone_mobile';
        const accountPhoneSlot = resolveAccountPhoneSlot(contactPhoneSlot);

        const baseAccountAttrs = {
            ...(displayPhone ? { [accountPhoneSlot]: displayPhone } : {}),
            ...(trimmedEmail ? { email1: trimmedEmail } : {})
        };

        // 1. Create Private Account (no product_c on Contact or Private Account)
        const privateAccountRes = await suitecrm.createRecord('Accounts', {
            name: fullName || 'Private Client',
            industry: 'Private',
            ...baseAccountAttrs
        });
        const privateAccountId = privateAccountRes?.id || privateAccountRes?.data?.id || null;

        // 2. Create Contact linked to Private Account (no product_c on Contact)
        const contactRes = await suitecrm.createRecord('Contacts', {
            first_name: first,
            last_name: last,
            ...(trimmedEmail ? { email1: trimmedEmail } : {}),
            ...(privateAccountId ? { account_id: privateAccountId } : {}),
            ...(trimmedNotes ? { description: trimmedNotes } : {}),
            ...(displayPhone ? { [contactPhoneSlot]: displayPhone } : {})
        });
        const contactId = contactRes?.id || contactRes?.data?.id || null;

        if (contactId && privateAccountId && typeof suitecrm.relateRecords === 'function') {
            await suitecrm.relateRecords('Contacts', contactId, 'accounts', privateAccountId);
        }

        // 3. Optional Commercial Account if company name was provided
        let commercialAccountId = null;
        if (companyName) {
            const commercialRes = await suitecrm.createRecord('Accounts', {
                name: companyName,
                ...baseAccountAttrs
            });
            commercialAccountId = commercialRes?.id || commercialRes?.data?.id || null;

            if (contactId && commercialAccountId && typeof suitecrm.relateRecords === 'function') {
                await suitecrm.relateRecords('Contacts', contactId, 'accounts', commercialAccountId);
            }
        }

        const primaryAccountId = commercialAccountId || privateAccountId;
        const primaryAccountName = companyName || fullName || 'Private Client';

        // 4. Create Lead with product_c and link to Contact & Account
        const leadRes = await suitecrm.createRecord('Leads', {
            first_name: first,
            last_name: last,
            ...(trimmedEmail ? { email1: trimmedEmail } : {}),
            account_name: companyName || fullName,
            ...(contactId ? { contact_id: contactId } : {}),
            ...(primaryAccountId ? { account_id: primaryAccountId } : {}),
            ...(selectedProduct ? { product_c: selectedProduct } : {}),
            ...(trimmedNotes ? { description: trimmedNotes } : {}),
            ...(displayPhone ? { [contactPhoneSlot]: displayPhone } : {})
        });
        const leadId = leadRes?.id || leadRes?.data?.id || null;

        // 5. Create Opportunity with product_c linked to Account & Contact
        let opportunityId = null;
        let createdOpportunitySummary = null;
        if (typeof suitecrm.createRecord === 'function') {
            const oppName = selectedProduct
                ? `${selectedProduct} - ${companyName || fullName}`
                : `New Inquiry - ${companyName || fullName}`;

            const oppAttrs = {
                name: oppName,
                ...(primaryAccountId ? { account_id: primaryAccountId } : {}),
                ...(selectedProduct ? { product_c: selectedProduct } : {}),
                sales_stage: 'Prospecting',
                ...(trimmedNotes ? { description: trimmedNotes } : {})
            };

            const oppRes = await suitecrm.createRecord('Opportunities', oppAttrs);
            opportunityId = oppRes?.id || oppRes?.data?.id || null;

            if (opportunityId) {
                createdOpportunitySummary = {
                    id: opportunityId,
                    type: (selectedProduct || 'business').toLowerCase(),
                    tab_label: oppName,
                    tab_tooltip: trimmedNotes || oppName,
                    status: 'Prospecting',
                    raw: oppAttrs
                };
            }

            if (opportunityId && contactId && typeof suitecrm.relateRecords === 'function') {
                await suitecrm.relateRecords('Opportunities', opportunityId, 'contacts', contactId);
            }
        }

        // 6. Log Call & sync Redis CLI + client_summary + search index
        if (typeof suitecrm.createRecord === 'function') {
            const callDescription = [
                trimmedNotes,
                displayPhone ? `CLI: ${displayPhone}` : '',
                telephony_call_id ? `Call ID: ${telephony_call_id}` : ''
            ].filter(Boolean).join('\n');

            const callRes = await suitecrm.createRecord('Calls', {
                name: `Inbound Inquiry: ${fullName}${selectedProduct ? ` (${selectedProduct})` : ''}`,
                status: 'Held',
                direction: 'Inbound',
                duration_hours: Math.floor(Number(duration_seconds || 0) / 3600),
                duration_minutes: Math.max(1, Math.round((Number(duration_seconds || 0) % 3600) / 60)),
                description: callDescription,
                ...(primaryAccountId ? { parent_type: 'Accounts', parent_id: primaryAccountId } : {})
            });
            const callId = callRes?.id || callRes?.data?.id || null;
            if (callId && opportunityId && typeof suitecrm.relateRecords === 'function') {
                await suitecrm.relateRecords('Calls', callId, 'opportunities', opportunityId);
            }
        }

        if (normalizedCli && primaryAccountId) {
            await saveClientRecord({
                cli: normalizedCli,
                contact_id: contactId,
                contact_name: fullName,
                client_id: primaryAccountId,
                account_name: companyName || `${fullName} (Private)`
            });
        }

        let cachedSummary = null;
        if (primaryAccountId) {
            cachedSummary = await ensureClientSummaryCached({
                clientId: primaryAccountId,
                clientName: primaryAccountName,
                isPrivate: !commercialAccountId,
                phone: normalizedCli || displayPhone,
                email: trimmedEmail,
                primaryAddress: '',
                newOpportunity: createdOpportunitySummary
            });

            await indexClientInActiveSearch({
                clientId: primaryAccountId,
                contactName: fullName,
                companyName: primaryAccountName,
                postcode: '',
                opportunities: cachedSummary?.opportunities || (createdOpportunitySummary ? [createdOpportunitySummary] : [])
            });
        }

        return res.status(200).json({
            success: true,
            scenario: 'scenario_1',
            client_id: primaryAccountId,
            private_account_id: privateAccountId,
            contact_id: contactId,
            commercial_account_id: commercialAccountId,
            lead_id: leadId,
            opportunity_id: opportunityId
        });
    } catch (err) {
        console.error('[Unknown Caller Scenario 1 Error]:', err);
        return res.status(500).json({ error: err.message || 'Failed to create client inquiry records in SuiteCRM' });
    }
}

/**
 * Handles Scenario 3: Known Acturis client stub & cleanup task.
 */
async function handleScenario3(req, res) {
    try {
        const {
            first_name = '',
            last_name = '',
            primary_address_postalcode = '',
            acturis_ref_c = '',
            account_name = '',
            known_client_verified_c = true,
            phone_slot = 'phone_work',
            formatted_cli = '',
            raw_cli_e164 = '',
            notes = ''
        } = req.body || {};

        const { normalizedCli, displayPhone } = sanitizeIncomingCli(raw_cli_e164, formatted_cli);
        const fullName = `${first_name} ${last_name}`.trim() || account_name || 'Acturis Client';

        const contactAttrs = {
            first_name: String(first_name).trim(),
            last_name: String(last_name).trim(),
            primary_address_postalcode: String(primary_address_postalcode).trim(),
            acturis_ref_c: String(acturis_ref_c).trim(),
            account_name: String(account_name).trim(),
            known_client_verified_c: Boolean(known_client_verified_c),
            description: String(notes || '').trim(),
            ...(displayPhone ? { [phone_slot]: displayPhone } : {})
        };

        const created = await suitecrm.createRecord('Contacts', contactAttrs);
        const contactId = created?.id || created?.data?.id || null;

        if (typeof suitecrm.createRecord === 'function') {
            await suitecrm.createRecord('Tasks', {
                name: `Acturis Cleanup: ${fullName} (${acturis_ref_c || primary_address_postalcode})`,
                status: 'Not Started',
                priority: 'Medium',
                description: `CLI: ${displayPhone || 'None'}\nActuris Ref: ${acturis_ref_c}\nPostcode: ${primary_address_postalcode}\n${notes || ''}`.trim(),
                parent_type: 'Contacts',
                parent_id: contactId
            });
        }

        if (normalizedCli) {
            await saveClientRecord({
                cli: normalizedCli,
                contact_id: contactId,
                contact_name: fullName,
                account_name: contactAttrs.account_name || null
            });
        }

        return res.status(200).json({
            success: true,
            scenario: 'scenario_3',
            contact_id: contactId
        });
    } catch (err) {
        console.error('[Unknown Caller Scenario 3 Error]:', err);
        return res.status(500).json({ error: err.message || 'Failed to save Acturis stub' });
    }
}

/**
 * Main entry point called by routes/communicator.js:
 * router.post('/crm-unknown-caller', unknownCallerController.handleUnknownCaller);
 */
exports.handleUnknownCaller = async (req, res) => {
    const scenario = req.body?.scenario;

    if (scenario === 'scenario_2') {
        return handleScenario2(req, res);
    }
    if (scenario === 'scenario_1') {
        return handleScenario1(req, res);
    }
    if (scenario === 'scenario_3') {
        return handleScenario3(req, res);
    }
    if (scenario === 'scenario_4_spam') {
        return res.status(200).json({ success: true, scenario: 'scenario_4_spam', ignored: true });
    }

    return res.status(400).json({
        error: `Unsupported or missing scenario: "${scenario || ''}"`
    });
};