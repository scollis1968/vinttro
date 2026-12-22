// vinttro-api/services/acturisStreamProcessor.js
const fs = require('fs');
const readline = require('readline');
const { Readable } = require('stream');
const { parse } = require('csv-parse');
const ActurisClientMapper = require('../mappers/acturisClientMapper');
const ActurisRiskMapper = require('../mappers/acturisRiskMapper');
const suitecrm = require('./suitecrm');

class ActurisStreamProcessor {
    constructor() {
        this.clientMapper = new ActurisClientMapper();
        this.riskMapper = new ActurisRiskMapper();
    }

    /**
     * Detects UTF-16LE BOM (0xFF 0xFE) vs UTF-8 and returns a clean UTF-8 Readable stream
     */
    _createUtf8Stream(filePath) {
        const buffer = fs.readFileSync(filePath);
        let text;

        if (buffer.length >= 2 && buffer[0] === 0xff && buffer[1] === 0xfe) {
            text = buffer.subarray(2).toString('utf16le');
        } else if (buffer.length >= 3 && buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf) {
            text = buffer.subarray(3).toString('utf8');
        } else {
            text = buffer.toString('utf8');
        }

        text = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
        return Readable.from([text]);
    }

    _mapProductCode(productTarget) {
        const lower = String(productTarget || '').trim().toLowerCase();
        if (!lower) return '';

        if (
            lower.includes('multi car') ||
            lower.includes('multicar') ||
            lower.includes('multi-car')
        ) {
            return 'ins_multi_car';
        }
        if (
            lower.includes('private car') ||
            lower.includes('motor') ||
            lower.includes('motorcycle') ||
            lower.includes('commercial vehicle') ||
            lower.includes('van') ||
            lower.includes('fleet')
        ) {
            return 'ins_motor';
        }
        if (
            lower.includes('household') ||
            lower.includes('home') ||
            lower.includes('buildings') ||
            lower.includes('contents')
        ) {
            return 'ins_home';
        }

        return '';
    }

    async inspectFile(filePath) {
        const fileStream = this._createUtf8Stream(filePath);
        const rl = readline.createInterface({ input: fileStream, crlfDelay: Infinity });

        let lineIndex = 0;
        let firstLine = '';
        let headerLine = '';
        let headerLineNumber = 5;

        for await (const line of rl) {
            lineIndex++;
            if (lineIndex === 1) firstLine = line;

            if (line.includes('"Contact Ref."') || line.startsWith('Contact Ref.')) {
                headerLine = line;
                headerLineNumber = lineIndex;
                break;
            }

            if (lineIndex >= 15) break;
        }
        rl.close();
        fileStream.destroy();

        const firstLower = firstLine.toLowerCase();
        const headerLower = headerLine.toLowerCase();

        let reportType = 'client';
        if (firstLower.includes('policy versions') || headerLower.includes('root policy ref.')) {
            reportType = 'policy';
        } else if (firstLower.includes('risk') || headerLower.includes('product target') || headerLower.includes('version ref.')) {
            reportType = 'risk';
        }

        console.log(`[StreamProcessor] File: ${filePath}`);
        console.log(`[StreamProcessor] Detected Report Type: ${reportType.toUpperCase()} (Headers on line ${headerLineNumber})`);
        return { reportType, fromLine: headerLineNumber };
    }

    async processFile(filePath) {
        const { reportType, fromLine } = await this.inspectFile(filePath);

        if (reportType === 'policy') {
            return await this._processPolicyStream(filePath, fromLine);
        } else if (reportType === 'risk') {
            return await this._processRiskStream(filePath, fromLine);
        } else {
            return await this._processClientStream(filePath, fromLine);
        }
    }

    _parseDate(raw) {
        if (!raw) return '';
        const s = String(raw).trim();
        const uk = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
        if (uk) {
            return `${uk[3]}-${uk[2].padStart(2, '0')}-${uk[1].padStart(2, '0')}`;
        }
        const iso = s.match(/^(\d{4}-\d{2}-\d{2})/);
        return iso ? iso[1] : '';
    }

    _cleanAmount(raw) {
        const cleaned = String(raw ?? '').replace(/[^0-9.-]/g, '');
        if (!cleaned || isNaN(Number(cleaned))) return '0.00';
        return Number(cleaned).toFixed(2);
    }

    _extractVehicles(riskPayload) {
        const byKey = new Map();

        const candidates = [
            ...(Array.isArray(riskPayload?.vehicles) ? riskPayload.vehicles : []),
            ...(Array.isArray(riskPayload?.risks) ? riskPayload.risks : []),
            ...(Array.isArray(riskPayload?.items) ? riskPayload.items : [])
        ];

        for (const item of candidates) {
            const rawReg = String(
                item?.registration_number ||
                item?.registration ||
                item?.vehicle_reg ||
                item?.reg ||
                item?.vrm ||
                item?.['Vehicle Registration'] ||
                ''
            ).trim().toUpperCase();

            const normalized = rawReg.replace(/\s+/g, '');
            if (!normalized || normalized === 'UNKNOWN' || normalized === 'N/A') continue;

            if (!byKey.has(normalized)) {
                const attrs = {
                    name: rawReg,
                    registration_number: rawReg,
                    make: String(item?.make || item?.vehicle_make || '').trim(),
                    model: String(item?.model || item?.vehicle_model || '').trim(),
                    variant: String(item?.variant || item?.trim || '').trim(),
                    colour: String(item?.colour || item?.color || '').trim(),
                    vin: String(item?.vin || item?.chassis_no || '').trim()
                };

                const regDate = this._parseDate(item?.date_registartion || item?.date_registration || item?.registration_date);
                if (regDate) {
                    attrs.date_registartion = regDate; // matches SuiteCRM DB column spelling
                }

                byKey.set(normalized, { normalized, attrs });
            }
        }

        // Fallback if registration sits directly at the root of riskPayload
        if (byKey.size === 0 && (riskPayload?.vehicle_reg || riskPayload?.registration)) {
            const rawReg = String(riskPayload.vehicle_reg || riskPayload.registration).trim().toUpperCase();
            const normalized = rawReg.replace(/\s+/g, '');
            if (normalized && normalized !== 'UNKNOWN' && normalized !== 'N/A') {
                byKey.set(normalized, {
                    normalized,
                    attrs: {
                        name: rawReg,
                        registration_number: rawReg
                    }
                });
            }
        }

        return Array.from(byKey.values());
    }

    async _mapWithConcurrency(items, concurrency, fn) {
        let index = 0;
        const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
            while (index < items.length) {
                const current = index++;
                await fn(items[current], current);
            }
        });
        await Promise.all(workers);
    }

    _hasChanged(existingAttrs = {}, nextAttrs = {}, debugRef = '') {
        const decodeEntities = (str) => String(str ?? '')
            .replace(/&#0*39;|&apos;/g, "'")
            .replace(/&quot;/g, '"')
            .replace(/&amp;/g, '&')
            .trim();

        for (const [key, val] of Object.entries(nextAttrs)) {
            const nextVal = decodeEntities(val);
            const currVal = decodeEntities(existingAttrs[key]);

            // Compare numeric/currency values numerically ("120.000000" vs "120.00")
            if (nextVal !== '' && currVal !== '' && !isNaN(Number(nextVal)) && !isNaN(Number(currVal))) {
                if (Number(nextVal) === Number(currVal)) continue;
            }

            // Compare ISO date strings ("2025-05-27T00:00:00+00:00" vs "2025-05-27")
            if (/^\d{4}-\d{2}-\d{2}$/.test(nextVal) && currVal.startsWith(nextVal + 'T')) {
                continue;
            }

            if (nextVal !== currVal) {
                if (debugRef) {
                    console.log(`[Diff ${debugRef}] ${key}: "${currVal}" -> "${nextVal}"`);
                }
                return true;
            }
        }
        return false;
    }

    async _processPolicyStream(filePath, fromLine) {
        const stats = { totalRows: 0, policies: 0, created: 0, updated: 0, skipped: 0, oppsCreated: 0, oppsUpdated: 0, failed: 0 };
        const rows = [];

        console.log(`[StreamProcessor] Opening Policy CSV stream from line ${fromLine}...`);

        const parser = this._createUtf8Stream(filePath).pipe(
            parse({
                from_line: fromLine,
                columns: true,
                skip_empty_lines: true,
                relax_quotes: true,
                relax_column_count: true,
                trim: true
            })
        );

        const seenVersions = new Set();
        for await (const row of parser) {
            const rootRef = String(row['Root Policy Ref.'] || '').trim();
            const versionRef = String(row['Version Ref.'] || '').trim();

            if (!rootRef && !versionRef) continue;
            if (versionRef.toLowerCase() === 'version ref.' || rootRef.toLowerCase() === 'root policy ref.') continue;
            if (versionRef && seenVersions.has(versionRef)) continue;
            if (versionRef) seenVersions.add(versionRef);

            rows.push(row);
        }

        stats.totalRows = rows.length;
        if (rows.length === 0) return stats;

        // Group rows by Root Policy Ref. and sort chronologically for superseded_by chain
        const rootGroups = new Map();
        for (const row of rows) {
            const rootRef = String(row['Root Policy Ref.'] || '').trim();
            if (!rootRef) continue;
            if (!rootGroups.has(rootRef)) rootGroups.set(rootRef, []);
            rootGroups.get(rootRef).push(row);
        }
        stats.policies = rootGroups.size;

        const latestVersionByRoot = new Map();
        for (const [rootRef, groupRows] of rootGroups) {
            groupRows.sort((a, b) => {
                const dateA = this._parseDate(a['Policy Effective Date (TZ)']) || '0000-00-00';
                const dateB = this._parseDate(b['Policy Effective Date (TZ)']) || '0000-00-00';
                if (dateA !== dateB) return dateA.localeCompare(dateB);
                return Number(a['Version Ref.'] || 0) - Number(b['Version Ref.'] || 0);
            });

            const latestRow = groupRows[groupRows.length - 1];
            const latestVer = String(latestRow['Version Ref.'] || '').trim();
            if (latestVer) latestVersionByRoot.set(rootRef, latestVer);
        }

        // 1. Pre-load Contacts, Accounts, Links, visp_policy & Opportunities ONCE
        const t0 = Date.now();
        const [allContacts, allAccounts, policiesRes, allOpps] = await Promise.all([
            suitecrm.getAllContacts(),
            suitecrm.getAllAccounts(),
            suitecrm.getAllModuleRecords('visp_policy'),
            typeof suitecrm.getAllOpportunities === 'function'
                ? suitecrm.getAllOpportunities()
                : Promise.resolve([])
        ]);
        const allPolicies = Array.isArray(policiesRes) ? policiesRes : (policiesRes?.data || []);
        const contactToAccounts = await suitecrm.getContactAccountLinks(allAccounts, allContacts);

        const contactByRef = new Map();
        for (const c of allContacts) {
            const ref = String(c.attributes?.acturis_contact_ref_c || '').trim();
            if (ref) contactByRef.set(ref, c);
        }

        const policyByVersionRef = new Map();
        for (const p of allPolicies) {
            const vRef = String(p.attributes?.acturis_version_ref || '').trim();
            if (vRef) policyByVersionRef.set(vRef, p);
        }

        const oppByRootRef = new Map();
        for (const o of allOpps) {
            const ref = String(o.attributes?.acturis_version_ref_c || '').replace(/^OPP-/i, '').trim();
            if (ref) oppByRootRef.set(ref, o);
        }

        console.log(
            `[StreamProcessor] Pre-loaded ${allContacts.length} contacts, ${allAccounts.length} accounts, ${allPolicies.length} visp_policy & ${allOpps.length} opportunities in ${Date.now() - t0}ms (${stats.policies} root policies across ${stats.totalRows} rows)`
        );

        // 2. Pass 1: Upsert each visp_policy version AND ONE Opportunity per Root Policy Ref.
        await this._mapWithConcurrency(rows, 10, async (row) => {
            try {
                const rootPolicyRef = String(row['Root Policy Ref.'] || '').trim();
                const versionRef = String(row['Version Ref.'] || '').trim();
                const contactRef = String(row['Contact Ref.'] || '').trim();
                const insurerPolicyNo = String(row['Insurer Policy No.'] || '').trim();
                const productTarget = String(row['Product Target'] || 'Policy').trim();
                const productCode = this._mapProductCode(productTarget);
                const totalClientInvoice = this._cleanAmount(row['Total Client Invoice Amount']);
                const expiryDate = this._parseDate(row['Policy Expiry Date']);
                const policyStatus = String(row['Policy/Fee Status'] || '').trim();

                const contact = contactRef ? contactByRef.get(contactRef) : null;
                const contactId = contact?.id || null;
                const linkedAccounts = contactId ? contactToAccounts.get(contactId) : null;
                const accountId = contact?.attributes?.account_id || (linkedAccounts ? Array.from(linkedAccounts)[0] : null);

                // --- A. Upsert ONE Opportunity per Root Policy Ref. ---
                let oppId = null;
                if (rootPolicyRef) {
                    const isLatestRow = latestVersionByRoot.get(rootPolicyRef) === versionRef;
                    const existingOpp = oppByRootRef.get(rootPolicyRef);

                    if (existingOpp) {
                        oppId = existingOpp.id;
                        // Only let the latest version overwrite amount / date_closed / stage / product_c
                        if (isLatestRow) {
                            const oppPatch = {
                                acturis_version_ref_c: rootPolicyRef,
                                amount: totalClientInvoice,
                                date_closed: expiryDate,
                                sales_stage: policyStatus.toLowerCase() === 'live' ? 'Closed Won' : 'Closed Lost'
                            };
                            if (accountId) oppPatch.account_id = accountId;
                            if (productCode) oppPatch.product_c = productCode;

                            if (this._hasChanged(existingOpp.attributes, oppPatch, `OPP-${rootPolicyRef}`)) {
                                await suitecrm.updateRecord('Opportunities', oppId, oppPatch);
                                existingOpp.attributes = { ...existingOpp.attributes, ...oppPatch };
                                stats.oppsUpdated++;
                            }
                        }
                    } else if (isLatestRow) {
                        const safeProduct = productTarget.replace(/&/g, 'and');
                        const oppAttrs = {
                            name: `${safeProduct} - ${insurerPolicyNo || rootPolicyRef}`.slice(0, 50),
                            acturis_version_ref_c: rootPolicyRef,
                            amount: totalClientInvoice,
                            date_closed: expiryDate,
                            sales_stage: policyStatus.toLowerCase() === 'live' ? 'Closed Won' : 'Closed Lost'
                        };
                        if (accountId) oppAttrs.account_id = accountId;
                        if (productCode) oppAttrs.product_c = productCode;

                        const oppRels = {};
                        if (contactId) oppRels.contacts = { data: { type: 'Contacts', id: contactId } };
                        if (accountId) oppRels.accounts = { data: { type: 'Accounts', id: accountId } };

                        const createdOpp = await suitecrm.createRecord(
                            'Opportunities',
                            oppAttrs,
                            Object.keys(oppRels).length > 0 ? oppRels : null
                        );
                        oppId = createdOpp?.data?.id || null;
                        if (oppId) {
                            oppByRootRef.set(rootPolicyRef, { id: oppId, attributes: { ...oppAttrs } });
                            stats.oppsCreated++;
                        }
                    }
                }

                // --- B. Upsert visp_policy (never touching risk_detail) ---
                const policyAttrs = {
                    name: `${productTarget} - ${insurerPolicyNo || rootPolicyRef} (v${versionRef})`,
                    source_system: 'Acturis',
                    acturis_root_policy_ref: rootPolicyRef,
                    acturis_version_ref: versionRef,
                    insurer_policy_no: insurerPolicyNo,
                    cover_note_no: String(row['Cover Note No.'] || '').trim(),
                    product_target: productTarget,
                    primary_insurer: String(row['Primary Insurer'] || '').trim(),
                    business_event: String(row['Business Event'] || '').trim(),
                    policy_status: policyStatus,
                    account_exec: String(row['Policy Account Exec'] || '').trim(),
                    inception_date: this._parseDate(row['Policy Inception Date (TZ)']),
                    effective_date: this._parseDate(row['Policy Effective Date (TZ)']),
                    expiry_date: expiryDate,
                    cancellation_date: this._parseDate(row['Cancellation Date']),
                    gwp: this._cleanAmount(row['Discounted Premium']),
                    ipt_amount: this._cleanAmount(row['IPT Amount']),
                    admin_fee: this._cleanAmount(row['Admin Fee']),
                    insurer_fee: this._cleanAmount(row['Insurer Fee']),
                    commission_income: this._cleanAmount(row['Commission Income']),
                    retained_income: this._cleanAmount(row['Retained Income']),
                    total_client_invoice: totalClientInvoice,
                    total_client_outstanding: this._cleanAmount(row['Total Client Outstanding'])
                };
                if (accountId) {
                    policyAttrs.visp_policy_accountsaccounts_ida = accountId;
                }

                const existingPolicy = versionRef ? policyByVersionRef.get(versionRef) : null;

                if (existingPolicy) {
                    if (!this._hasChanged(existingPolicy.attributes, policyAttrs, versionRef)) {
                        stats.skipped++;
                        return;
                    }

                    await suitecrm.updateRecord('visp_policy', existingPolicy.id, policyAttrs);
                    existingPolicy.attributes = { ...existingPolicy.attributes, ...policyAttrs };

                    if (contactId) {
                        await suitecrm.linkRelationship('visp_policy', existingPolicy.id, 'visp_policy_contacts', contactId);
                    }
                    if (accountId) {
                        await suitecrm.linkRelationship('visp_policy', existingPolicy.id, 'visp_policy_accounts', accountId);
                    }
                    if (oppId) {
                        await suitecrm.linkRelationship('visp_policy', existingPolicy.id, 'visp_policy_opportunities', oppId);
                    }

                    stats.updated++;
                    console.log(`[StreamProcessor] 🔄 Updated visp_policy: ${versionRef} (Root: ${rootPolicyRef})`);
                } else {
                    const relationships = {};
                    if (contactId) {
                        relationships.visp_policy_contacts = { data: { type: 'Contacts', id: contactId } };
                    }
                    if (accountId) {
                        relationships.visp_policy_accounts = { data: { type: 'Accounts', id: accountId } };
                    }
                    if (oppId) {
                        relationships.visp_policy_opportunities = { data: { type: 'Opportunities', id: oppId } };
                    }

                    const createdRes = await suitecrm.createRecord(
                        'visp_policy',
                        policyAttrs,
                        Object.keys(relationships).length > 0 ? relationships : null
                    );
                    const newId = createdRes?.data?.id;

                    if (newId && versionRef) {
                        policyByVersionRef.set(versionRef, { id: newId, attributes: { ...policyAttrs } });
                    }

                    stats.created++;
                    console.log(`[StreamProcessor] ✨ Created visp_policy: ${versionRef} (Root: ${rootPolicyRef})`);
                }
            } catch (err) {
                stats.failed++;
                console.error(`[StreamProcessor] ⚠️ Policy Row Error (Version ${row['Version Ref.']}): ${err.message}`);
            }
        });

        // 3. Pass 2: Link superseded_by (visp_policy_id_c) UUID chain & is_latest flag
        const chainUpdates = [];
        for (const [, groupRows] of rootGroups) {
            for (let i = 0; i < groupRows.length; i++) {
                const currRef = String(groupRows[i]['Version Ref.'] || '').trim();
                const nextRef = i < groupRows.length - 1
                    ? String(groupRows[i + 1]['Version Ref.'] || '').trim()
                    : null;

                const currRec = policyByVersionRef.get(currRef);
                const nextRec = nextRef ? policyByVersionRef.get(nextRef) : null;
                if (!currRec) continue;

                const desiredSupersededBy = nextRec?.id || '';
                const desiredIsLatest = nextRec ? '0' : '1';

                const currSupersededBy = String(currRec.attributes?.visp_policy_id_c || '').trim();
                const rawIsLatest = currRec.attributes?.is_latest;
                const currIsLatest = (rawIsLatest === true || rawIsLatest === 1 || String(rawIsLatest) === '1') ? '1' : '0';

                if (currSupersededBy !== desiredSupersededBy || currIsLatest !== desiredIsLatest) {
                    chainUpdates.push({
                        rec: currRec,
                        patch: {
                            visp_policy_id_c: desiredSupersededBy,
                            is_latest: desiredIsLatest
                        }
                    });
                }
            }
        }

        if (chainUpdates.length > 0) {
            await this._mapWithConcurrency(chainUpdates, 10, async ({ rec, patch }) => {
                await suitecrm.updateRecord('visp_policy', rec.id, patch);
                rec.attributes = { ...rec.attributes, ...patch };
            });
            console.log(`[StreamProcessor] 🔗 Linked superseded_by chain on ${chainUpdates.length} visp_policy record(s)`);
        }

        return stats;
    }

    /**
     * Risk CSV upserts visp_policy.risk_detail (JSON payload), upserts visp_vehicle records,
     * links vehicles to Contacts, visp_policy, and Opportunities,
     * and renames the linked Opportunity to the first vehicle registration (plus " + X").
     * Creates a minimal stub visp_policy if the risk file arrives before the policy file.
     */
    async _processRiskStream(filePath, fromLine) {
        const stats = {
            totalRows: 0,
            versions: 0,
            created: 0,
            updated: 0,
            skipped: 0,
            vehiclesCreated: 0,
            vehiclesUpdated: 0,
            failed: 0
        };
        const riskGroups = new Map(); // versionRef -> rows[]

        console.log(`[StreamProcessor] Opening Risk CSV stream from line ${fromLine}...`);

        const parser = this._createUtf8Stream(filePath).pipe(
            parse({
                from_line: fromLine,
                columns: true,
                skip_empty_lines: true,
                relax_quotes: true,
                relax_column_count: true,
                trim: true
            })
        );

        for await (const row of parser) {
            stats.totalRows++;
            const rowVersion = String(row['Version Ref.'] || '').trim();
            if (!rowVersion) continue;

            if (!riskGroups.has(rowVersion)) {
                riskGroups.set(rowVersion, []);
            }
            riskGroups.get(rowVersion).push(row);
        }

        const groups = Array.from(riskGroups.entries());
        stats.versions = groups.length;
        if (groups.length === 0) return stats;

        // Pre-load existing visp_policy, Opportunities, visp_vehicle & Contacts ONCE
        const t0 = Date.now();
        const [policiesRes, allOpps, vehiclesRes, allContacts] = await Promise.all([
            suitecrm.getAllModuleRecords('visp_policy'),
            typeof suitecrm.getAllOpportunities === 'function'
                ? suitecrm.getAllOpportunities()
                : Promise.resolve([]),
            suitecrm.getAllModuleRecords('visp_vehicle'),
            suitecrm.getAllContacts()
        ]);
        const allPolicies = Array.isArray(policiesRes) ? policiesRes : (policiesRes?.data || []);
        const allVehicles = Array.isArray(vehiclesRes) ? vehiclesRes : (vehiclesRes?.data || []);

        const policyByVersionRef = new Map();
        for (const p of allPolicies) {
            const vRef = String(p.attributes?.acturis_version_ref || '').trim();
            if (vRef) policyByVersionRef.set(vRef, p);
        }

        const oppByRootRef = new Map();
        for (const o of allOpps) {
            const ref = String(o.attributes?.acturis_version_ref_c || '').replace(/^OPP-/i, '').trim();
            if (ref) oppByRootRef.set(ref, o);
        }

        const vehicleByNormReg = new Map();
        for (const v of allVehicles) {
            const norm = String(v.attributes?.registration_number || v.attributes?.name || '')
                .replace(/\s+/g, '')
                .toUpperCase();
            if (norm) vehicleByNormReg.set(norm, v);
        }

        const contactByRef = new Map();
        for (const c of allContacts) {
            const ref = String(c.attributes?.acturis_contact_ref_c || '').trim();
            if (ref) contactByRef.set(ref, c);
        }

        console.log(
            `[StreamProcessor] Pre-loaded ${allPolicies.length} visp_policy, ${allOpps.length} opportunities, ${allVehicles.length} visp_vehicle & ${allContacts.length} contacts in ${Date.now() - t0}ms (${groups.length} risk versions)`
        );

        await this._mapWithConcurrency(groups, 10, async ([versionRef, rows]) => {
            try {
                const riskPayload = this.riskMapper.assembleOpportunity(versionRef, rows);
                const riskJson = JSON.stringify(riskPayload);
                const existing = policyByVersionRef.get(versionRef);

                if (existing) {
                    const patch = { risk_detail: riskJson };
                    if (!this._hasChanged(existing.attributes, patch)) {
                        console.log(`[StreamProcessor] ⏭️ Skipped visp_policy: v${versionRef} (risk_detail unchanged)`);
                        stats.skipped++;
                    } else {
                        await suitecrm.updateRecord('visp_policy', existing.id, patch);
                        existing.attributes = { ...existing.attributes, ...patch };
                        stats.updated++;
                        console.log(`[StreamProcessor] 🔄 Updated risk_detail on visp_policy: v${versionRef}`);
                    }
                } else {
                    const stubAttrs = {
                        name: `Acturis Risk Stub (v${versionRef})`,
                        source_system: 'Acturis',
                        acturis_version_ref: versionRef,
                        risk_detail: riskJson
                    };

                    const createdRes = await suitecrm.createRecord('visp_policy', stubAttrs);
                    const newId = createdRes?.data?.id;
                    if (newId) {
                        policyByVersionRef.set(versionRef, { id: newId, attributes: { ...stubAttrs } });
                    }
                    stats.created++;
                    console.log(`[StreamProcessor] ✨ Created stub visp_policy with risk_detail: v${versionRef}`);
                }

                // Resolve Contact & Opportunity for linking vehicles
                const contactRef = String(riskPayload?.client?.contact_ref || '').trim();
                const contact = contactRef ? contactByRef.get(contactRef) : null;
                const rootRef = String(existing?.attributes?.acturis_root_policy_ref || '').trim();
                const linkedOpp = rootRef ? oppByRootRef.get(rootRef) : null;

                // Upsert visp_vehicle records extracted from riskPayload
                const vehicles = this._extractVehicles(riskPayload);
                for (const { normalized, attrs } of vehicles) {
                    const existingVeh = vehicleByNormReg.get(normalized);
                    let vehId = existingVeh?.id || null;

                    if (existingVeh) {
                        if (this._hasChanged(existingVeh.attributes, attrs)) {
                            await suitecrm.updateRecord('visp_vehicle', vehId, attrs);
                            existingVeh.attributes = { ...existingVeh.attributes, ...attrs };
                            stats.vehiclesUpdated++;
                            console.log(`[StreamProcessor] 🔄 Updated visp_vehicle: ${attrs.registration_number}`);
                        }
                    } else {
                        const createdVeh = await suitecrm.createRecord('visp_vehicle', attrs);
                        vehId = createdVeh?.data?.id || null;
                        if (vehId) {
                            vehicleByNormReg.set(normalized, { id: vehId, attributes: { ...attrs } });
                            stats.vehiclesCreated++;
                            console.log(`[StreamProcessor] 🚘 Created visp_vehicle: ${attrs.registration_number}`);
                        }
                    }

                    if (vehId) {
                        // Link Vehicle <-> Contact (existing DB table: visp_vehicle_contacts_c)
                        if (contact?.id) {
                            await suitecrm.linkRelationship('visp_vehicle', vehId, 'visp_vehicle_contacts', contact.id);
                        }
                        if (existing?.id) {
                            await suitecrm.linkRelationship('visp_policy', existing.id, 'visp_policy_visp_vehicle', vehId);
                        }
                        if (linkedOpp?.id) {
                            await suitecrm.linkRelationship('visp_vehicle', vehId, 'visp_vehicle_opportunities', linkedOpp.id);
                        }
                    }
                }

                // Rename linked Opportunity for motor policies (e.g. "AB12 CDE" or "AB12 CDE + 2")
                if (existing && linkedOpp && vehicles.length > 0) {
                    const rawIsLatest = existing.attributes?.is_latest;
                    const isLatest = (rawIsLatest === true || rawIsLatest === 1 || String(rawIsLatest) === '1');

                    if (isLatest) {
                        const regs = vehicles.map((v) => v.attrs.name);
                        const oppName = regs.length > 1
                            ? `${regs[0]} + ${regs.length - 1}`
                            : regs[0];
                        const oppPatch = {
                            name: oppName.slice(0, 50),
                            description: `Vehicles: ${regs.join(', ')}`
                        };
                        if (this._hasChanged(linkedOpp.attributes, oppPatch)) {
                            await suitecrm.updateRecord('Opportunities', linkedOpp.id, oppPatch);
                            linkedOpp.attributes = { ...linkedOpp.attributes, ...oppPatch };
                            console.log(`[StreamProcessor] 🚗 Renamed Opportunity (${rootRef}) -> "${oppPatch.name}"`);
                        }
                    }
                }
            } catch (err) {
                stats.failed++;
                console.error(`[StreamProcessor] ⚠️ Risk Row Error (Version ${versionRef}): ${err.message}`);
            }
        });

        return stats;
    }

    async _processClientStream(filePath, fromLine) {
        const stats = { totalRows: 0, created: 0, updated: 0, skipped: 0, failed: 0 };
        const rows = [];

        const parser = this._createUtf8Stream(filePath).pipe(
            parse({
                from_line: fromLine,
                columns: true,
                skip_empty_lines: true,
                relax_quotes: true,
                relax_column_count: true,
                trim: true
            })
        );

        for await (const row of parser) {
            rows.push(row);
        }
        stats.totalRows = rows.length;
        if (rows.length === 0) return stats;

        const t0 = Date.now();
        const [allAccounts, allContacts] = await Promise.all([
            suitecrm.getAllAccounts(),
            suitecrm.getAllContacts()
        ]);
        const contactToAccounts = await suitecrm.getContactAccountLinks(allAccounts, allContacts);

        const accountByName = new Map();
        for (const acc of allAccounts) {
            const nameKey = String(acc.attributes?.name || '').trim().toLowerCase();
            if (nameKey) accountByName.set(nameKey, acc);
        }

        const contactByRef = new Map();
        const contactByEmail = new Map();
        const contactByName = new Map();
        for (const c of allContacts) {
            const attrs = c.attributes || {};
            const ref = String(attrs.acturis_contact_ref_c || '').trim();
            const email = String(attrs.email1 || '').trim().toLowerCase();
            const fullName = `${attrs.first_name || ''} ${attrs.last_name || ''}`.trim().toLowerCase();
            if (ref) contactByRef.set(ref, c);
            if (email) contactByEmail.set(email, c);
            if (fullName) contactByName.set(fullName, c);
        }

        const inFlightAccounts = new Map();
        const resolveAccount = async (accountSpec) => {
            if (!accountSpec?.name) return null;
            const key = accountSpec.name.trim().toLowerCase();
            if (accountByName.has(key)) return accountByName.get(key).id;
            if (inFlightAccounts.has(key)) return inFlightAccounts.get(key);

            const promise = suitecrm.findOrCreateAccount(accountSpec.name, accountSpec.attributes)
                .then((id) => {
                    if (id) {
                        accountByName.set(key, { id, attributes: { name: accountSpec.name, ...accountSpec.attributes } });
                    }
                    return id;
                })
                .finally(() => inFlightAccounts.delete(key));

            inFlightAccounts.set(key, promise);
            return promise;
        };

        console.log(`[StreamProcessor] Pre-loaded ${allAccounts.length} accounts & ${allContacts.length} contacts in ${Date.now() - t0}ms`);

        await this._mapWithConcurrency(rows, 10, async (row) => {
            try {
                const mapped = this.clientMapper.map(row);
                const { contactRef, email, personalAccount, businessAccount, attributes } = mapped;

                if (!contactRef && !attributes.last_name) {
                    stats.skipped++;
                    return;
                }

                const personalAccountId = await resolveAccount(personalAccount);
                if (personalAccountId) {
                    attributes.account_id = personalAccountId;
                }
                const businessAccountId = await resolveAccount(businessAccount);

                const emailKey = String(email || '').trim().toLowerCase();
                const nameKey = `${attributes.first_name || ''} ${attributes.last_name || ''}`.trim().toLowerCase();

                const byRef = contactRef ? contactByRef.get(contactRef) : null;
                const byEmail = !byRef && emailKey ? contactByEmail.get(emailKey) : null;
                const byName = !byRef && !byEmail && nameKey ? contactByName.get(nameKey) : null;

                const candidate = byEmail || byName;
                const candidateRef = String(candidate?.attributes?.acturis_contact_ref_c || '').trim();
                const existingContact = byRef || (candidate && (!candidateRef || candidateRef === contactRef) ? candidate : null);

                if (existingContact) {
                    const existingLinks = contactToAccounts.get(existingContact.id) || new Set();
                    const compareAttrs = { ...attributes };

                    if (personalAccountId && existingLinks.has(personalAccountId)) {
                        delete compareAttrs.account_id;
                    }

                    const needsUpdate = this._hasChanged(existingContact.attributes, compareAttrs);
                    const needsAccountLink = personalAccountId && !existingLinks.has(personalAccountId);
                    const needsBusinessLink = businessAccountId && !existingLinks.has(businessAccountId);

                    if (!needsUpdate && !needsAccountLink && !needsBusinessLink) {
                        stats.skipped++;
                        return;
                    }

                    if (needsUpdate) {
                        await suitecrm.updateRecord('Contacts', existingContact.id, attributes);
                        existingContact.attributes = { ...existingContact.attributes, ...attributes };
                    }
                    if (needsAccountLink) {
                        await suitecrm.linkRelationship('Contacts', existingContact.id, 'accounts', personalAccountId);
                        existingLinks.add(personalAccountId);
                    }
                    if (needsBusinessLink) {
                        await suitecrm.linkRelationship('Contacts', existingContact.id, 'accounts', businessAccountId);
                        existingLinks.add(businessAccountId);
                    }
                    contactToAccounts.set(existingContact.id, existingLinks);

                    stats.updated++;
                    console.log(`[StreamProcessor] 🔄 Updated Contact: ${attributes.first_name} ${attributes.last_name} [Ref: ${contactRef}]${businessAccount ? ` + Business: ${businessAccount.name}` : ''}`);
                } else {
                    const rels = personalAccountId
                        ? { accounts: { data: { type: 'Accounts', id: personalAccountId } } }
                        : null;

                    const createdContact = await suitecrm.createRecord('Contacts', attributes, rels);
                    const newContactId = createdContact?.data?.id;

                    if (newContactId) {
                        const createdObj = { id: newContactId, attributes: { ...attributes } };
                        if (contactRef) contactByRef.set(contactRef, createdObj);
                        if (emailKey) contactByEmail.set(emailKey, createdObj);
                        if (nameKey) contactByName.set(nameKey, createdObj);

                        if (businessAccountId) {
                            await suitecrm.linkRelationship('Contacts', newContactId, 'accounts', businessAccountId);
                        }
                    }

                    stats.created++;
                    console.log(`[StreamProcessor] ✨ Created Contact: ${attributes.first_name} ${attributes.last_name} [Ref: ${contactRef}] -> Personal: ${personalAccount.name}${businessAccount ? ` | Business: ${businessAccount.name}` : ''}`);
                }
            } catch (err) {
                stats.failed++;
                console.error(`[StreamProcessor] ⚠️ Client Row Error (Ref ${row['Contact Ref.']}): ${err.message}`);
            }
        });

        return stats;
    }
}

module.exports = new ActurisStreamProcessor();