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
            // Strip UTF-16LE BOM and decode as utf16le
            text = buffer.subarray(2).toString('utf16le');
        } else if (buffer.length >= 3 && buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf) {
            // Strip UTF-8 BOM
            text = buffer.subarray(3).toString('utf8');
        } else {
            text = buffer.toString('utf8');
        }

        // Normalize Windows CRLF to standard LF
        text = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
        return Readable.from([text]);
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

            // Dynamically locate the CSV header row containing "Contact Ref."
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
        if (firstLower.includes('risk') || headerLower.includes('product target') || headerLower.includes('version ref.')) {
            reportType = 'risk';
        }

        console.log(`[StreamProcessor] File: ${filePath}`);
        console.log(`[StreamProcessor] Detected Report Type: ${reportType.toUpperCase()} (Headers on line ${headerLineNumber})`);
        return { reportType, fromLine: headerLineNumber };
    }

    async processFile(filePath) {
        const { reportType, fromLine } = await this.inspectFile(filePath);

        if (reportType === 'risk') {
            return await this._processRiskStream(filePath, fromLine);
        } else {
            return await this._processClientStream(filePath, fromLine);
        }
    }

async _processRiskStream(filePath, fromLine) {
        const stats = { totalRows: 0, opportunities: 0, created: 0, updated: 0, skipped: 0, failed: 0 };
        const oppGroups = new Map(); // versionRef -> rows[]

        console.log(`[StreamProcessor] Opening CSV read stream from line ${fromLine}...`);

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
            const rowVersion = (row['Version Ref.'] || '').trim();
            if (!rowVersion) continue;

            if (!oppGroups.has(rowVersion)) {
                oppGroups.set(rowVersion, []);
            }
            oppGroups.get(rowVersion).push(row);
        }

        const groups = Array.from(oppGroups.entries());
        stats.opportunities = groups.length;
        if (groups.length === 0) return stats;

        // 1. Pre-load Accounts, Contacts, Links & Opportunities ONCE in parallel
        const t0 = Date.now();
        const [allAccounts, allContacts, allOpps] = await Promise.all([
            suitecrm.getAllAccounts(),
            suitecrm.getAllContacts(),
            typeof suitecrm.getAllOpportunities === 'function'
                ? suitecrm.getAllOpportunities()
                : Promise.resolve([])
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

        const oppByRef = new Map();
        for (const o of allOpps) {
            const attrs = o.attributes || {};
            const oppRef = String(attrs.acturis_version_ref_c || '').replace(/^OPP-/i, '').trim();
            if (oppRef) oppByRef.set(oppRef, o);
        }
        const inFlightAccounts = new Map();
        const resolveAccount = async (name, attrs) => {
            if (!name) return null;
            const key = name.trim().toLowerCase();
            if (accountByName.has(key)) return accountByName.get(key).id;
            if (inFlightAccounts.has(key)) return inFlightAccounts.get(key);

            const promise = suitecrm.findOrCreateAccount(name, attrs)
                .then((id) => {
                    if (id) {
                        accountByName.set(key, { id, attributes: { name, ...attrs } });
                    }
                    return id;
                })
                .finally(() => inFlightAccounts.delete(key));

            inFlightAccounts.set(key, promise);
            return promise;
        };

        const context = {
            resolveAccount,
            contactByRef,
            contactByEmail,
            contactByName,
            contactToAccounts,
            oppByRef,
            hasAllOpps: typeof suitecrm.getAllOpportunities === 'function'
        };

        console.log(
            `[StreamProcessor] Pre-loaded ${allAccounts.length} accounts, ${allContacts.length} contacts & ${allOpps.length} opportunities in ${Date.now() - t0}ms`
        );

        // 2. Process assembled opportunities with bounded concurrency (10 workers)
        await this._mapWithConcurrency(groups, 10, async ([versionRef, rows]) => {
            await this._handleOpportunity(versionRef, rows, stats, context);
        });

        return stats;
    }

    async _handleOpportunity(versionRef, rows, stats, ctx) {
        try {
            const opp = this.riskMapper.assembleOpportunity(versionRef, rows);
            const oppAttributes = this.riskMapper.mapOpportunityAttributes(opp);

            // 1. Resolve or Create Contact & Account(s) from memory
            const { contactId, accountId } = await this._resolveClientAndAccount(opp, ctx);
            if (accountId) {
                oppAttributes.account_id = accountId;
            }

            // 2. Lookup existing Opportunity from memory (fallback to API only if getAllOpportunities wasn't present)
            const oppRefKey = String(opp.opportunity_id || versionRef || '').replace(/^OPP-/i, '').trim();
            let existingOpp = oppRefKey ? ctx.oppByRef.get(oppRefKey) : null;
            let existingOppId = existingOpp?.id || null;

            if (!existingOppId && !ctx.hasAllOpps) {
                existingOppId = await suitecrm.findOpportunityByRef(opp.opportunity_id);
            }

            if (existingOppId) {
                const needsUpdate = existingOpp
                    ? this._hasChanged(existingOpp.attributes, oppAttributes, oppRefKey)
                    : true;

                if (!needsUpdate) {
                    stats.skipped++;
                    return;
                }

                await suitecrm.updateRecord('Opportunities', existingOppId, oppAttributes);
                if (existingOpp) {
                    existingOpp.attributes = { ...existingOpp.attributes, ...oppAttributes };
                }

                if (contactId) {
                    await suitecrm.linkRelationship('Opportunities', existingOppId, 'contacts', contactId);
                }
                if (accountId) {
                    await suitecrm.linkRelationship('Opportunities', existingOppId, 'accounts', accountId);
                }

                stats.updated++;
                console.log(`[StreamProcessor] 🔄 Updated SuiteCRM Opportunity: OPP-${versionRef} (${existingOppId})`);
            } else {
                const relationships = {};
                if (contactId) {
                    relationships.contacts = { data: { type: 'Contacts', id: contactId } };
                }
                if (accountId) {
                    relationships.accounts = { data: { type: 'Accounts', id: accountId } };
                }

                const createdRes = await suitecrm.createRecord('Opportunities', oppAttributes, relationships);
                const newOppId = createdRes?.data?.id;

                if (newOppId && oppRefKey) {
                    ctx.oppByRef.set(oppRefKey, { id: newOppId, attributes: { ...oppAttributes } });
                }

                stats.created++;
                console.log(`[StreamProcessor] ✨ Created SuiteCRM Opportunity: OPP-${versionRef} (${newOppId || 'OK'})`);
            }
        } catch (err) {
            stats.failed++;
            console.error(`[StreamProcessor] ⚠️ Error on OPP-${versionRef}: ${err.message}`);
        }
    }

    async _resolveClientAndAccount(opp, ctx) {
        const client = opp.client || {};
        const addr = opp.correspondence_address || {};
        const firstName = client.first_name || '';
        const lastName = client.surname || client.contact_name || '';
        const contactRef = String(client.contact_ref || '').trim();
        const emailKey = String(client.email || '').trim().toLowerCase();
        const nameKey = `${firstName} ${lastName}`.trim().toLowerCase();

        if (!firstName && !lastName && !contactRef) {
            return { contactId: null, accountId: null };
        }

        const addressFields = {
            billing_address_street: [addr['Address Line 1'], addr['Address Line 2'], addr['Address Line 3']].filter(Boolean).join(', '),
            billing_address_city: addr['City'] || '',
            billing_address_state: addr['County'] || '',
            billing_address_postalcode: addr['Postcode'] || '',
            billing_address_country: addr['Country'] || 'UK'
        };

        // 1. Resolve or create Personal Client Account (Private Client)
        const personFullName = `${firstName} ${lastName}`.trim() || `Acturis Client ${contactRef}`;
        const personalAccountId = await ctx.resolveAccount(personFullName, {
            account_type: 'Private Client',
            ...addressFields
        });

        // 2. If Commercial Client, also resolve or create Business Account (Customer)
        const isCommercial = (client.client_type || '').toLowerCase().includes('commercial');
        let businessAccountId = null;
        if (isCommercial && client.contact_name) {
            businessAccountId = await ctx.resolveAccount(client.contact_name, {
                account_type: 'Customer',
                ...addressFields
            });
        }

        // 3. Lookup existing Contact from memory (strictly guarding against overwriting a different Acturis Ref)
        const byRef = contactRef ? ctx.contactByRef.get(contactRef) : null;
        const byEmail = !byRef && emailKey ? ctx.contactByEmail.get(emailKey) : null;
        const byName = !byRef && !byEmail && nameKey ? ctx.contactByName.get(nameKey) : null;

        const candidate = byEmail || byName;
        const candidateRef = String(candidate?.attributes?.acturis_contact_ref_c || '').trim();
        const existingContact = byRef || (candidate && (!candidateRef || candidateRef === contactRef) ? candidate : null);

        let contactId = existingContact?.id || null;

        if (!existingContact) {
            const contactAttrs = {
                salutation: client.title || '',
                first_name: firstName,
                last_name: lastName || 'Unknown',
                email1: client.email || '',
                phone_work: client.phone || '',
                phone_mobile: client.mobile || '',
                primary_address_street: addressFields.billing_address_street,
                primary_address_city: addressFields.billing_address_city,
                primary_address_state: addressFields.billing_address_state,
                primary_address_postalcode: addressFields.billing_address_postalcode,
                primary_address_country: addressFields.billing_address_country,
                lead_source: 'Acturis Import',
                acturis_contact_ref_c: contactRef,
                sync_status_c: 'Synced'
            };

            if (personalAccountId) {
                contactAttrs.account_id = personalAccountId;
            }

            const rels = personalAccountId
                ? { accounts: { data: { type: 'Accounts', id: personalAccountId } } }
                : null;

            const createdContact = await suitecrm.createRecord('Contacts', contactAttrs, rels);
            contactId = createdContact?.data?.id || null;

            if (contactId) {
                const createdObj = { id: contactId, attributes: { ...contactAttrs } };
                if (contactRef) ctx.contactByRef.set(contactRef, createdObj);
                if (emailKey) ctx.contactByEmail.set(emailKey, createdObj);
                if (nameKey) ctx.contactByName.set(nameKey, createdObj);

                const links = new Set();
                if (personalAccountId) links.add(personalAccountId);
                if (businessAccountId) {
                    await suitecrm.linkRelationship('Contacts', contactId, 'accounts', businessAccountId);
                    links.add(businessAccountId);
                }
                ctx.contactToAccounts.set(contactId, links);
            }

            console.log(`[StreamProcessor] 👤 Created Contact: ${firstName} ${lastName} (${contactId}) [Ref: ${contactRef || 'N/A'}]`);
        } else {
            const existingLinks = ctx.contactToAccounts.get(contactId) || new Set();
            const patchAttrs = {};
            if (contactRef && String(existingContact.attributes?.acturis_contact_ref_c || '').trim() !== contactRef) {
                patchAttrs.acturis_contact_ref_c = contactRef;
            }
            if (personalAccountId && !existingLinks.has(personalAccountId)) {
                patchAttrs.account_id = personalAccountId;
            }

            if (Object.keys(patchAttrs).length > 0) {
                await suitecrm.updateRecord('Contacts', contactId, patchAttrs);
                existingContact.attributes = { ...existingContact.attributes, ...patchAttrs };
            }
            if (personalAccountId && !existingLinks.has(personalAccountId)) {
                await suitecrm.linkRelationship('Contacts', contactId, 'accounts', personalAccountId);
                existingLinks.add(personalAccountId);
            }
            if (businessAccountId && !existingLinks.has(businessAccountId)) {
                await suitecrm.linkRelationship('Contacts', contactId, 'accounts', businessAccountId);
                existingLinks.add(businessAccountId);
            }
            ctx.contactToAccounts.set(contactId, existingLinks);
        }

        return {
            contactId,
            accountId: businessAccountId || personalAccountId
        };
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
            if (nextVal !== currVal) {
                if (debugRef) {
                    console.log(`[Diff ${debugRef}] ${key}: "${currVal}" -> "${nextVal}"`);
                }
                return true;
            }
        }
        return false;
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

        // 1. Pre-load Accounts & Contacts ONCE into in-memory Maps
// 1. Pre-load Accounts, Contacts, AND existing Account-Contact links ONCE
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

        // Prevent duplicate concurrent Account creation for the same name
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

        // 2. Process rows with bounded concurrency (10 parallel workers)
        await this._mapWithConcurrency(rows, 10, async (row) => {
            try {
                const mapped = this.clientMapper.map(row);
                const { contactRef, email, personalAccount, businessAccount, attributes } = mapped;

                if (!contactRef && !attributes.last_name) {
                    stats.skipped++;
                    return;
                }

                // Resolve accounts from memory (only hits SuiteCRM if brand new)
                const personalAccountId = await resolveAccount(personalAccount);
                if (personalAccountId) {
                    attributes.account_id = personalAccountId;
                }
                const businessAccountId = await resolveAccount(businessAccount);

                // Lookup existing Contact from memory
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

                    // If already linked to the personal account, don't ping-pong account_id
                    // when SuiteCRM points account_id at the linked business account.
                    if (personalAccountId && existingLinks.has(personalAccountId)) {
                        delete compareAttrs.account_id;
                    }

                    const needsUpdate = this._hasChanged(existingContact.attributes, compareAttrs, contactRef);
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