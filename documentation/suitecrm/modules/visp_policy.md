Here is a clean, organized field checklist for the **`visp_policy`** module in SuiteCRM, ready to build from in Module Builder / Studio.

*(Note: Since these are custom fields created directly in a new module, SuiteCRM will not automatically add `_c` unless you add them via Studio after deployment—use the exact names you prefer and keep them consistent with your existing modules.)*

### 1. Core Identifiers & Versioning

| [x] | Field Name | SuiteCRM Type | Purpose / Source |
| --- | --- | --- | --- |
| [x] | `name` | Name (built-in) | Display title, e.g. `Private Car - POL12345 (v165656297)` |
| [x] | `source_sytem_c` | Dropdown | Policy origin: `Acturis`, `Manual`, `Other` |
| [x] | `acturis_root_policy_ref_c` | Text (`varchar 64`) | Acturis `Root Policy Ref.` (indexed) |
| [x] | `acturis_version_ref_c` | Text (`varchar 64`) | Acturis `Version Ref.` — unique upsert key (indexed) |
| [x] | `insurer_policy_no_c` | Text (`varchar 100`) | `Insurer Policy No.` (unprefixed for all sources) |
| [x] | `cover_note_no_c` | Text (`varchar 100`) | `Cover Note No.` (optional) |
| [?] | `superseded_by_c` | Relate → `visp_policy` *(or Text UUID)* | UUID of the newer `visp_policy.id` that replaced this version (`NULL`/empty = latest) |
| [x] | `is_latest_c` | Checkbox | `1` for the current/latest version in the chain (easy list-view & report filtering) |

### 2. Policy & Status Details

| [x] | Field Name | SuiteCRM Type | Maps from `Policy1.csv` |
| --- | --- | --- | --- |
| [x] | `product_target_c` | Text (`varchar 100`) | `Product Target` |
| [x] | `primary_insurer_c` | Text (`varchar 150`) | `Primary Insurer` |
| [x] | `business_event_c` | Dropdown / Text | `Business Event` (`New Business`, `MTA`, `Renewal`) |
| [x] | `policy_status_c` | Dropdown / Text | `Policy/Fee Status` (`Live`, `Expired`, `Lapsed`, `Overdue`) |
| [?] | `new_business_status_c` | Text (`varchar 50`) | `New Business Status` (`New Business`, `Renewal`) |
| [x] | `account_exec_c` | Text (`varchar 100`) | `Policy Account Exec` |

### 3. Key Dates

| [x] | Field Name | SuiteCRM Type | Maps from `Policy1.csv` |
| --- | --- | --- | --- |
| [x] | `inception_date_c` | Date | `Policy Inception Date (TZ)` |
| [x] | `effective_date_c` | Date | `Policy Effective Date (TZ)` *(used to sort the `superseded_by_c` chain)* |
| [x] | `expiry_date_c` | Date | `Policy Expiry Date` |
| [x] | `cancellation_date_c` | Date | `Cancellation Date` |

### 4. Financials

| [x] | Field Name | SuiteCRM Type | Maps from `Policy1.csv` |
| --- | --- | --- | --- |
| [x] | `gwp_c` | Currency | `Discounted Premium` *(or net/gross premium as preferred)* |
| [x] | `ipt_amount_c` | Currency | `IPT Amount` |
| [x] | `admin_fee_c` | Currency | `Admin Fee` |
| [x] | `insurer_fee_c` | Currency | `Insurer Fee` |
| [x] | `commission_income_c` | Currency | `Commission Income` |
| [x] | `retained_income_c` | Currency | `Retained Income` |
| [x] | `total_client_invoice_c` | Currency | `Total Client Invoice Amount` |
| [x] | `total_client_outstanding_c` | Currency | `Total Client Outstanding` |

### 5. Risk Data Payload

| [x] | Field Name | SuiteCRM Type | Purpose |
| --- | --- | --- | --- |
| [?] | `risk_detail_c` | TextArea (`LONGTEXT`) | JSON object containing the structured risk data (vehicles, drivers, claims, etc.) from the Acturis risk CSV |

### 6. Relationships

* [~] **`visp_policy` → `Contacts`:** Many-to-One (or Many-to-Many) linked via `Contact Ref.`
* [~] **`visp_policy` → `Accounts`:** Many-to-One (link to the Commercial Account if present, otherwise Personal Account)
* [~] **`visp_policy` → `Opportunities`:** Optional link if you still want to trace back to the originating quote/RFQ

Once the module is created and deployed in SuiteCRM, let me know if any field names ended up slightly different and we'll wire up `_processPolicyStream` to build the `superseded_by_c` UUID chain and attach `risk_detail_c`.