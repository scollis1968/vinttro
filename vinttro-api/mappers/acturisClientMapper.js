// vinttro-api/mappers/acturisClientMapper.js
const BaseMapper = require('./baseMapper');

class ActurisClientMapper extends BaseMapper {
    /**
     * Maps a single row from the Acturis "Advanced Client Report" CSV
     * into Contact, Personal Account (always), and Business Account (when Is Individual? = No).
     */
    map(row) {
        const contactRef = this.cleanValue(row['Contact Ref.']);
        const clientStatus = this.cleanValue(row['Client Status']);
        const isIndividual = (this.cleanValue(row['Is Individual?']) || 'Yes').toLowerCase() === 'yes';

        // Client-level names (for companies, Client Surname holds the Company Name)
        const clientFirstName = this.cleanValue(row['Client First Name']);
        const clientSurname = this.cleanValue(row['Client Surname']);
        const contactName = this.cleanValue(row['Contact Name']);

        // Primary person details
        const primaryFirst = this.cleanValue(row['Primary Contact First Name']) || (isIndividual ? clientFirstName : '');
        const primarySurname = this.cleanValue(row['Primary Contact Surname']) || (isIndividual ? clientSurname : '');

        const email = this.extractEmail(this.cleanValue(row['Primary Contact Email']));
        const workPhone = this.cleanValue(row['Primary Contact Work Phone']);
        const homePhone = this.cleanValue(row['Primary Contact Home Phone']);
        const mobilePhone = this.cleanValue(row['Primary Contact Mobile']);
        const occupation = this.cleanValue(row['Primary Contact Occupation']);
        const position = this.cleanValue(row['Primary Contact Position']);

        const companyType = this.cleanValue(row['Company Type']);
        const businessDesc = this.cleanValue(row['Business Description']);
        const liveDate = this.parseUkDate(this.cleanValue(row['Contact Live Date']));

        // Commercial metrics
        const livePolicies = this.cleanValue(row['Count of Live Policies']) || '0';
        const totalWorth = this.cleanValue(row['Total Worth']) || '0.00';
        const livePremium = this.cleanValue(row['Live Discounted Premium Worth']) || '0.00';
        const retainedIncome = this.cleanValue(row['Total Retained Income Worth']) || '0.00';

        const summaryLines = [
            `=== ACTURIS CLIENT SUMMARY [Ref: ${contactRef || 'N/A'}] ===`,
            `Status: ${clientStatus || 'Unknown'} | Type: ${isIndividual ? 'Individual' : `Commercial (${companyType || 'Company'})`}`,
            liveDate ? `Live Since: ${liveDate}` : null,
            `Live Policies: ${livePolicies} | Live Premium: £${livePremium} | Total Worth: £${totalWorth} | Retained Income: £${retainedIncome}`,
            businessDesc ? `\nBusiness Description:\n${businessDesc}` : null
        ].filter(Boolean);

        // 1. Personal Client Account (ALWAYS created for the individual)
        const personFullName = `${primaryFirst} ${primarySurname}`.trim()
            || (isIndividual ? contactName : '')
            || `Private Client - ${contactRef}`;

        const personalAccount = {
            name: personFullName,
            attributes: {
                name: personFullName,
                account_type: 'Private Client',
                phone_office: mobilePhone || homePhone || workPhone || '',
                description: isIndividual ? summaryLines.join('\n') : `Personal client record for ${personFullName}`
            }
        };

        // 2. Business Client Account (ONLY when Is Individual? = No)
        let businessAccount = null;
        if (!isIndividual) {
            const companyName = clientSurname || contactName || `${personFullName} (Business)`;
            businessAccount = {
                name: companyName,
                attributes: {
                    name: companyName,
                    account_type: 'Customer',
                    phone_office: workPhone || mobilePhone || '',
                    description: summaryLines.join('\n')
                }
            };
        }

        // 3. Contact record for the person
        const contactAttributes = {
            first_name: primaryFirst,
            last_name: primarySurname || personFullName || 'Unknown',
            title: position || occupation || '',
            email1: email || '',
            phone_work: workPhone || '',
            phone_home: homePhone || '',
            phone_mobile: mobilePhone || '',
            lead_source: 'Acturis Import',
            acturis_contact_ref_c: contactRef || '',
            sync_status_c: 'Synced',
            description: summaryLines.join('\n')
        };

        return {
            contactRef,
            isIndividual,
            clientStatus,
            email,
            personalAccount,
            businessAccount,
            attributes: contactAttributes
        };
    }

    cleanValue(val) {
        const cleaned = this.cleanString(val);
        if (!cleaned || ['.', '-', 'n/a', 'null', 'undefined'].includes(cleaned.toLowerCase())) {
            return '';
        }
        return cleaned;
    }

    extractEmail(raw) {
        if (!raw) return '';
        const match = raw.match(/([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/);
        return match ? match[1].toLowerCase() : '';
    }

    parseUkDate(dateStr) {
        if (!dateStr) return null;
        const parts = dateStr.split('/');
        if (parts.length === 3) {
            return `${parts[2]}-${parts[1].padStart(2, '0')}-${parts[0].padStart(2, '0')}`;
        }
        return null;
    }
}

module.exports = ActurisClientMapper;