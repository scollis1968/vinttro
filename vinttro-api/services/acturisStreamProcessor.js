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
        const stats = { totalRows: 0, opportunities: 0, created: 0, updated: 0, failed: 0 };
        let currentVersionRef = null;
        let currentRows = [];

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

            if (currentVersionRef && rowVersion !== currentVersionRef) {
                console.log(`[StreamProcessor] Assembled Opportunity OPP-${currentVersionRef} (${currentRows.length} rows). Processing...`);
                await this._handleOpportunity(currentVersionRef, currentRows, stats);
                currentRows = [];
            }

            currentVersionRef = rowVersion;
            currentRows.push(row);
        }

        // Flush last opportunity
        if (currentVersionRef && currentRows.length > 0) {
            console.log(`[StreamProcessor] Assembled final Opportunity OPP-${currentVersionRef} (${currentRows.length} rows). Processing...`);
            await this._handleOpportunity(currentVersionRef, currentRows, stats);
        }

        return stats;
    }

    async _handleOpportunity(versionRef, rows, stats) {
        stats.opportunities++;
        try {
            const opp = this.riskMapper.assembleOpportunity(versionRef, rows);
            const oppAttributes = this.riskMapper.mapOpportunityAttributes(opp);

            console.log(`[StreamProcessor] -> Proposer: ${opp.client.first_name} ${opp.client.surname} (Ref: ${opp.client.contact_ref || 'N/A'}) | Vehicles: ${opp.vehicles.length} | Drivers: ${opp.drivers.length}`);

            // 1. Resolve or Create Contact & Account(s)
            const { contactId, accountId } = await this._resolveClientAndAccount(opp);

            if (accountId) {
                oppAttributes.account_id = accountId;
            }

            // 2. Check if Opportunity already exists
            const existingOppId = await suitecrm.findOpportunityByRef(opp.opportunity_id);

            if (existingOppId) {
                await suitecrm.updateRecord('Opportunities', existingOppId, oppAttributes);
                stats.updated++;
                console.log(`[StreamProcessor] 🔄 Updated SuiteCRM Opportunity: OPP-${versionRef} (${existingOppId})`);

                if (contactId) {
                    await suitecrm.linkRelationship('Opportunities', existingOppId, 'contacts', contactId);
                }
                if (accountId) {
                    await suitecrm.linkRelationship('Opportunities', existingOppId, 'accounts', accountId);
                }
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
                stats.created++;
                console.log(`[StreamProcessor] ✨ Created SuiteCRM Opportunity: OPP-${versionRef} (${newOppId || 'OK'})`);
            }
        } catch (err) {
            stats.failed++;
            console.error(`[StreamProcessor] ⚠️ Error on OPP-${versionRef}: ${err.message}`);
        }
    }

    async _resolveClientAndAccount(opp) {
        const client = opp.client || {};
        const addr = opp.correspondence_address || {};
        const firstName = client.first_name || '';
        const lastName = client.surname || client.contact_name || '';

        if (!firstName && !lastName && !client.contact_ref) {
            return { contactId: null, accountId: null };
        }

        const addressFields = {
            billing_address_street: [addr['Address Line 1'], addr['Address Line 2'], addr['Address Line 3']].filter(Boolean).join(', '),
            billing_address_city: addr['City'] || '',
            billing_address_state: addr['County'] || '',
            billing_address_postalcode: addr['Postcode'] || '',
            billing_address_country: addr['Country'] || 'UK'
        };

        // 1. Always resolve or create Personal Client Account (Private Client)
        const personFullName = `${firstName} ${lastName}`.trim() || `Acturis Client ${client.contact_ref}`;
        const personalAccountId = await suitecrm.findOrCreateAccount(personFullName, {
            account_type: 'Private Client',
            ...addressFields
        });

        // 2. If Commercial Client, also resolve or create Business Account (Customer)
        const isCommercial = (client.client_type || '').toLowerCase().includes('commercial');
        let businessAccountId = null;
        if (isCommercial && client.contact_name) {
            businessAccountId = await suitecrm.findOrCreateAccount(client.contact_name, {
                account_type: 'Customer',
                ...addressFields
            });
        }

        // 3. Lookup existing Contact: Acturis Contact Ref -> Email -> Exact Name
        let contactId = null;
        if (client.contact_ref) {
            contactId = await suitecrm.findContactByRef(client.contact_ref);
        }
        if (!contactId && client.email) {
            contactId = await suitecrm.findContactByEmail(client.email);
        }
        if (!contactId && firstName && lastName) {
            contactId = await suitecrm.findContactByName(firstName, lastName);
        }

        // 4. Create Contact if not found, or update & link Accounts if matched
        if (!contactId) {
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
                acturis_contact_ref_c: client.contact_ref || '',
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

            if (contactId && businessAccountId) {
                await suitecrm.linkRelationship('Contacts', contactId, 'accounts', businessAccountId);
            }

            console.log(`[StreamProcessor] 👤 Created Contact: ${firstName} ${lastName} (${contactId}) [Ref: ${client.contact_ref || 'N/A'}]`);
        } else {
            const patchAttrs = {};
            if (client.contact_ref) patchAttrs.acturis_contact_ref_c = client.contact_ref;
            if (personalAccountId) patchAttrs.account_id = personalAccountId;

            if (Object.keys(patchAttrs).length > 0) {
                await suitecrm.updateRecord('Contacts', contactId, patchAttrs);
            }
            if (personalAccountId) {
                await suitecrm.linkRelationship('Contacts', contactId, 'accounts', personalAccountId);
            }
            if (businessAccountId) {
                await suitecrm.linkRelationship('Contacts', contactId, 'accounts', businessAccountId);
            }

            console.log(`[StreamProcessor] 🔗 Matched existing Contact: ${firstName} ${lastName} (${contactId})`);
        }

        // Attach commercial account to commercial opportunities, otherwise personal account
        return {
            contactId,
            accountId: businessAccountId || personalAccountId
        };
    }

    async _processClientStream(filePath, fromLine) {
        const stats = { totalRows: 0, created: 0, updated: 0, skipped: 0, failed: 0 };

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
            try {
                const mapped = this.clientMapper.map(row);
                const { contactRef, email, personalAccount, businessAccount, attributes } = mapped;

                if (!contactRef && !attributes.last_name) {
                    stats.skipped++;
                    continue;
                }

                // 1. Always resolve or create the Personal Client Account (Private Client)
                let personalAccountId = null;
                if (personalAccount?.name) {
                    personalAccountId = await suitecrm.findOrCreateAccount(
                        personalAccount.name,
                        personalAccount.attributes
                    );
                    if (personalAccountId) {
                        attributes.account_id = personalAccountId;
                    }
                }

                // 2. If Is Individual? = No, also resolve or create the Business Account (Customer)
                let businessAccountId = null;
                if (businessAccount?.name) {
                    businessAccountId = await suitecrm.findOrCreateAccount(
                        businessAccount.name,
                        businessAccount.attributes
                    );
                }

                // 3. Lookup existing Contact: Acturis Contact Ref -> Email -> Exact Name
                let existingContactId = null;
                if (contactRef) {
                    existingContactId = await suitecrm.findContactByRef(contactRef);
                }
                if (!existingContactId && email) {
                    existingContactId = await suitecrm.findContactByEmail(email);
                }
                if (!existingContactId && attributes.first_name && attributes.last_name) {
                    existingContactId = await suitecrm.findContactByName(attributes.first_name, attributes.last_name);
                }

                if (existingContactId) {
                    await suitecrm.updateRecord('Contacts', existingContactId, attributes);

                    if (personalAccountId) {
                        await suitecrm.linkRelationship('Contacts', existingContactId, 'accounts', personalAccountId);
                    }
                    if (businessAccountId) {
                        await suitecrm.linkRelationship('Contacts', existingContactId, 'accounts', businessAccountId);
                    }

                    stats.updated++;
                    console.log(`[StreamProcessor] 🔄 Updated Contact: ${attributes.first_name} ${attributes.last_name} [Ref: ${contactRef}]${businessAccount ? ` + Business: ${businessAccount.name}` : ''}`);
                } else {
                    const rels = personalAccountId
                        ? { accounts: { data: { type: 'Accounts', id: personalAccountId } } }
                        : null;

                    const createdContact = await suitecrm.createRecord('Contacts', attributes, rels);
                    const newContactId = createdContact?.data?.id;

                    if (newContactId && businessAccountId) {
                        await suitecrm.linkRelationship('Contacts', newContactId, 'accounts', businessAccountId);
                    }

                    stats.created++;
                    console.log(`[StreamProcessor] ✨ Created Contact: ${attributes.first_name} ${attributes.last_name} [Ref: ${contactRef}] -> Personal: ${personalAccount.name}${businessAccount ? ` | Business: ${businessAccount.name}` : ''}`);
                }
            } catch (err) {
                stats.failed++;
                console.error(`[StreamProcessor] ⚠️ Client Row Error (Ref ${row['Contact Ref.']}): ${err.message}`);
            }
        }

        return stats;
    }
}

module.exports = new ActurisStreamProcessor();