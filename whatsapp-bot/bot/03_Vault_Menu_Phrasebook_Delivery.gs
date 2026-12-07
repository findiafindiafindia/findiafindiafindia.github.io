/* ========================================================================== */
/* VAULT SCHEMA, NORMALIZATION, AND MATCHING */
/* ========================================================================== */

function normalizeVaultText_(value) {
return String(value == null ? '' : value)
.normalize('NFKC')
.replace(/\s+/g, ' ')
.trim()
.toLowerCase();
}

function vaultHeaders_() {
return VAULT_HEADERS.slice();
}

function canonicalVaultHeader_(header) {
const key = normalizeVaultText_(header).replace(/[^a-z0-9]/g, '');
const aliases = {
recordid: 'RecordID', id: 'RecordID',
recordcategory: 'RecordCategory', category: 'RecordCategory', type: 'RecordCategory',
recorddetails: 'RecordDetails', details: 'RecordDetails', subtype: 'RecordDetails',
person: 'Person', name: 'Person', familymember: 'Person', member: 'Person',
provider: 'Provider', institution: 'Provider', service: 'Provider', company: 'Provider',
accountlabel: 'AccountLabel', account: 'AccountLabel', label: 'AccountLabel',
recordvalue: 'RecordValue', value: 'RecordValue', data: 'RecordValue',
encrypted: 'Encrypted', isencrypted: 'Encrypted', encryption: 'Encrypted',
unit: 'Unit', units: 'Unit',
relationship: 'Relationship', relation: 'Relationship',
status: 'Status', state: 'Status',
documentlink: 'DocumentLink', drivelink: 'DocumentLink', doclink: 'DocumentLink',
documentdelivery: 'DocumentDelivery', docdelivery: 'DocumentDelivery',
lastentry: 'LastEntry', lastdone: 'LastEntry', lastpaid: 'LastEntry', lastrenewed: 'LastEntry', renewedon: 'LastEntry'
};
return aliases[key] || '';
}

function getVaultColumnMap_(sh) {
const lastColumn = sh.getLastColumn();
if (lastColumn < 1) throw new Error('PASSWORD_VAULT header row is empty.');
const headers = sh.getRange(1, 1, 1, lastColumn).getDisplayValues()[0];
const map = {};
headers.forEach(function(header, index) {
if (!String(header || '').trim()) return;
const canonical = canonicalVaultHeader_(header);
if (!canonical) return;
if (Object.prototype.hasOwnProperty.call(map, canonical)) {
throw new Error('Duplicate PASSWORD_VAULT header: ' + canonical);
}
map[canonical] = index;
});
const missing = VAULT_HEADERS.filter(function(header) {
return !Object.prototype.hasOwnProperty.call(map, header);
});
if (missing.length) {
throw new Error('PASSWORD_VAULT is missing required headers: ' + missing.join(', '));
}
return map;
}

function getVaultSheet_(ss) {
const sh = ss.getSheetByName('PASSWORD_VAULT');
if (!sh || sh.getLastRow() < 1) return null;
getVaultColumnMap_(sh); // Validate schema; column order may vary.
return sh;
}

function canonicalVaultCategory_(value) {
const v = normalizeVaultText_(value).replace(/[\s-]+/g, '_');

const aliases = {
password: 'PASSWORD',
passwords: 'PASSWORD',
credential: 'PASSWORD',
credentials: 'PASSWORD',
number: 'NUMBER',
account_number: 'NUMBER',
policy_number: 'POLICY_NUMBER',
coverage: 'COVERAGE_AMOUNT',
insurance_coverage: 'COVERAGE_AMOUNT',
coverage_amount: 'COVERAGE_AMOUNT',
renewal: 'RENEWAL_DATE',
renewal_date: 'RENEWAL_DATE',
recovery_code: 'RECOVERY_CODE',
reference: 'REFERENCE',
date: 'DATE',
other: 'OTHER',
any: 'ANY'
};

return aliases[v] || String(value || '').trim().toUpperCase();
}

function canonicalVaultDetails_(value) {
const v = normalizeVaultText_(value).replace(/[\s-]+/g, '_');

const aliases = {
bank_account_number: 'BANK_ACCOUNT',
account_number: 'BANK_ACCOUNT',
bank_account: 'BANK_ACCOUNT',
bank_password: 'BANK',
banking: 'BANK',
login: 'LOGIN',
email: 'GMAIL',
gmail_password: 'GMAIL',
google: 'GMAIL',
google_account: 'GMAIL',
google_account_password: 'GMAIL',
health_insurance_policy: 'HEALTH_INSURANCE',
health_insurance: 'HEALTH_INSURANCE',
medical_insurance: 'HEALTH_INSURANCE',
health_policy: 'HEALTH_INSURANCE',
insurance_policy: 'HEALTH_INSURANCE',
car_insurance_policy: 'CAR_INSURANCE',
pan_card: 'PAN',
aadhaar_card: 'AADHAAR'
};

return aliases[v] || String(value || '').trim().toUpperCase();
}

function canonicalVaultProvider_(value) {
const v = normalizeVaultText_(value);

const aliases = {
'hdfc bank': 'HDFC',
'hdfc bank ltd': 'HDFC',
'icici bank': 'ICICI',
'icici prudential': 'ICICI PRUDENTIAL',
'icici lombard': 'ICICI LOMBARD',
'state bank of india': 'SBI',
'sbi bank': 'SBI',
'google account': 'GOOGLE'
};

return aliases[v] ||
String(value || '').trim().replace(/\s+/g, ' ').toUpperCase();
}

/**
* Resolve configured person aliases only.
* No fuzzy identity guessing is performed.
*/
function resolveVaultAlias_(ss, person) {
const requested = String(person || '').trim();
if (!requested) return '';

const normalized = normalizeVaultText_(requested);
if (normalized === 'family') return 'Family';

const rows = personAliasRows_(ss, true);
if (!rows.length) {
return requested.replace(/\s+/g, ' ');
}

const matches = rows.filter(function(row) {
const canonical = String(row[0] || '').trim();
const alias = String(row[1] || '').trim();

return canonical &&
(normalizeVaultText_(canonical) === normalized ||
normalizeVaultText_(alias) === normalized);
});

const canonicalNames = [];

matches.forEach(function(row) {
const name = String(row[0] || '').trim();

if (name && canonicalNames.indexOf(name) === -1) {
canonicalNames.push(name);
}
});

if (canonicalNames.length > 1) {
throw new Error('VAULT_ALIASES contains an ambiguous person alias.');
}

return canonicalNames.length === 1
? canonicalNames[0]
: requested.replace(/\s+/g, ' ');
}

/** Same person, allowing the usual one-letter spelling slip (Meena / Meera) for names of 5+ letters. */
function vaultPersonMatches_(stored, wanted) {
const a = normalizeVaultText_(stored), b = normalizeVaultText_(wanted);
if (a === b) return true;
return a.length >= 5 && b.length >= 5 && nameDistance_(a, b) <= 1;
}

function vaultFieldMatches_(stored, requested, fieldType) {
const s = normalizeVaultText_(stored);
const r = normalizeVaultText_(requested);

if (!r) return true;
if (!s) return false;
if (s === r) return true;

if (fieldType === 'category') {
const storedCategory = canonicalVaultCategory_(stored);
const requestedCategory = canonicalVaultCategory_(requested);
if (storedCategory === requestedCategory) return true;
// Existing vaults may store policy identifiers under the generic NUMBER
// category. Treat that as compatible with POLICY_NUMBER; recordDetails
// and provider still constrain the match, avoiding an unrestricted number search.
if ((storedCategory === 'NUMBER' && requestedCategory === 'POLICY_NUMBER') ||
(storedCategory === 'POLICY_NUMBER' && requestedCategory === 'NUMBER')) return true;
return false;
}

if (fieldType === 'details') {
if (normalizeVaultText_(canonicalVaultDetails_(stored)) === normalizeVaultText_(canonicalVaultDetails_(requested))) return true;
const viaTable = vaultKeywordLookup_(String(stored || '').replace(/_/g, ' '));
return !!(viaTable && normalizeVaultText_(viaTable.details) === normalizeVaultText_(canonicalVaultDetails_(requested)));
}

if (fieldType === 'provider') {
const storedProvider = normalizeVaultText_(canonicalVaultProvider_(stored));
const requestedProvider = normalizeVaultText_(canonicalVaultProvider_(requested));
if (storedProvider === requestedProvider) return true;

// "ICICI" is often used as shorthand for an ICICI group insurer.
// Keep this alias scoped to ICICI-prefixed provider records; other
// provider names continue to require an exact canonical match.
if (requestedProvider === 'icici' &&
/^icici (?:lombard|prudential)$/.test(storedProvider)) return true;

return false;
}

return false;
}

function validateVaultLookup_(criteria) {
if (!criteria || typeof criteria !== 'object' || Array.isArray(criteria)) {
throw new Error('Invalid vault lookup criteria.');
}

const allowedCategories = [
'PASSWORD', 'NUMBER', 'POLICY_NUMBER', 'COVERAGE_AMOUNT',
'RENEWAL_DATE', 'RECOVERY_CODE', 'REFERENCE', 'DATE', 'OTHER', 'ANY'
];

const category = criteria.recordCategory
? canonicalVaultCategory_(criteria.recordCategory)
: 'ANY';

if (allowedCategories.indexOf(category) === -1) {
throw new Error('Unsupported vault record category.');
}

const cleanField = function(value, max) {
if (value == null || String(value).trim() === '') return '';

if (typeof value !== 'string') {
throw new Error('Invalid vault lookup field type.');
}

const s = value.trim();

if (s.length > max || /[\r\n\u0000-\u001F]/.test(s)) {
throw new Error('Invalid vault lookup field.');
}

return s;
};

const recordDetails = canonicalVaultDetails_(
cleanField(criteria.recordDetails, 100)
);

const provider = canonicalVaultProvider_(
cleanField(criteria.provider, 100)
);

const person = cleanField(criteria.person, 100);
const accountLabel = cleanField(criteria.accountLabel, 150);
const searchTerm = cleanField(criteria.searchTerm, 150);
const rowNumber = Number.isInteger(criteria.rowNumber) && criteria.rowNumber > 1 ? criteria.rowNumber : 0;
const expectId = rowNumber ? cleanField(criteria.expectId, 100) : '';   // v19.84: the record the user picked, by stable ID
const docsOnly = criteria.docsOnly === true;
const familyWide = criteria.familyWide === true;

const hasSpecificFilter =
category !== 'ANY' ||
!!recordDetails ||
!!provider ||
!!accountLabel ||
!!searchTerm ||
!!rowNumber;

if (!hasSpecificFilter) {
throw new Error('A specific vault lookup criterion is required.');
}

if (familyWide && category === 'ANY' &&
!recordDetails && !provider && !accountLabel) {
throw new Error('Family-wide lookup is too broad.');
}

// Prevent a broad family-wide request for every password/recovery code.
if (familyWide &&
(category === 'PASSWORD' || category === 'RECOVERY_CODE')) {
throw new Error(
'Family-wide retrieval of passwords and recovery codes is not allowed.'
);
}

return {
recordCategory: category,
recordDetails: recordDetails,
provider: provider,
person: person,
accountLabel: accountLabel,
familyWide: familyWide,
searchTerm: searchTerm,
rowNumber: rowNumber,
expectId: expectId,
docsOnly: docsOnly
};
}

function vaultSearchTermMatches_(record, term) {
const t = normalizeVaultText_(term);

const candidates = [
record.id,
record.category,
record.details,
record.provider,
canonicalVaultProvider_(record.provider),
record.accountLabel
].map(normalizeVaultText_);

if (candidates.some(function(value) {
return value === t;
})) {
return true;
}

if (normalizeVaultText_(canonicalVaultProvider_(term)) === normalizeVaultText_(canonicalVaultProvider_(record.provider))) return true;
// v19.49: every word of the term appears in the record's names (details, label, provider, category).
const hay = ' ' + normalizeVaultText_([record.category, record.details, record.provider, record.accountLabel].join(' ').replace(/_/g, ' ')) + ' ';
const words = t.split(' ').filter(Boolean);
return words.length > 0 && words.every(function(w) { return hay.indexOf(w) >= 0; });
}

/**
* A row with a sensitive category/details must be encrypted.
* This is a policy check based on metadata; it does not prove that
* the stored ciphertext was created securely.
*/
/** Encryption is controlled solely by the row's Encrypted yes/no flag. */


/** Pure (v19.84): is this sheet row the record the user picked? By stable RecordID when we have one, else by row number, else any row. */
function vaultRowIsPicked_(criteria, rowNumber, recordId) {
if (criteria.expectId) return String(recordId || '').trim() === criteria.expectId;
if (criteria.rowNumber) return rowNumber === criteria.rowNumber;
return true;
}

/**
* Deterministic lookup against PASSWORD_VAULT.
* Returned values are only used locally by Apps Script.
*/
function lookupVaultRecords_(ss, rawCriteria) {
const criteria = validateVaultLookup_(rawCriteria);
const sh = getVaultSheet_(ss);

if (!sh || sh.getLastRow() < 2) {
return {status: 'NOT_FOUND', records: [], message: 'The password vault is not configured or contains no records.'};
}

const columns = getVaultColumnMap_(sh);
const width = sh.getLastColumn();
const rows = sh.getRange(2, 1, sh.getLastRow() - 1, width).getDisplayValues();
const canonicalPerson = criteria.person ? resolveVaultAlias_(ss, criteria.person) : '';
const matches = [];

rows.forEach(function(row, index) {
// Ignore fully blank rows and rows not explicitly marked Active.
if (!row.some(function(cell) { return String(cell || '').trim() !== ''; })) return;
const rowNumber = index + 2;
// v19.84: a record chosen from a numbered list is found again by its RecordID, so sorting or inserting rows in the sheet after the menu was shown cannot return a different record. Without an ID, the row number is used as before.
if (!vaultRowIsPicked_(criteria, rowNumber, row[columns.RecordID])) return;
const status = normalizeVaultText_(row[columns.Status]);
if (status !== 'active') return;

const record = {
rowNumber: rowNumber,
id: String(row[columns.RecordID] || '').trim(),
category: String(row[columns.RecordCategory] || '').trim(),
details: String(row[columns.RecordDetails] || '').trim(),
person: String(row[columns.Person] || '').trim(),
provider: String(row[columns.Provider] || '').trim(),
accountLabel: String(row[columns.AccountLabel] || '').trim(),
value: String(row[columns.RecordValue] || '').trim(),
encryptedFlag: normalizeVaultText_(row[columns.Encrypted]),
encrypted: false,
unit: String(row[columns.Unit] || '').trim(),
relationship: String(row[columns.Relationship] || '').trim(),
status: status
};

// An active row with no value is incomplete, not a reason to fail a lookup.
if (!record.value) return;

if (criteria.recordCategory !== 'ANY' &&
!vaultFieldMatches_(record.category, criteria.recordCategory, 'category')) return;
if (criteria.recordDetails &&
!vaultFieldMatches_(record.details, criteria.recordDetails, 'details')) return;
// v19.54: legacy NUMBER rows count as policy numbers, but not the known non-policy items (bank account, card PIN, PAN...).
if (criteria.recordCategory === 'POLICY_NUMBER' && !criteria.recordDetails &&
['BANK_ACCOUNT','BANK','CARD_PIN','CARD_GRID','CARD_NUMBER','PAN','AADHAAR','PHONE_PIN','PF_ACCOUNT','PF','GMAIL_ID','GMAIL','PASSPORT','DRIVING_LICENCE','DRIVING_LICENSE','VOTER_ID'].indexOf(String(canonicalVaultDetails_(record.details) || record.details).toUpperCase().replace(/[\s-]+/g, '_')) >= 0) return;
if (criteria.provider &&
!vaultFieldMatches_(record.provider, criteria.provider, 'provider')) return;
if (criteria.accountLabel &&
normalizeVaultText_(record.accountLabel) !== normalizeVaultText_(criteria.accountLabel)) return;
if (canonicalPerson && !vaultPersonMatches_(record.person, canonicalPerson)) return;
if (criteria.searchTerm && !vaultSearchTermMatches_(record, criteria.searchTerm)) return;

// Only validate encryption metadata for a populated record that actually matches.
if (record.encryptedFlag !== 'yes' && record.encryptedFlag !== 'no') {
throw new Error('Matching vault record has an invalid Encrypted flag at row ' + rowNumber + '.');
}
record.encrypted = record.encryptedFlag === 'yes';
delete record.encryptedFlag;
// A stored picture/PDF for this record travels with the answer (sent after the text, see handleVaultLookup_).
Object.defineProperty(record, 'noFile', {value: isDocumentPlaceholderValue_(record.value) && !(columns.DocumentLink !== undefined && String(row[columns.DocumentLink] || '').trim()), enumerable: false});
Object.defineProperty(record, 'noColumn', {value: columns.DocumentLink === undefined, enumerable: false});
if (columns.DocumentLink !== undefined) {
const dl = String(row[columns.DocumentLink] || '').trim();
if (dl) {
const dr = {rowNumber: rowNumber, person: record.person, provider: record.provider, details: record.details, category: record.category, accountLabel: record.accountLabel, link: dl, delivery: columns.DocumentDelivery !== undefined ? normalizeVaultText_(row[columns.DocumentDelivery]) : ''};
dr.hay = docNorm_([dr.person, dr.provider, dr.details, dr.category, dr.accountLabel].join(' '));
Object.defineProperty(record, 'docRow', {value: dr, enumerable: false});
}
}
matches.push(record);
});

if (!matches.length) {
return {status: 'NOT_FOUND', records: [], message: 'No matching active record was found.'};
}
if (criteria.familyWide) return {status: 'OK', records: matches, message: ''};
if (criteria.rowNumber) return {status: 'OK', records: matches, message: ''};

if (canonicalPerson) {
if (matches.length === 1) return {status: 'OK', records: matches, message: ''};
return vaultAmbiguous_(matches, 'I found multiple matching records.');
}

const familyRecords = matches.filter(function(record) {
return normalizeVaultText_(record.person) === 'family';
});
if (familyRecords.length) {
if (familyRecords.length === 1) return {status: 'OK', records: familyRecords, message: ''};
return vaultAmbiguous_(familyRecords, 'I found multiple Family records.');
}

const people = [];
matches.forEach(function(record) {
const key = normalizeVaultText_(record.person);
if (key && people.indexOf(key) === -1) people.push(key);
});
if (people.length > 1) return vaultAmbiguous_(matches, 'This matches more than one family member.');
if (matches.length === 1) return {status: 'OK', records: matches, message: ''};
return vaultAmbiguous_(matches, 'I found multiple matching records.');
}

/* ========================================================================== */
/* GUIDED VAULT MENU (v19.51)                                                  */
/* Summoned only by the user: "give me the menu", "just give me menu", "guide  */
/* me", "I am stuck"... Person -> record -> details or picture. Numbers only.  */
/* Shows record NAMES, never values. The PIN is used only for the final        */
/* retrieval (the normal fresh-PIN rule). State expires after 10 minutes.       */
/* ========================================================================== */
const VAULT_MENU_TTL_MS_ = 600000;
const VAULT_MENU_MAX_LIST_ = 30;
function vaultMenuKey_(sender) { return 'VAULT_MENU_' + sha256Hex_(cleanPhone_(sender)).slice(0, 32); }

/** Pure: is this the user asking for the guided menu? (bare "menu"/"help" stay with HELP) */
function isVaultMenuRequest_(text) {
const t = String(text || '').toLowerCase().replace(/[.!?,'’]+/g, ' ').replace(/\s+/g, ' ').trim();
if (!t || /^(menu|help|commands?)$/.test(t)) return false;
if (/^(?:(?:ok|okay|so|fine|hey|right)\s+)*(?:(?:just|please|pls)\s+)*(?:give|show|get|send|open)(?:\s+me)?\s+(?:the\s+|a\s+|your\s+|that\s+)?(?:vault\s+|guided\s+|family\s+)?(?:menu|options|choices)(?:\s+(?:please|pls))?$/.test(t)) return true;
if (/^(?:vault|guided|family|records?)\s+(?:menu|options)$/.test(t)) return true;
return /^(?:guide me|help me find(?: it)?|find it for me|i give up|i ?m (?:so )?(?:confused|lost|stuck|frustrated)|i am (?:so )?(?:confused|lost|stuck|frustrated)|this is not working|this isn ?t working|nothing works|start over|show me what you have)$/.test(t);
}

/** Active vault rows (not notes) as [{rowNumber, person, provider, details, accountLabel, hasFile}]. */
function vaultMenuRows_(ss) {
const canon = [];
return vaultRowsForUpload_(ss).filter(function(r) { return normalizeVaultText_(r.category) !== 'note'; }).map(function(r) {
// One entry per person even when the sheet spells the name two ways (Meena / Meera, asha / Asha).
const raw = r.person || 'Family';
let name = canon.filter(function(c) { return vaultPersonMatches_(c, raw); })[0];
if (!name) { name = raw; canon.push(raw); }
return {rowNumber: r.rowNumber, id: r.id, person: name, provider: r.provider, details: r.details, category: r.category, accountLabel: r.accountLabel, hasFile: !!String(r.link || '').trim(), noFile: !!r.ph && !String(r.link || '').trim()};
});
}
function vaultMenuRecordLabel_(r) {
const d = vaultDetailsWords_(r.details, r.category);
const base = [r.provider, d].filter(function(x, i, a) { return x && !(i === 1 && a[0] && a[0].toLowerCase().indexOf(d) >= 0); }).join(' · ') || 'record';
return base + (r.accountLabel ? ' (' + r.accountLabel + ')' : '') + (r.hasFile ? ' 📎' : '') + (r.noFile ? ' ⚠️' : '');
}

function vaultMenuSave_(cache, sender, st) { st.at = Date.now(); cache.put(vaultMenuKey_(sender), JSON.stringify(st), 600); }

function vaultMenuShowPersons_(sender, ss, cache, lead) {
const rows = vaultMenuRows_(ss);
if (!rows.length) { cache.remove(vaultMenuKey_(sender)); sendWhatsAppMessage_(sender, 'The vault has no records yet.'); return true; }
const persons = [], counts = {};
rows.forEach(function(r) { if (persons.indexOf(r.person) < 0) persons.push(r.person); counts[r.person] = (counts[r.person] || 0) + 1; });
vaultMenuSave_(cache, sender, {step: 'person', persons: persons});
sendWhatsAppMessage_(sender, (lead ? lead + '\n\n' : '') + '📋 Whose information do you need?\n' + persons.map(function(p, i) { return (i + 1) + '. ' + p + ' (' + counts[p] + ')'; }).join('\n') + '\n\nReply with the number. 0 = close the menu.');
return true;
}

function vaultMenuShowRecords_(sender, ss, cache, person, lead, filter) {
let recs = vaultMenuRows_(ss).filter(function(r) { return r.person === person; }).map(function(r) { return {rowNumber: r.rowNumber, id: r.id, label: vaultMenuRecordLabel_(r), hasFile: r.hasFile, noFile: r.noFile}; });
if (filter && filter.length) recs = recs.filter(function(r) { const hay = ' ' + normalizeVaultText_(r.label) + ' '; return filter.every(function(w) { return hay.indexOf(w) >= 0; }); });
if (!recs.length) return vaultMenuShowPersons_(sender, ss, cache, 'Nothing stored for ' + person + ' fits that.');
const shown = recs.slice(0, VAULT_MENU_MAX_LIST_).map(function(r, i) { r.n = i + 1; return r; });
vaultMenuSave_(cache, sender, {step: 'record', person: person, records: shown, total: recs.length});
sendWhatsAppMessage_(sender, (lead ? lead + '\n\n' : '') + '📂 ' + person + ' — what do you need?\n' + shown.map(function(r) { return r.n + '. ' + r.label; }).join('\n') + (recs.length > shown.length ? '\n…and ' + (recs.length - shown.length) + ' more: type a word (like HDFC) to narrow it.' : '') + '\n\nReply with the number. 0 = back. 📎 = has a stored picture or PDF.' + (shown.some(function(r) { return r.noFile; }) ? ' ⚠️ = says “see document” but no file is linked yet.' : ''));
return true;
}

/** The user picked a record. Records with a file ask details-or-picture; others go straight to the lookup. */
function vaultMenuPick_(sender, ss, cache, person, rec) {
if (rec.noFile) {
sendWhatsAppMessage_(sender, '⚠️ ' + person + ' · ' + rec.label.replace(/ ⚠️$/, '') + ' says “see document”, but no file is linked to it yet. Put the Drive link in the DocumentLink column of that row (or use the Family Vault Inbox and importVaultDocuments). Pick another record below.');
return vaultMenuShowRecords_(sender, ss, cache, person, '');
}
if (!rec.hasFile) {
cache.remove(vaultMenuKey_(sender));
handleVaultLookup_(sender, rec.id ? {recordCategory: 'ANY', rowNumber: rec.rowNumber, expectId: rec.id} : {recordCategory: 'ANY', rowNumber: rec.rowNumber}, ss);
return true;
}
vaultMenuSave_(cache, sender, {step: 'how', person: person, rowNumber: rec.rowNumber, recId: rec.id || '', label: rec.label});
sendWhatsAppMessage_(sender, '📎 ' + person + ' · ' + rec.label.replace(/ 📎$/, '') + '\n1. The details (and the picture too)\n2. Only the picture or PDF\n\nReply 1 or 2. 0 = back.');
return true;
}

/* v19.55: "what are our insurances?" / "which health insurances do we have" -> numbered list of the matching vault records (names only). Rules, no AI. */
const INVENTORY_TOPICS_ = [
{key: 'insurance', re: /\b(insurances?|polic(?:y|ies)|mediclaim)\b/, label: 'insurance policies'},
{key: 'bank', re: /\b(bank accounts?|banks|savings accounts?)\b/, label: 'bank accounts'},
{key: 'card', re: /\b(cards|credit cards?|debit cards?)\b/, label: 'cards'},
{key: 'email', re: /\b(gmail|email|e-mail)\s+(?:accounts?|ids?)\b/, label: 'email accounts'}
];
/** Pure: returns {topic, subtype[], person} or null. List-shaped questions only (not "ICICI policy number"). */
function parseVaultInventoryRequest_(text, people, providerWords) {
const t = String(text || '').toLowerCase().replace(/[.!?,'’]+/g, ' ').replace(/\s+/g, ' ').trim();
if (!t || t.length > 90 || /\d/.test(t)) return null;
if (!/\b(what|which|list|show|all|every|tell|do we have|do i have|have we|have i)\b/.test(t)) return null;
if (/\b(number|no|id|renew|renewal|amount|cover|coverage|premium|claim|helpline|expiry|expire|due|spend|spent|expense|paid|pay|cost|how much|total|remind|reminder|photo|image|pdf|document|password|pin)\b/.test(t)) return null;
let topic = null;
for (let i = 0; i < INVENTORY_TOPICS_.length && !topic; i++) if (INVENTORY_TOPICS_[i].re.test(t)) topic = INVENTORY_TOPICS_[i];
if (!topic) return null;
const words = t.split(' ');
if ((providerWords || []).some(function(p) { return words.indexOf(p) >= 0; })) return null; // names a provider: use the precise lookup
const sub = [];
if (/\b(health|medical|mediclaim|family floater)\b/.test(t)) sub.push('health', 'medical', 'mediclaim', 'floater');
if (/\b(car|motor|vehicle|bike|two wheeler)\b/.test(t)) sub.push('car', 'motor', 'vehicle', 'bike');
if (/\b(term|life)\b/.test(t)) sub.push('term', 'life');
if (/\b(home|house|property)\b/.test(t)) sub.push('home', 'house', 'property');
let person = null;
(people || []).forEach(function(p) { if (p && new RegExp('\\b' + String(p).toLowerCase().replace(/[^a-z0-9]/g, '') + 's?\\b').test(t)) person = p; });
return {topic: topic.key, label: topic.label, subtype: sub, person: person};
}
function vaultInventoryRows_(ss, req) {
const rows = vaultMenuRows_(ss);
const hayOf = function(r) { return docNorm_([r.category, r.details, r.provider, r.accountLabel].join(' ')); };
let out = rows.filter(function(r) {
const hay = hayOf(r), cat = normalizeVaultText_(r.category), det = normalizeVaultText_(r.details);
if (req.topic === 'insurance') return cat === 'policy_number' || /insurance|policy|mediclaim|floater/.test(det.replace(/_/g, ' ')) || /\b(insurance|policy|mediclaim)\b/.test(hay);
if (req.topic === 'bank') return /bank account/.test(det.replace(/_/g, ' ')) && !/locker/.test(det) && cat !== 'password';
if (req.topic === 'card') return /card/.test(det.replace(/_/g, ' '));
if (req.topic === 'email') return /gmail|email/.test(det.replace(/_/g, ' '));
return false;
});
if (req.topic === 'insurance') {
const main = out.filter(function(r) { return !/^(coverage_amount|renewal_date)$/.test(normalizeVaultText_(r.category)); });
if (main.length) out = main;
}
if (req.subtype.length) out = out.filter(function(r) { const h = hayOf(r).split(' '); return req.subtype.some(function(w) { return h.indexOf(w) >= 0; }); });
if (req.person) out = out.filter(function(r) { return vaultPersonMatches_(r.person, req.person); });
return vaultListCollapse_(out);
}
/** v19.57: list view. Every record is kept, but when a policy has a policy-number row, its coverage/renewal rows are left out of the list (ask for them by name). */
function vaultListCollapse_(rows) {
const keyOf = function(r) { return [r.person, r.provider, r.details].join('|').toLowerCase(); };
const hasMain = {};
rows.forEach(function(r) { if (!/^(coverage_amount|renewal_date)$/.test(normalizeVaultText_(r.category))) hasMain[keyOf(r)] = true; });
return rows.filter(function(r) { return !(/^(coverage_amount|renewal_date)$/.test(normalizeVaultText_(r.category)) && hasMain[keyOf(r)]); });
}

function handleVaultInventory_(sender, text, ss, cache) {
let rows;
try { rows = vaultMenuRows_(ss); } catch (e) { logCatch_('handleVaultInventory_', e); return false; }
const people = []; const provs = [];
rows.forEach(function(r) { if (r.person && people.indexOf(r.person) < 0) people.push(r.person); docNorm_(r.provider).split(' ').forEach(function(w) { if (w.length > 2 && provs.indexOf(w) < 0) provs.push(w); }); });
const req = parseVaultInventoryRequest_(text, people, provs);
if (!req) return false;
if (!isAuthenticatedSender_(sender, cache)) { sendWhatsAppMessage_(sender, '🔒 Private family-record lookups are locked. Send PIN followed by your PIN, then ask again.'); return true; }
const found = vaultInventoryRows_(ss, req);
const what = (req.subtype.length ? req.subtype[0] + ' ' : '') + req.label;
if (!found.length) { sendWhatsAppMessage_(sender, 'I do not have any ' + what + (req.person ? ' for ' + req.person : '') + ' saved in the vault yet.\n\nSend “give me the menu” to see everything that is stored.'); return true; }
vaultPickFromRows_(sender, found, 'I found ' + found.length + ' ' + (found.length === 1 ? what.replace(/ies$/, 'y').replace(/s$/, '') : what) + (req.person ? ' for ' + req.person : '') + '. Reply with a number to get the details:', false);
appendWebhookLog_('VAULT_INVENTORY', 'List-style vault question answered from sheet metadata (no AI)', 'topic=' + req.topic + ' count=' + found.length, sender, '', null);
return true;
}

/* ========================================================================== */
/* v19.56 QUESTION MAP ("phrasebook")                                           */
/*   Sheet QUESTION_MAP: Phrase | Action | Category | Details | Provider | Label |  */
/*   Person | ReplyText | Active. The bot maps a user's question to the closest    */
/*   Phrase (word overlap + spelling tolerance, no AI) and runs that row's action. */
/*   Rows hold criteria only, never vault values. Sheet QUESTION_LOG records       */
/*   questions nobody mapped yet, so the list can grow without code changes.       */
/* ========================================================================== */

const QM_SHEET_ = 'QUESTION_MAP';
const QM_LOG_SHEET_ = 'QUESTION_LOG';
const QM_ACTIONS_ = ['LOOKUP', 'LIST', 'DOCUMENT', 'NOTE', 'MENU', 'REPLY'];
const QM_HEADERS_ = ['Phrase', 'Action', 'Category', 'Details', 'Provider', 'Label', 'Person', 'ReplyText', 'Active'];
const QM_AUTO_ = 0.85;
const QM_SUGGEST_ = 0.5;
const QM_MARGIN_ = 0.08;
const QM_FILLER_ = ['please', 'pls', 'plz', 'kindly', 'can', 'could', 'would', 'you', 'i', 'me', 'my', 'mine', 'our', 'ours', 'we', 'us', 'the', 'a', 'an', 'is', 'are', 'was', 'were', 'be', 'what', 'whats', 'which', 'who', 'tell', 'show', 'give', 'get', 'fetch', 'share', 'send', 'find', 'need', 'want', 'do', 'does', 'did', 'have', 'has', 'had', 'of', 'for', 'to', 'in', 'on', 'at', 'and', 'also', 'hey', 'ok', 'okay', 'his', 'her', 'their', 'there', 'any', 'me', 'now', 'again', 'just', 'know', 'let', 'it', 'its', 'with', 'about', 'that', 'this', 'am', 'im', 'with'];
const QM_COMMAND_RE_ = /^\s*(?:pin|logout|save|remember|note|notes|edit|delete|remove|done|cancel|remind|reminder|upload|help|undo|stop|yes|no)\b/i;

function qmStem_(w) {
if (w.length > 4 && /ies$/.test(w)) return w.slice(0, -3) + 'y';
if (w.length > 3 && /[^s]s$/.test(w) && !/(us|is)$/.test(w)) return w.slice(0, -1);
return w;
}

/** Pure: question text -> content tokens (stemmed; "~pl" marks a plural, which separates "insurances" lists from "insurance number" lookups). */
function qmTokens_(text, stripWords) {
let t = String(text || '').toLowerCase().replace(/\{person\}/g, ' ');
try { t = String(normalizePrivateVaultIntentText_(t) || t).toLowerCase(); } catch (e) { /* keep t */ }
t = t.replace(/[^a-z0-9\s]/g, ' ');
const out = []; let plural = false;
t.split(/\s+/).forEach(function(w) {
if (w.length < 2 || QM_FILLER_.indexOf(w) >= 0) return;
if (stripWords && stripWords.indexOf(w) >= 0) return;
const st = qmStem_(w);
if (st !== w) plural = true;
if (out.indexOf(st) < 0) out.push(st);
});
if (plural) out.push('~pl');
return out;
}

function qmDice_(a, b) {
const bi = function(s) { const o = {}; for (let i = 0; i < s.length - 1; i++) { const g = s.substr(i, 2); o[g] = (o[g] || 0) + 1; } return o; };
const x = bi(a), y = bi(b); let inter = 0, nx = 0, ny = 0;
Object.keys(x).forEach(function(k) { nx += x[k]; if (y[k]) inter += Math.min(x[k], y[k]); });
Object.keys(y).forEach(function(k) { ny += y[k]; });
return nx + ny ? (2 * inter) / (nx + ny) : 0;
}

function qmTokEq_(a, b) {
if (a === b) return true;
if (a === '~pl' || b === '~pl') return false;
if (a.length < 4 || b.length < 4 || a.charAt(0) !== b.charAt(0) || Math.abs(a.length - b.length) > 2) return false;
return qmDice_(a, b) >= 0.72;
}

/** Pure: weighted F1 between query tokens and a phrase's tokens (0..1). */
function qmScore_(qTok, pTok, idf) {
const wt = function(t) { return t === '~pl' ? 0.5 : (idf && idf[t]) || 1; };
if (!qTok.length || !pTok.length) return 0;
let qTot = 0, pTot = 0, shared = 0; const used = {};
qTok.forEach(function(q) { qTot += wt(q); });
pTok.forEach(function(p) {
pTot += wt(p);
for (let i = 0; i < qTok.length; i++) {
if (!used[i] && qmTokEq_(qTok[i], p)) { used[i] = 1; shared += Math.min(wt(p), wt(qTok[i])); break; }
}
});
if (!shared) return 0;
const cq = shared / qTot, cp = shared / pTot;
return (2 * cq * cp) / (cq + cp);
}

/** Loads and validates QUESTION_MAP. Bad rows are skipped, never fatal. Cached 5 minutes when small. */
function qmLoad_(ss) {
let values = null;
const cache = CacheService.getScriptCache();
try { const c = cache.get('QM_ROWS_V1'); if (c) values = JSON.parse(c); } catch (e) { values = null; }
if (!values) {
const sh = ss && ss.getSheetByName(QM_SHEET_);
if (!sh || sh.getLastRow() < 2) return {rows: [], idf: {}};
values = sh.getRange(1, 1, sh.getLastRow(), Math.min(Math.max(sh.getLastColumn(), 9), 12)).getDisplayValues();
try { const j = JSON.stringify(values); if (j.length < 90000) cache.put('QM_ROWS_V1', j, 300); } catch (e) { /* too big: skip cache */ }
}
const head = values[0].map(function(h) { return String(h || '').toLowerCase().replace(/[^a-z]/g, ''); });
const col = function(n) { return head.indexOf(n); };
const c = {phrase: col('phrase'), action: col('action'), cat: col('category'), det: col('details'), prov: col('provider'), label: col('label'), person: col('person'), reply: col('replytext'), active: col('active')};
if (c.phrase < 0 || c.action < 0) return {rows: [], idf: {}};
const get = function(r, k) { return c[k] >= 0 ? String(r[c[k]] || '').trim() : ''; };
const rows = [];
for (let i = 1; i < values.length; i++) {
const r = values[i];
const phrase = get(r, 'phrase'), action = get(r, 'action').toUpperCase();
if (!phrase || QM_ACTIONS_.indexOf(action) < 0) continue;
if (/^(no|false|0|off|inactive)$/i.test(get(r, 'active'))) continue;
const row = {id: i + 1, phrase: phrase, action: action, cat: get(r, 'cat'), det: get(r, 'det'), prov: get(r, 'prov'), label: get(r, 'label'), person: get(r, 'person'), reply: get(r, 'reply')};
row.dets = row.det ? row.det.split(/\s*,\s*/).filter(Boolean) : [];
try {
if (action === 'LOOKUP' || action === 'DOCUMENT' || action === 'LIST') {
if (!row.cat && !row.det && !row.prov && !row.label) continue;
validateVaultLookup_({recordCategory: row.cat || 'ANY', recordDetails: row.dets[0] || null, provider: row.prov || null, accountLabel: row.label || null, docsOnly: action === 'DOCUMENT'});
}
if (action === 'REPLY' && !row.reply) continue;
} catch (bad) { logCatch_('qmLoad_skip_row_' + (i + 1), bad); continue; }
row.tok = qmTokens_(phrase);
if (!row.tok.length) continue;
row.sig = [action, row.cat, row.det, row.prov, row.label, row.person, row.reply].join('|').toLowerCase();
rows.push(row);
}
const df = {};
rows.forEach(function(r) { r.tok.forEach(function(t) { df[t] = (df[t] || 0) + 1; }); });
const idf = {};
Object.keys(df).forEach(function(t) { idf[t] = Math.min(3, 1 + Math.log(Math.max(rows.length, 1) / df[t])); });
return {rows: rows, idf: idf};
}

/** Words that name people, to be removed before matching. */
function qmPeopleWords_(ss) {
const words = [];
try { vaultMenuRows_(ss).forEach(function(r) { docNorm_(r.person).split(' ').forEach(function(w) { if (w && words.indexOf(w) < 0) words.push(w); }); }); } catch (e) { /* none */ }
try {
const fm = ss.getSheetByName('family_members');
if (fm && fm.getLastRow() > 1) fm.getRange(2, 1, fm.getLastRow() - 1, Math.min(Math.max(fm.getLastColumn(), 1), 3)).getDisplayValues().forEach(function(r) { [r[0], r[2]].forEach(function(cell) { String(cell || '').toLowerCase().split(/[,;\s]+/).forEach(function(w) { if (w.length > 1 && words.indexOf(w) < 0) words.push(w); }); }); });
} catch (e) { /* none */ }
return words;
}

function qmQuestionLike_(text) {
const t = String(text || '').trim();
if (t.length < 3 || t.length > 100 || /\d/.test(t) || QM_COMMAND_RE_.test(t)) return false;
if (/\b(spend|spent|spending|expenses?|paid|pay|cost|costs|how much|total|budget|report|summary|average|compare|last month|this month|this week|today|yesterday)\b/i.test(t)) return false; // money questions are never phrasebook questions
return t.split(/\s+/).length <= 12;
}

/** Returns {ranked:[{row,score}], person} (distinct meanings, best first) or null. */
function qmMatch_(ss, text) {
if (!qmQuestionLike_(text)) return null;
const map = qmLoad_(ss);
if (!map.rows.length) return null;
const people = qmPeopleWords_(ss);
let person = '';
try { person = inferVaultPersonFromAliases_(ss, text) || ''; } catch (e) { person = ''; }
const qTok = qmTokens_(text, people);
if (!qTok.length) return null;
const best = {};
map.rows.forEach(function(r) {
const s = qmScore_(qTok, r.tok, map.idf);
if (s > 0 && (!best[r.sig] || s > best[r.sig].score)) best[r.sig] = {row: r, score: s};
});
const ranked = Object.keys(best).map(function(k) { return best[k]; }).sort(function(a, b) { return b.score - a.score; });
return {ranked: ranked, person: person};
}

function qmPersonFor_(row, person) {
if (person) return person;
const p = String(row.person || '').trim();
if (!p || /^\{person\}$/i.test(p) || /^(all|family)$/i.test(p)) return '';
return p;
}

/** Runs the action of a mapped row. Returns true when handled. */
function qmRun_(sender, text, ss, cache, row, personIn) {
if (row.action === 'REPLY') { sendWhatsAppMessage_(sender, row.reply); return true; }
if (row.action !== 'NOTE' && !isAuthenticatedSender_(sender, cache)) {
sendWhatsAppMessage_(sender, '🔒 Private family-record lookups are locked. Send PIN followed by your PIN, then ask again.');
return true;
}
const person = qmPersonFor_(row, personIn);
if (row.action === 'MENU') return vaultMenuShowPersons_(sender, ss, cache, '');
if (row.action === 'NOTE') {
const terms = row.label || row.tok.filter(function(t) { return t !== '~pl'; }).join(' ');
const handled = handleNotesCommand_(sender, 'NOTES ' + terms, ss);
if (!handled) sendWhatsAppMessage_(sender, 'I could not search your notes for that. Send NOTES to see them all.');
return true;
}
if (row.action === 'LOOKUP' || row.action === 'DOCUMENT') {
handleVaultLookup_(sender, {
recordCategory: row.cat || 'ANY', recordDetails: row.dets[0] || null, provider: row.prov || null, person: person || null,
accountLabel: row.label || null, docsOnly: row.action === 'DOCUMENT', familyWide: !person && /^all$/i.test(row.person)
}, ss);
return true;
}
if (row.action === 'LIST') {
let rows = vaultMenuRows_(ss);
rows = rows.filter(function(r) {
if (row.cat && canonicalVaultCategory_(r.category) !== canonicalVaultCategory_(row.cat)) return false;
if (row.dets.length && !row.dets.some(function(d) { return vaultFieldMatches_(r.details, d, 'details'); })) return false;
if (row.prov && !vaultFieldMatches_(r.provider, row.prov, 'provider')) return false;
if (person && !vaultPersonMatches_(r.person, person)) return false;
return true;
});
const rank = function(r) { return /^(coverage_amount|renewal_date)$/.test(normalizeVaultText_(r.category)) ? 1 : 0; };
rows.sort(function(a, b) { return rank(a) - rank(b) || a.rowNumber - b.rowNumber; });
rows = vaultListCollapse_(rows);
if (!rows.length) { sendWhatsAppMessage_(sender, 'I do not have anything saved for that' + (person ? ' for ' + person : '') + ' yet.\n\nSend “give me the menu” to see everything that is stored.'); return true; }
vaultPickFromRows_(sender, rows, (row.reply || 'Here is what I have') + ' (' + rows.length + ')' + (person ? ' for ' + person : '') + '. Reply with a number to get the details:', row.action === 'DOCUMENT');
return true;
}
return false;
}

/** Router hook 1: confident match -> run directly. */
function handleQuestionMapAuto_(sender, text, ss, cache) {
try {
const m = qmMatch_(ss, text);
if (!m || !m.ranked.length) return false;
const top = m.ranked[0], second = m.ranked[1];
if (top.score < QM_AUTO_ || (second && top.score - second.score < QM_MARGIN_)) return false;
appendWebhookLog_('QUESTION_MAP_HIT', 'Question mapped to phrasebook row ' + top.row.id + ' (no AI)', 'score=' + top.score.toFixed(2) + '; action=' + top.row.action, sender, '', null);
return qmRun_(sender, text, ss, cache, top.row, m.person);
} catch (e) { logCatch_('handleQuestionMapAuto_', e); return false; }
}

/** Router hook 2 (nothing else understood it): "Did you mean ...?" or record the question for the phrasebook. */
function handleQuestionMapSuggest_(sender, text, ss, cache) {
try {
const m = qmMatch_(ss, text);
if (!m) return false;
const opts = m.ranked.filter(function(x) { return x.score >= QM_SUGGEST_; }).slice(0, 3);
if (!opts.length) { qmLog_(ss, text, m.ranked[0], 'UNMAPPED'); return false; }
if (!isAuthenticatedSender_(sender, cache)) return false; // no hints before the PIN
cache.put('QM_PENDING_' + sha256Hex_(cleanPhone_(sender)).slice(0, 32), JSON.stringify({opts: opts.map(function(x, i) { return {n: i + 1, id: x.row.id, sig: x.row.sig}; }), person: m.person, q: String(text).slice(0, 100), at: Date.now()}), 600);
sendWhatsAppMessage_(sender, 'I want to be sure I get this right. Did you mean:\n' + opts.map(function(x, i) { return (i + 1) + '. ' + x.row.phrase; }).join('\n') + '\n\nReply with the number, or CANCEL.');
qmLog_(ss, text, opts[0], 'SUGGESTED');
return true;
} catch (e) { logCatch_('handleQuestionMapSuggest_', e); return false; }
}

/** Router hook 0: the number the user replies with after "Did you mean". */
function handleQuestionMapReply_(sender, text, ss) {
const cache = CacheService.getScriptCache();
const key = 'QM_PENDING_' + sha256Hex_(cleanPhone_(sender)).slice(0, 32);
const raw = cache.get(key);
if (!raw) return false;
let p; try { p = JSON.parse(raw); } catch (e) { cache.remove(key); return false; }
const ans = String(text || '').trim();
if (!p || Date.now() - Number(p.at || 0) > 600000) { cache.remove(key); return false; }
if (/^(cancel|stop|never mind)[.!]*$/i.test(ans)) { cache.remove(key); sendWhatsAppMessage_(sender, 'Okay, cancelled.'); return true; }
const n = ans.match(/^#?\s*([1-3])\)?[.!]*$/);
if (!n) { cache.remove(key); return false; } // any other message replaces the suggestion
const opt = (p.opts || []).filter(function(o) { return o.n === Number(n[1]); })[0];
cache.remove(key);
if (!opt) return false;
try {
const row = qmLoad_(ss).rows.filter(function(r) { return r.id === opt.id && r.sig === opt.sig; })[0];
if (!row) { sendWhatsAppMessage_(sender, 'That option is no longer available. Please ask again.'); return true; }
qmLog_(ss, p.q, {row: row, score: 1}, 'CONFIRMED');
return qmRun_(sender, p.q, ss, cache, row, p.person);
} catch (e) { logCatch_('handleQuestionMapReply_', e); return false; }
}

/** Records unmapped / suggested / confirmed questions (text only, no vault data). */
function qmLog_(ss, text, best, status) {
try {
const t = String(text || '').trim();
if (!t || t.length > 100 || /\d/.test(t) || (typeof looksLikeSensitiveUserMessage_ === 'function' && looksLikeSensitiveUserMessage_(t))) return;
if (status === 'UNMAPPED' && !/\?|\b(what|which|where|who|how|list|show|give|get|tell|do we|have we)\b/i.test(t)) return;
let sh = ss.getSheetByName(QM_LOG_SHEET_);
if (!sh) { sh = ss.insertSheet(QM_LOG_SHEET_); sh.appendRow(['FirstSeen', 'LastSeen', 'Question', 'Count', 'Status', 'BestPhrase', 'Score']); }
const key = qmTokens_(t).join(' ');
const now = Utilities.formatDate(new Date(), 'Asia/Kolkata', 'yyyy-MM-dd HH:mm');
const last = sh.getLastRow();
const from = Math.max(2, last - 499);
const vals = last >= 2 ? sh.getRange(from, 1, last - from + 1, 7).getDisplayValues() : [];
for (let i = 0; i < vals.length; i++) {
if (qmTokens_(vals[i][2]).join(' ') === key) {
const r = from + i;
sh.getRange(r, 2).setValue(now);
sh.getRange(r, 4).setValue(Number(vals[i][3] || 0) + 1);
sh.getRange(r, 5).setValue(status);
if (best && best.row) { sh.getRange(r, 6).setValue(best.row.phrase); sh.getRange(r, 7).setValue(Number(best.score.toFixed(2))); }
return;
}
}
sh.appendRow([now, now, sanitizeSheetText_(t), 1, status, best && best.row ? sanitizeSheetText_(String(best.row.phrase)) : '', best ? Number(best.score.toFixed(2)) : '']);
} catch (e) { logCatch_('qmLog_', e); }
}

/** Run once from the Apps Script editor: creates the QUESTION_MAP and QUESTION_LOG sheets with headers (paste the starter rows below the header). */
function setupQuestionMap() {
const ss = spreadsheet_();
if (!ss.getSheetByName(QM_SHEET_)) ss.insertSheet(QM_SHEET_).appendRow(QM_HEADERS_);
if (!ss.getSheetByName(QM_LOG_SHEET_)) ss.insertSheet(QM_LOG_SHEET_).appendRow(['FirstSeen', 'LastSeen', 'Question', 'Count', 'Status', 'BestPhrase', 'Score']);
return 'QUESTION_MAP and QUESTION_LOG are ready.';
}

function handleVaultMenuStart_(sender, text, ss, cache) {
if (!isVaultMenuRequest_(text)) return false;
if (!isAuthenticatedSender_(sender, cache)) { sendWhatsAppMessage_(sender, '🔒 The vault is locked. Send PIN followed by your PIN, then send: give me the menu.'); return true; }
return vaultMenuShowPersons_(sender, ss, cache, '');
}

/** Answers while a menu is open. Returns false (and closes the menu) when the text is clearly a new request. */
function handleVaultMenuReply_(sender, text, ss) {
const cache = CacheService.getScriptCache();
const raw = cache.get(vaultMenuKey_(sender));
if (!raw) return false;
let st = null;
try { st = JSON.parse(raw); } catch (parseErr) { cache.remove(vaultMenuKey_(sender)); return false; }
if (!st || Date.now() - Number(st.at || 0) > VAULT_MENU_TTL_MS_) { cache.remove(vaultMenuKey_(sender)); return false; }
const ans = String(text || '').trim().replace(/[.!?]+$/g, '');
if (/^PIN\s|^LOGOUT$/i.test(ans)) return false;
if (!isAuthenticatedSender_(sender, cache)) { cache.remove(vaultMenuKey_(sender)); sendWhatsAppMessage_(sender, '🔒 Your session ended. Send PIN followed by your PIN, then send: give me the menu.'); return true; }
if (/^(cancel|stop|exit|quit|close|never ?mind)$/i.test(ans)) { cache.remove(vaultMenuKey_(sender)); sendWhatsAppMessage_(sender, 'Menu closed.'); return true; }
if (isVaultMenuRequest_(ans)) return vaultMenuShowPersons_(sender, ss, cache, '');
const num = ans.match(/^#?\s*(\d{1,2})\)?$/);
const n = num ? Number(num[1]) : -1;
const back = n === 0 || /^back$/i.test(ans);
const looksNew = n < 0 && (/\d{2,}/.test(ans) || ans.split(/\s+/).length >= 4);
const words = normalizeVaultText_(ans).split(' ').filter(function(w) { return w.length > 1 && ['the','of','my','for','one','please','and','show','me','give'].indexOf(w) < 0; });
if (st.step === 'person') {
if (back) { cache.remove(vaultMenuKey_(sender)); sendWhatsAppMessage_(sender, 'Menu closed.'); return true; }
let person = n > 0 ? st.persons[n - 1] : '';
if (!person && words.length) { const hit = st.persons.filter(function(p) { return words.every(function(w) { return normalizeVaultText_(p).indexOf(w) >= 0; }); }); if (hit.length === 1) person = hit[0]; }
if (person) return vaultMenuShowRecords_(sender, ss, cache, person, '');
if (looksNew) { cache.remove(vaultMenuKey_(sender)); return false; }
return vaultMenuShowPersons_(sender, ss, cache, 'I did not recognise that. Reply with a number from the list.');
}
if (st.step === 'record') {
if (back) return vaultMenuShowPersons_(sender, ss, cache, '');
let rec = n > 0 ? (st.records || []).filter(function(r) { return r.n === n; })[0] : null;
if (!rec && n < 0 && words.length) {
const all = vaultMenuRows_(ss).filter(function(r) { return r.person === st.person; });
const hits = all.filter(function(r) { const hay = ' ' + normalizeVaultText_(vaultMenuRecordLabel_(r)) + ' '; return words.every(function(w) { return hay.indexOf(w) >= 0; }); });
if (hits.length === 1) rec = {rowNumber: hits[0].rowNumber, id: hits[0].id, label: vaultMenuRecordLabel_(hits[0]), hasFile: hits[0].hasFile, noFile: hits[0].noFile};
else if (hits.length > 1) return vaultMenuShowRecords_(sender, ss, cache, st.person, 'That fits ' + hits.length + ' records.', words);
else if (looksNew) { cache.remove(vaultMenuKey_(sender)); return false; }
}
if (rec && !(looksNew && !num)) return vaultMenuPick_(sender, ss, cache, st.person, rec);
if (looksNew) { cache.remove(vaultMenuKey_(sender)); return false; }
return vaultMenuShowRecords_(sender, ss, cache, st.person, 'I did not recognise that. Reply with a number from the list.');
}
if (st.step === 'how') {
if (back) return vaultMenuShowRecords_(sender, ss, cache, st.person, '');
const wantsFile = n === 2 || /\b(pictures?|photos?|pdf|image|file|scan|copy|only the (?:picture|photo|file))\b/i.test(ans);
const wantsText = n === 1 || /\b(details?|number|text|value|password|both)\b/i.test(ans);
if (!wantsFile && !wantsText && looksNew) { cache.remove(vaultMenuKey_(sender)); return false; }
if (!wantsFile && !wantsText) return vaultMenuShowRecords_(sender, ss, cache, st.person, 'I did not recognise that. Reply 1 for the details or 2 for only the picture.');
cache.remove(vaultMenuKey_(sender));
const c = {recordCategory: 'ANY', rowNumber: st.rowNumber};
if (st.recId) c.expectId = st.recId;
if (wantsFile && !(n === 1)) c.docsOnly = true;
handleVaultLookup_(sender, c, ss);
return true;
}
cache.remove(vaultMenuKey_(sender));
return false;
}

/** Pure: a RecordValue that only points at a document ("See document", "attached", "in Drive"...) instead of holding data. */
function isDocumentPlaceholderValue_(v) {
const t = String(v || '').toLowerCase().replace(/[^a-z ]+/g, ' ').replace(/\s+/g, ' ').trim();
if (!t) return false;
if (/^(?:see|refer|check|in|as per|attached|scan|scanned|photo|image|picture|file|document|doc|pdf|copy)\b/.test(t) && /\b(documents?|docs?|attached|attachment|drive|file|scan|scanned|photo|image|picture|pdf|copy|folder)\b/.test(t) && t.split(' ').length <= 6) return true;
return /^(documents?|attached|attachment|scan|scanned copy|see drive|in drive|drive)$/.test(t);
}

/** Several rows fit: ask with a numbered list; the answer comes back through the normal pending-choice handler. */
function vaultPickFromRows_(sender, rows, lead, docsOnly) {
const idMap57 = {}; rows.forEach(function(r) { idMap57[r.rowNumber] = r.id; });
const opts = vaultDisambiguateOpts_(rows.slice(0, 8).map(function(r, i) { return {n: i + 1, rowNumber: r.rowNumber, label: documentLabel_(r)}; }), idMap57);
const crit = {recordCategory: 'ANY'};
if (docsOnly) crit.docsOnly = true;
CacheService.getScriptCache().put('VAULT_PENDING_' + sha256Hex_(cleanPhone_(sender)).slice(0, 32), JSON.stringify({criteria: crit, question: lead, options: opts, total: rows.length, at: Date.now()}), 600);
sendWhatsAppMessage_(sender, vaultOptionsMenu_(lead, opts, rows.length));
}

/** Reply for a file request that matched no stored file: say whether the RECORD exists. */
function noDocumentReply_(ss, text) {
let found = null;
try { const r = lookupVaultRecords_(ss, inferVaultCriteriaFromText_(text)); if (r.status === 'OK' && r.records.length) found = r.records; } catch (lookupErr) { /* generic reply below */ }
if (found) return '📭 I have ' + found.slice(0, 3).map(vaultOptionLabel_).join(' and ') + ', but no picture or PDF is linked to ' + (found.length > 1 ? 'them' : 'it') + ' yet. Ask for the number instead, or link the file: put the Drive link in the DocumentLink column of that row (or drop it in the Drive folder “Family Vault Inbox” named like Asha__Passport__front.jpg and run importVaultDocuments).';
return 'I could not find a matching document. Send DOCUMENTS to see what is stored, or “give me the menu” to browse.';
}

/** Text added to a vault answer when a record points at a document but no file is linked. Never silent. */
function noFileNotice_(count, hasColumn) {
return '⚠️ ' + (count > 1 ? count + ' of these records say' : 'This record says') + ' “see document”, but no file is linked to ' + (count > 1 ? 'them' : 'it') + ' yet.' + (hasColumn ? '' : ' PASSWORD_VAULT has no DocumentLink column: add one.') + ' Put the Drive link in the DocumentLink column of that row, or drop the file in the Drive folder “Family Vault Inbox” named like Asha__Passport__front.jpg and run importVaultDocuments.';
}

/** Pure: plain-words name for a Details value (BANK is the bank login/password, GMAIL the Gmail password...). */
function vaultDetailsWords_(details, category) {
const d = String(details || '').trim().toUpperCase();
const cat = String(category || '').trim().toUpperCase();
if (d === 'GMAIL' && cat === 'RECOVERY_CODE') return 'gmail recovery codes';
const map = {BANK: 'bank password', GMAIL: 'gmail password', PF: 'PF password', LOGIN: 'login password', CARD_PIN: 'card PIN', PHONE_PIN: 'phone PIN', PF_ACCOUNT: 'PF account number', BANK_ACCOUNT: 'bank account number', CARD_NUMBER: 'card number', CARD_GRID: 'card grid', GMAIL_ID: 'gmail id', AADHAAR: 'aadhaar', PAN: 'PAN'};
const base = map[d] || d.replace(/_/g, ' ').toLowerCase();
// v19.57: say WHICH insurance record it is (policy number / coverage amount / renewal date), not just the policy.
const catWords = {POLICY_NUMBER: 'policy number', COVERAGE_AMOUNT: 'coverage amount', RENEWAL_DATE: 'renewal date'}[cat];
if (!map[d] && catWords && /INSURANCE|POLICY|MEDICLAIM/.test(d)) return base + ' ' + catWords;
return base;
}

/** Human label for one candidate record. Never contains the stored value. */
function vaultOptionLabel_(r) {
const d = vaultDetailsWords_(r.details, r.category);
return [r.person, r.provider, d, r.accountLabel ? '(' + r.accountLabel + ')' : ''].filter(Boolean).join(' · ');
}

/** v19.57: options that would read identically get the record ID appended so the user can tell them apart. */
function vaultDisambiguateOpts_(opts, idByRow) {
const count = {};
opts.forEach(function(o) { count[o.label] = (count[o.label] || 0) + 1; });
opts.forEach(function(o) { if (idByRow && idByRow[o.rowNumber]) o.id = idByRow[o.rowNumber]; });   // v19.84: remember the stable RecordID, not just the row
opts.forEach(function(o) { if (count[o.label] > 1) o.label += ' · ID ' + ((idByRow && idByRow[o.rowNumber]) || 'row ' + o.rowNumber); });
return opts;
}

/** AMBIGUOUS result that carries a numbered list so the user can just reply 1, 2, 3. */
function vaultAmbiguous_(records, lead) {
const idMap = {}; records.forEach(function(r) { idMap[r.rowNumber] = r.id; });
const opts = vaultDisambiguateOpts_(records.slice(0, 8).map(function(r, i) { return {n: i + 1, rowNumber: r.rowNumber, label: vaultOptionLabel_(r)}; }), idMap);
return {status: 'AMBIGUOUS', records: [], options: opts, total: records.length, message: lead + ' Which one do you mean?'};
}

/** Numbered menu text. Same text for the first ask and for a re-ask. */
function vaultOptionsMenu_(question, options, total) {
if (!options || !options.length) return String(question || '') + '\n\nReply with the requested detail, or send CANCEL.';
return String(question || 'Which one do you mean?') + '\n\n' + options.map(function(o) { return o.n + '. ' + o.label; }).join('\n') + (total > options.length ? '\n…and ' + (total - options.length) + ' more (add the bank or provider name to narrow it).' : '') + '\n\nReply with just the number (for example 1). You can also type a word from the list, or CANCEL.';
}

/* ========================================================================== */
/* VAULT RESPONSE DELIVERY */
/* ========================================================================== */

function formatVaultResponse_(records) {
if (!Array.isArray(records) || !records.length) {
throw new Error('No records to format.');
}

const decryptorUrl = getFamilyDecryptorUrl_();
const lines = [];
let hasEncrypted = false;

// Validate every result before sending any value.
records.forEach(function(record) {
if (typeof record.encrypted !== 'boolean') {
throw new Error('Invalid encryption flag.');
}

const sensitiveCategory = /^(password|recovery_code|recovery code|number|secret|token|api_key|api key)$/i.test(String(record.category || '').trim());
if (!record.encrypted && sensitiveCategory) {
throw new Error('Plaintext delivery is prohibited for sensitive vault category: ' + String(record.category || 'unknown'));
}
if (record.encrypted) {
if (!isValidFamilyEncryptedRecord_(record.value)) {
throw new Error('An encrypted record failed validation.');
}
hasEncrypted = true;
}
});

records.forEach(function(record, index) {
const label = [
record.person,
record.provider,
record.accountLabel,
record.details || record.category
].filter(function(v) {
return String(v || '').trim();
}).join(' — ');

let value = record.value;

if (record.unit &&
normalizeVaultText_(record.unit) !== 'text') {
value += ' ' + record.unit;
}

lines.push(
(index + 1) + '. ' + (label || record.category) + '\n' + value
);
});

let message = hasEncrypted
? '🔐 Family vault results\n\n'
: 'Family vault results\n\n';

message += lines.join('\n\n');

if (hasEncrypted) {
message +=
'\n\nCopy the complete encrypted record into the family decrypter.' +
'\nThe shared decryption key must never be sent to this bot.';

if (decryptorUrl) {
message += '\n\n🔓 Family decrypter:\n' + decryptorUrl;
} else {
message += '\n\n⚠️ The decrypter URL is not configured.';
}
}

if (message.length > 3400) {
throw new Error(
'Formatted vault response exceeds the safe WhatsApp message size.'
);
}

return message;
}

/**
 * Script Property VAULT_PIN_WINDOW_SECONDS (30 to 600). Not set (default): one PIN = ONE retrieval or upload.
 * Set to e.g. 120: one PIN unlocks every vault lookup, document and upload for 120 seconds.
 */
function vaultPinWindowSeconds_() {
const n = Number(prop_('VAULT_PIN_WINDOW_SECONDS', false));
return Number.isFinite(n) && n >= 30 && n <= 600 ? Math.floor(n) : 0;
}

/** True while a PIN approval is waiting to be used. Does NOT use it up (a search that finds nothing must not cost a PIN). */
function peekFreshVaultPin_(sender) {
return CacheService.getScriptCache().get('VAULT_ONCE_' + sha256Hex_(cleanPhone_(sender)).slice(0, 32)) === '1';
}

function consumeFreshVaultPin_(sender) {
const cache = CacheService.getScriptCache();
const key = 'VAULT_ONCE_' + sha256Hex_(cleanPhone_(sender)).slice(0, 32);
if (cache.get(key) !== '1') return false;
if (vaultPinWindowSeconds_() === 0) cache.remove(key);
return true;
}

/** After a failed lookup (the PIN is already verified): list the person's records by NAME only, never values. Never throws. */
function vaultDocumentHint_(ss, criteria) {
try {
const c = criteria || {};
const person = docNorm_(c.person || ''), provider = docNorm_(c.provider || '');
if (!person && !provider) return '';
const sh = getVaultSheet_(ss);
if (!sh || sh.getLastRow() < 2) return '';
const col = getVaultColumnMap_(sh);
const raw = sh.getRange(2, 1, sh.getLastRow() - 1, sh.getLastColumn()).getDisplayValues();
const mine = [];
raw.forEach(function(r) {
if (normalizeVaultText_(r[col.Status]) !== 'active') return;
if (String(r[col.RecordCategory] || '').trim().toUpperCase() === 'NOTE') return;
if (person ? docNorm_(r[col.Person]) !== person : docNorm_(r[col.Provider]) !== provider) return;
if (person && provider && docNorm_(r[col.Provider]) !== provider && mine.length >= 8) return;
const parts = [String(r[col.Provider] || '').trim(), String(r[col.RecordDetails] || '').replace(/_/g, ' ').toLowerCase().trim()].filter(Boolean);
const label = parts.filter(function(p, i) { return !parts.some(function(q, j) { return j !== i && q.toLowerCase().indexOf(p.toLowerCase()) >= 0 && q.length > p.length; }); }).join(' ') || 'record';
const hasFile = col.DocumentLink !== undefined && String(r[col.DocumentLink] || '').trim() !== '';
mine.push(label + (hasFile ? ' 📎' : ''));
});
if (!mine.length) return '';
const who = String(c.person || c.provider || '');
return '\n\nWhat I do have for ' + who + ': ' + mine.slice(0, 8).join('; ') + (mine.length > 8 ? ' …' : '') + '.\nAsk using those words, for example “' + who + ' ' + mine[0].replace(' 📎', '') + ' number”. 📎 means a stored picture or PDF: ask for it with “image” or “copy”. Your PIN is still valid.';
} catch (err) { logCatch_('vaultDocumentHint_', err); return ''; }
}

function handleVaultLookup_(sender, criteria, ss) {
const cache = CacheService.getScriptCache();
const senderHash = sha256Hex_(cleanPhone_(sender)).slice(0, 32);
const resumeKey = 'VAULT_PIN_PENDING_' + senderHash;
if (!peekFreshVaultPin_(sender)) {
// Preserve the exact criteria locally so the user does not have to repeat
// the original question after PIN verification. Never store vault values.
cache.put(resumeKey, JSON.stringify({criteria: criteria, at: Date.now()}), 600);
sendWhatsAppMessage_(sender, '🔒 For this vault retrieval, send PIN followed by your PIN. I will resume your pending lookup automatically after verification.');
securityEvent_('VAULT_FRESH_PIN_REQUIRED', 'Vault lookup paused pending fresh PIN verification', sender, false);
return;
}
cache.remove(resumeKey);

let result;
try { result = lookupVaultRecords_(ss, criteria); }
catch (err) {
if (/specific vault lookup criterion/i.test(String(err && err.message || err))) {
// v19.54: try saved notes first.
if (tryNotesForCriteria_(sender, criteria, ss)) return;
// v19.48: no recognisable item in the request. Say what is stored (names only) instead of an error.
// v19.52: when the person is known, offer their records as a numbered list instead of plain text.
try {
const who = String(criteria && criteria.person || '').trim();
const theirs = who ? vaultMenuRows_(ss).filter(function(r) { return vaultPersonMatches_(r.person, who); }) : [];
if (theirs.length) { vaultPickFromRows_(sender, theirs, 'I could not tell which item you want from ' + theirs[0].person + '. Pick one:', false); return; }
} catch (pickErr) { logCatch_('handleVaultLookup_pick', pickErr); }
const hintNo = vaultDocumentHint_(ss, criteria);
sendWhatsAppMessage_(sender, 'I could not tell which item you want.' + (hintNo || '\n\nTry the person and the item, for example “Asha HDFC account number” or “Meena gmail password”. Send HELP to see what I can look up.') + '\n\nYour PIN is still valid for a few minutes.');
return;
}
appendWebhookLog_('VAULT_LOOKUP_ERROR', 'lookupVaultRecords_ failed', '', sender, '', err);
console.error('Vault lookup failed; error recorded in WebhookLogs.');
sendWhatsAppMessage_(sender, 'The vault lookup could not be completed safely. Check the vault schema and matching record configuration.');
return;
}

if (result.status === 'NOT_FOUND') {
// v19.54: the answer may be a saved NOTE (e.g. locker number). Plain word match, no AI.
if (tryNotesForCriteria_(sender, criteria, ss)) return;
// v19.53: nothing matched exactly but the person is known: offer their records as numbered choices, closest first.
try {
const who48 = String(criteria && criteria.person || '').trim();
const theirs48 = who48 ? vaultMenuRows_(ss).filter(function(r) { return vaultPersonMatches_(r.person, who48); }) : [];
if (theirs48.length) {
const qw = [criteria.provider, criteria.recordDetails, criteria.searchTerm, criteria.accountLabel].join(' ').toLowerCase().replace(/_/g, ' ').split(' ').filter(function(w) { return w.length > 1; });
const score = function(r) { const hay = ' ' + normalizeVaultText_([r.provider, r.details, r.accountLabel].join(' ').replace(/_/g, ' ')) + ' '; return qw.filter(function(w) { return hay.indexOf(' ' + normalizeVaultText_(w) + ' ') >= 0; }).length; };
theirs48.sort(function(a, b) { return score(b) - score(a) || a.rowNumber - b.rowNumber; });
vaultPickFromRows_(sender, theirs48, 'I found no exact match for that. Here is what I have for ' + theirs48[0].person + ' (closest first). Reply with a number:', false);
return;
}
} catch (pickErr48) { logCatch_('handleVaultLookup_notfound_pick', pickErr48); }
const hint48 = vaultDocumentHint_(ss, criteria);
sendWhatsAppMessage_(sender, 'No matching active record was found.' + (hint48 || '\n\nTry the person and the item, for example “Asha HDFC account number” or “Meena gmail password”. Send HELP to see what I can look up. Your PIN is still valid.'));
return;
}
if (result.status === 'AMBIGUOUS') {
const pendingKey = 'VAULT_PENDING_' + sha256Hex_(cleanPhone_(sender)).slice(0, 32);
CacheService.getScriptCache().put(pendingKey, JSON.stringify({
criteria: criteria,
question: String(result.message || ''),
options: result.options || [],
total: result.total || 0,
at: Date.now()
}), 600);
// This is still the same retrieval, not a second request. Keep its
// one-use PIN authorization alive while the user answers the clarification.
// The next handleVaultLookup_ consumes it if the lookup is resolved; a
// separate new lookup still needs a fresh PIN.
const onceKey = 'VAULT_ONCE_' + sha256Hex_(cleanPhone_(sender)).slice(0, 32);
CacheService.getScriptCache().put(onceKey, '1', 300);
appendWebhookLog_('VAULT_CLARIFICATION_PENDING', 'Vault lookup requires one additional criterion', 'criteriaFields=' + Object.keys(criteria || {}).filter(function(k){ return k !== 'value' && k !== 'recordValue'; }).join(','), sender, '', null);
sendWhatsAppMessage_(sender, vaultOptionsMenu_(result.message, result.options, result.total));
return;
}

let reply;
const docRows = result.records.filter(function(r) { return r.docRow; }).map(function(r) { return r.docRow; }).slice(0, 3);
if (criteria.docsOnly) {
// Guided menu, "picture/PDF only": no value text is built or sent.
if (!docRows.length) { sendWhatsAppMessage_(sender, 'No picture or PDF is stored for that record. Send “give me the menu” to pick another. Your PIN is still valid.'); return; }
reply = '📎 Sending the stored ' + (docRows.length === 1 ? 'file' : docRows.length + ' files') + ' for ' + vaultOptionLabel_(result.records[0]) + '.';
} else try { reply = formatVaultResponse_(result.records); }
catch (err) {
if (docRows.length && /Plaintext delivery is prohibited/.test(String(err && err.message || err))) {
// The value itself is protected, but the record has a stored file: send the file, never the value.
reply = '📎 I will send the stored ' + (docRows.length === 1 ? 'document' : docRows.length + ' documents') + ' for this record. The typed value is not sent on WhatsApp.';
} else if (docRows.length) {
// The value cannot be sent safely (bad token / protected type) but a file is stored: send the file, log the data problem for the owner.
appendWebhookLog_('VAULT_RESPONSE_ERROR', 'formatVaultResponse_ rejected response; sending the stored file only', '', sender, '', err);
reply = '📎 The typed value for this record cannot be sent on WhatsApp (check its Encrypted flag, token or category in PASSWORD_VAULT). Here is the stored file.';
} else {
appendWebhookLog_('VAULT_RESPONSE_ERROR', 'formatVaultResponse_ rejected response', '', sender, '', err);
console.error('Vault response rejected; error recorded in WebhookLogs.');
sendWhatsAppMessage_(sender, /Plaintext delivery is prohibited/.test(String(err && err.message || err))
? 'This record is stored unencrypted, but its RecordCategory (' + String(result.records[0] && result.records[0].category || '').slice(0, 30) + ') is a protected type, so I will not send it. In PASSWORD_VAULT either set RecordCategory to OTHER (for non-secret values such as a locker number) or encrypt the value and set Encrypted = Yes.'
: 'The matching record could not be sent safely. Check its Encrypted flag, encrypted-token format, and response size.');
return;
}
}

const missingFile52 = result.records.filter(function(r) { return r.noFile; });
if (missingFile52.length && !criteria.docsOnly) reply += '\n\n' + noFileNotice_(missingFile52.length, !missingFile52.some(function(r) { return r.noColumn; }));
if (missingFile52.length && criteria.docsOnly && !docRows.length) { sendWhatsAppMessage_(sender, noFileNotice_(missingFile52.length, !missingFile52.some(function(r) { return r.noColumn; }))); return; }

if (!isAuthenticatedSender_(sender, cache)) {
sendWhatsAppMessage_(sender, '🔒 Your session is no longer active. Authenticate again before retrieving records.');
return;
}

if (!consumeFreshVaultPin_(sender)) {
cache.put(resumeKey, JSON.stringify({criteria: criteria, at: Date.now()}), 600);
sendWhatsAppMessage_(sender, '🔒 For this vault retrieval, send PIN followed by your PIN. I will resume your pending lookup automatically after verification.');
return;
}
appendWebhookLog_('VAULT_LOOKUP_MATCHED', 'Authorized vault lookup matched records', 'recordCount=' + result.records.length + '; categories=' + result.records.map(function(r){return String(r.category || '').slice(0,40);}).join(',').slice(0,300) + '; recordIds=' + result.records.map(function(r){return String(r.id || r.recordId || '').slice(0,60);}).join(',').slice(0,500), sender, '', null);
let sent = false;
try { VAULT_VALUE_REPLY_ = true; sent = sendWhatsAppMessage_(sender, reply); }
catch (err) { appendWebhookLog_('VAULT_DELIVERY_ERROR', 'WhatsApp delivery threw during vault response', '', sender, '', err); console.error('Vault WhatsApp delivery failed; error recorded in WebhookLogs.'); }
if (sent) { docRows.forEach(function(d) { try { deliverVaultDocument_(sender, d); } catch (err) { logCatch_('handleVaultLookup_doc', err); } }); }
if (!sent) { appendWebhookLog_('VAULT_DELIVERY_FAILED', 'Vault response send returned false', 'See WHATSAPP_DELIVERY_ERROR immediately before this event for HTTP details', sender, '', null); securityEvent_('VAULT_DELIVERY_FAILED', 'Vault response delivery failed', sender, false); }
}

/**
* Backwards-compatible command:
* PASSWORD Netflix
* PASSWORD Gmail
* PASSWORD HDFC
*/
function handlePasswordRequest_(sender, requestedService, ss) {
const cache = CacheService.getScriptCache();
if (!peekFreshVaultPin_(sender)) { // v19.71: only look at the PIN here; it is used up right before the password is sent (a typo or ambiguous service must not cost a PIN)
sendWhatsAppMessage_(sender, '🔒 For every password retrieval, send PIN followed by your PIN, then repeat PASSWORD followed by the service name.');
securityEvent_('PASSWORD_FRESH_PIN_REQUIRED', 'Password retrieval blocked without fresh PIN authorization', sender, false);
return;
}
const senderHash = sha256Hex_(sender).slice(0, 32);
const sessionKey = 'AUTH_' + senderHash;
const lockKey = 'PIN_LOCK_' + senderHash;

if (!isAllowedPhone_(sender) && cache.get(lockKey)) {
sendWhatsAppMessage_(sender, '🔒 Access is temporarily locked. Try again later.');
return;
}
if (!isAuthenticatedSender_(sender, cache)) {
sendWhatsAppMessage_(sender, '🔒 Password retrieval requires authentication. Send PIN followed by your PIN.');
securityEvent_('PASSWORD_ACCESS_DENIED', 'Unauthenticated password retrieval attempt for ' + logPhone_(sender), sender, false);
return;
}

const service = String(requestedService || '').trim();
if (!service || service.length > 150 || /[\r\n\u0000-\u001F]/.test(service)) {
sendWhatsAppMessage_(sender, 'Please specify a service, for example: PASSWORD Netflix');
return;
}

let result;
try {
result = lookupVaultRecords_(ss, {
recordCategory: 'PASSWORD', recordDetails: '', provider: '', person: '',
accountLabel: '', familyWide: false, searchTerm: service
});
} catch (err) {
appendWebhookLog_('PASSWORD_LOOKUP_ERROR', 'lookupVaultRecords_ failed for PASSWORD command', '', sender, '', err);
console.error('Password lookup failed; error recorded in WebhookLogs.');
sendWhatsAppMessage_(sender, 'The password lookup could not be completed safely. Check the vault schema and record configuration.');
return;
}

if (result.status === 'NOT_FOUND') {
sendWhatsAppMessage_(sender, 'No matching active password record was found.');
return;
}
if (result.status === 'AMBIGUOUS') {
sendWhatsAppMessage_(sender, 'Multiple password records match. Please specify the person or account label.');
return;
}

let reply;
try {
reply = formatVaultResponse_(result.records);
} catch (err) {
appendWebhookLog_('PASSWORD_RESPONSE_ERROR', 'formatVaultResponse_ rejected PASSWORD response', '', sender, '', err);
console.error('Password response rejected; error recorded in WebhookLogs.');
sendWhatsAppMessage_(sender, 'The password record could not be sent safely. Check its Encrypted flag and encrypted-token format.');
return;
}

if (!isAuthenticatedSender_(sender, cache)) {
sendWhatsAppMessage_(sender, '🔒 Your session is no longer active. Authenticate again before retrieving a password.');
return;
}

if (!consumeFreshVaultPin_(sender)) {
sendWhatsAppMessage_(sender, '🔒 That PIN approval was already used. Send PIN followed by your PIN, then repeat PASSWORD followed by the service name.');
return;
}
let sent = false;
try { VAULT_VALUE_REPLY_ = true; sent = sendWhatsAppMessage_(sender, reply); }
catch (err) { appendWebhookLog_('PASSWORD_DELIVERY_ERROR', 'WhatsApp delivery threw during PASSWORD response', '', sender, '', err); console.error('Password delivery failed; error recorded in WebhookLogs.'); }

appendWebhookLog_('PASSWORD_LOOKUP_MATCHED', 'Authorized password lookup matched records', 'recordCount=' + result.records.length + '; categories=' + result.records.map(function(r){return String(r.category || '').slice(0,40);}).join(',').slice(0,300) + '; recordIds=' + result.records.map(function(r){return String(r.id || r.recordId || '').slice(0,60);}).join(',').slice(0,500), sender, '', null);
if (sent) {
securityEvent_('PASSWORD_RECORD_SENT', 'Password record delivered for service ' + service.slice(0, 80), sender, false);
} else {
securityEvent_('PASSWORD_RECORD_SEND_FAILED', 'Password record delivery failed for service ' + service.slice(0, 80), sender, false);
}
}

