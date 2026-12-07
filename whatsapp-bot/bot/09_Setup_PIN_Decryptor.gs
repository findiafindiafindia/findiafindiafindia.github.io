/* ========================================================================== */
/* PIN SETUP */
/* ========================================================================== */

/**
* ONE-TIME SETUP:
* 1. Set SETUP_PIN_ONCE to a PIN or passphrase of at least 12 characters (letters, digits, symbols; no spaces; capitals matter).
* 2. Run setupHashFinancialPin() manually.
* 3. FINANCIAL_PIN_HASH is written and SETUP_PIN_ONCE is deleted.
*/
function setupHashFinancialPin() {
const p = props_();
const pin = p.getProperty('SETUP_PIN_ONCE');

if (!pin || !/^\S{12,}$/.test(pin)) {
throw new Error(
'Set SETUP_PIN_ONCE to a PIN or passphrase of at least 12 characters, with no spaces, first.'
);
}

p.setProperty('FINANCIAL_PIN_HASH', sha256Hex_(pin));
p.deleteProperty('SETUP_PIN_ONCE');

console.log('PIN hash stored. SETUP_PIN_ONCE deleted.');
}

/* ========================================================================== */
/* INITIALIZATION */
/* ========================================================================== */

/** Run manually once to create audit tabs and verify configuration. */
function initializeSecuritySheets() {
const ss = spreadsheet_();

getOrCreateSheet_(
ss,
CFG.LOG_SHEET,
[
'Timestamp',
'Event Type',
'Description',
'Actor Masked',
'Alert Attempted'
]
);

if (activityLogOn_(ss)) ensureActivitySheet_(ss);
else getOrCreateSheet_(
ss,
CFG.WEBHOOK_LOG_SHEET,
[
'Timestamp', 'Event', 'Context', 'Sender Masked', 'Message ID Hash',
'Details', 'Error Message', 'Stack Trace'
]
);

getOrCreateSheet_(
ss,
CFG.EXPENSE_SHEET,
EXPENSE_HEADERS_.slice()
);

console.log('Security sheets initialized. No credentials were sent.');
}

/**
* Creates fresh vault sheets without overwriting existing records.
* If an existing sheet has different headers, correct it manually.
*/
/** Local intent-only normalisation for common Indian-English/Hinglish expense wording. The original text is retained for extraction, logging and confirmation. */
function normalizeExpenseIntentText_(text) {
let t = String(text || '').trim().toLowerCase();
const pairs = [
[/\b(kitna|kitne|kitni)\s+(?:kharch|kharcha|paise|paisa)\s+(?:hua|huye|hue|kiye|kiya)\b/g, 'how much did we spend'],
[/\bkharch(?:a)?\s+(?:kitna|kitne|kitni)\s+(?:hua|huye|hue)\b/g, 'how much did we spend'],
[/\bkharch(?:a)?\s+(?:kiya|kiye|ki|hua|huye|hue|kar diya)\b/g, 'spent'],
[/\b(kharida|kharidi|kharide|khareeda|khareedi)\b/g, 'bought'],
[/\b(payment|paise)\s+(?:kiya|kiye|diya|diye)\b/g, 'paid'],
[/\bmaine\b|\bhumne\b/g, ' '],
[/\baaj\b/g, ' today '],
[/\bsabzi|sabji|sabzee\b/g, 'vegetables'],
[/\bdoodh\b/g, 'milk'],
[/\bdawai|dawa\b/g, 'medicine'],
[/\bbijli\s+bill\b/g, 'electricity bill'],
[/\bkharcha\b/g, 'expense']
];
 pairs.forEach(function(p) { t = t.replace(p[0], p[1]); });
return t.replace(/\s+/g, ' ').trim();
}

function classifyIntentDeterministically_(text) {
const original = String(text || '').trim();
const t = normalizeExpenseIntentText_(original);
if (!t) return 'AMBIGUOUS';

// General advice about password tools/security is not a request to retrieve a stored secret.
if (/\b(password manager|create a strong password|make a strong password|password security|how to choose a password)\b/i.test(t) && !new RegExp(String.raw`\b(my|our|family|` + personNameRegexSource_() + String.raw`)\b`, 'i').test(t) && !/\b(retrieve|look up|lookup|show me|send me|what is my|what's my)\b/i.test(t)) return null;

// Explicit retrieval phrasing wins only when it actually asks for a stored record.
if (isDeterministicVaultLookupRequest_(original)) return 'VAULT_LOOKUP';
if (looksLikePrivateVaultRequest_(original) && /\b(what is|what's|show|find|get|retrieve|tell me|give me|send|look up|lookup|where is|which is)\b/i.test(t) &&
/\b(password|passcode|recovery code|backup code|aadhaar|aadhar|uid|pan number|policy number|insurance policy|renewal date|sum insured|account number|ifsc)\b/i.test(normalizePrivateVaultIntentText_(original))) return 'VAULT_LOOKUP';

// A statement with a monetary amount and an explicit past-tense/action verb is
// a log unless it is clearly asking a question or asking for aggregate history.
const hasAmount = /(?:₹\s*)?\b\d[\d,]*(?:\.\d{1,2})?\s*(?:k|lakh|lakhs|lac|lacs)?\b/i.test(t);
const question = /\?|\b(how much did|what did we spend|show me|list my|total expenses|spending summary|expense breakdown|how much have we)\b/i.test(t);
const aggregate = /\b(last month|previous month|this month|month to date|last week|this week|last year|this year|year to date|ytd|mtd|breakdown|summary|total expenses|recurring expenses|spending by category|last quarter|this quarter|(?:last|past) \d+ (?:months?|weeks?|days?)|fy\s*\d|financial year|this fy|last fy|so far|all time|q[1-4])\b/i.test(t);
const explicitExpenseVerb = /\b(i\s+)?(spent|paid|bought|purchased|ordered|cost me|expense was|expense of)\b/i.test(t);
const looksLikeQuestion = question || /^\s*(what|when|where|why|who|which|how much|how many|how did|how come|can you|could you|should i|is it|are there|do we|did we|have we|compare|list|show|tell me|give me)\b/i.test(t);
if (hasAmount && explicitExpenseVerb && !looksLikeQuestion && !aggregate) return 'EXPENSE_LOG';

// Item + amount is a likely expense, including shorthand such as Coffee 400,
// Coffee 2k, or school fees 1.5 lakh. Do not treat the amount as a year.
const yearQuery = /\b(expenses?|spending|spend|total|summary|breakdown|report)\b/i.test(t) && /\b(?:19|20)\d{2}\b/.test(t) && !/₹|\brs\.?\s*\d|\binr\b/i.test(t);
if (hasAmount && !looksLikeQuestion && !aggregate && !yearQuery && !/\b(password|recovery code|aadhaar|aadhar|pan number|policy number|account number)\b/i.test(t)) {
const e = deterministicSingleExpense_(t);
if (e || deterministicMultiExpense_(t) || /^\s*[\p{L}][\p{L}\s&'/-]{1,70}\s+(?:₹\s*)?\d[\d,]*(?:\.\d{1,2})?\s*(?:k|lakh|lakhs|lac|lacs)?\s*$/iu.test(t)) return 'EXPENSE_LOG';
}

if (looksLikeRankedQuestion_(t) && isExpenseQueryMessage_(t) && !/\b(password|policy number|account number)\b/i.test(t)) return 'EXPENSE_QUERY';
if (hasAmount && explicitExpenseVerb && aggregate && !looksLikeQuestion) return 'AMBIGUOUS';
if (/\bcompare\b/i.test(t) && /\b(month|year|week|quarter|fy)\b/i.test(t) && !/\b(password|policy|insurance|plan|fund|stock)\b/i.test(t)) return 'EXPENSE_QUERY';
// No real money amount in the message = a question about recorded spending, never something to ask the user about.
if (isExpenseQueryMessage_(t) && !hasRealAmount_(t)) return 'EXPENSE_QUERY';
if (isExpenseQueryMessage_(t) && (looksLikeQuestion || aggregate)) return 'EXPENSE_QUERY';
if (/\b(spent|paid|expense|expenses|spending|how much|total|breakdown)\b/i.test(t) && /\b(last month|this month|last year|this year|year to date|yesterday|today|from .+ to .+)\b/i.test(t)) return hasRealAmount_(t) ? 'AMBIGUOUS' : 'EXPENSE_QUERY';
return null;
}

function ensureIntentSheet_(ss, name, headers) {
let sh = ss.getSheetByName(name);
if (!sh) sh = ss.insertSheet(name);
if (sh.getLastRow() === 0) sh.appendRow(headers);
return sh;
}

function initializeIntentRoutingSheets_(ss) {
const examples = ensureIntentSheet_(ss, INTENT_EXAMPLES_SHEET_, ['ExampleID','ExampleMessage','ExpectedIntent','Status','PatternNotes','UpdatedAt','UpdatedBy']);
if (!activityLogOn_(ss)) ensureIntentSheet_(ss, INTENT_TEST_LOG_SHEET_, ['LogID','Timestamp','MessageReference','SafeMessageText','PredictedIntent','FinalIntent','Outcome','ReviewStatus','ClassifierVersion','ReviewNotes']);
const cfg = ensureIntentSheet_(ss, INTENT_CONFIG_SHEET_, ['ConfigKey','ConfigValue','Description','UpdatedAt','UpdatedBy']);
if (cfg.getLastRow() === 1) {
const now = new Date();
cfg.getRange(2,1,4,5).setValues([
['AI_FALLBACK_ENABLED','TRUE','Use AI only when deterministic routing is unresolved.',now,'system'],
['EXAMPLE_MAX_COUNT','30','Maximum approved examples included in classifier prompt.',now,'system'],
['AMBIGUITY_CACHE_SECONDS','600','Lifetime for sender-scoped clarification.',now,'system'],
['CLASSIFIER_VERSION',INTENT_CLASSIFIER_VERSION_,'Intent router version.',now,'system']
]);
}
if (examples.getLastRow() === 1) {
const now = new Date();
examples.getRange(2,1,6,7).setValues([
['SEED-001','Coffee 400','EXPENSE_LOG','APPROVED','Item + amount is a new expense; item vocabulary is open.',now,'system'],
['SEED-002','Paid 600 for lunch','EXPENSE_LOG','APPROVED','Explicit payment plus amount.',now,'system'],
['SEED-003','How much did we spend on badminton?','EXPENSE_QUERY','APPROVED','Ledger query; category can be any user-supplied term.',now,'system'],
['SEED-004','What is the ICICI health insurance policy number?','VAULT_LOOKUP','APPROVED','Request for stored private family record.',now,'system'],
['SEED-005','What is a good password manager?','GENERAL','APPROVED','General advice, not a stored credential request.',now,'system'],
['SEED-006','Spent 500 last month','AMBIGUOUS','APPROVED','Clarify whether this is a historical query or a late expense entry.',now,'system']
]);
}
}

function buildApprovedIntentExamplesForAi_(ss) {
const sh = ss.getSheetByName(INTENT_EXAMPLES_SHEET_);
if (!sh || sh.getLastRow() < 2) return 'No approved intent examples available.';
const rows = sh.getDataRange().getDisplayValues();
const out = [];
for (let i=1; i<rows.length && out.length<30; i++) {
const msg = String(rows[i][1] || '').trim();
const intent = String(rows[i][2] || '').trim().toUpperCase();
const status = String(rows[i][3] || '').trim().toUpperCase();
if (!msg || status !== 'APPROVED' || !['EXPENSE_LOG','EXPENSE_QUERY','VAULT_LOOKUP','GENERAL','AMBIGUOUS'].includes(intent)) continue;
const promptIntent = intent;
out.push('- ' + msg.slice(0,160) + ' => ' + promptIntent + (rows[i][4] ? ' (' + String(rows[i][4]).slice(0,120) + ')' : ''));
}
return 'Approved intent examples (patterns, not a closed vocabulary):\n' + (out.length ? out.join('\n') : 'None');
}

function safeIntentLogMessage_(text) {
const t = String(text || '').trim();
if (/^\s*PIN(?:\s|$)/i.test(t) || pinLeakedInText_(t) || looksLikeSensitiveUserMessage_(t) || looksLikeEncryptedVaultRecord_(t) || /\b(password|passcode|secret key|decryption key|financial pin|account number)\b/i.test(t)) return '[REDACTED-SENSITIVE-INTENT]';
return t.slice(0,180);
}

function logIntentDecision_(ss, messageId, text, predicted, finalIntent, outcome, reviewStatus) {
try {
if (activityLogOn_(ss)) {
appendActivityRow_(ss, {Timestamp: new Date(), Kind: 'INTENT', LogID: Utilities.getUuid(), MessageReference: String(messageId || '').slice(0,100), SafeMessageText: sanitizeSheetText_(safeIntentLogMessage_(text)), PredictedIntent: predicted, FinalIntent: finalIntent, Outcome: outcome, ReviewStatus: reviewStatus, ClassifierVersion: INTENT_CLASSIFIER_VERSION_});
return;
}
const sh = ensureIntentSheet_(ss, INTENT_TEST_LOG_SHEET_, ['LogID','Timestamp','MessageReference','SafeMessageText','PredictedIntent','FinalIntent','Outcome','ReviewStatus','ClassifierVersion','ReviewNotes']);
sh.appendRow([Utilities.getUuid(), new Date(), String(messageId || '').slice(0,100), sanitizeSheetText_(safeIntentLogMessage_(text)), predicted, finalIntent, outcome, reviewStatus, INTENT_CLASSIFIER_VERSION_, '']);
} catch (e) { console.warn('Intent decision logging skipped: ' + e); }
}

function isExpenseRecurringValue_(value, bucket, category) {
const s = String(value == null ? '' : value).trim().toLowerCase();
if (['yes','true','1','y'].indexOf(s) >= 0 || value === true) return true;
if (['no','false','0','n'].indexOf(s) >= 0 || value === false) return false;
// Match answerExpenseQuery_ compatibility rule: older rows may not have an
// explicit IsRecurring value, so infer from BudgetBucket unless Tax.
return String(bucket || '').trim().toLowerCase() === 'recurring' && String(category || '').trim().toLowerCase() !== 'tax';
}

function initializeVaultSheets_() {
const ss = spreadsheet_();

getOrCreateSheet_(ss, 'PASSWORD_VAULT', vaultHeaders_());

if (!aliasesSheet_(ss)) {
getOrCreateSheet_(
ss,
'VAULT_ALIASES',
['CanonicalPerson', 'Alias']
);
}
initializeIntentRoutingSheets_(ss);

console.log(
'Vault sheets initialized. Existing records were not overwritten.'
);
}

function initializeIntentRoutingSheets() { initializeVaultSheets_(); }

/** Run manually to send a harmless test alert to whitelisted numbers. */
function testSecurityAlert() {
alertSecurityContacts_(
'TEST_ALERT',
'Manual security alert test. No unauthorized access occurred.'
);
}

/* ========================================================================== */
/* ENCRYPTED RECORD VALIDATION AND DECRYPTER URL */
/* ========================================================================== */

/**
* Expected format:
* v1$BASE64URL_SALT$BASE64URL_IV$BASE64URL_CIPHERTEXT
*
* Structural validation only. This function does not decrypt or authenticate
* the ciphertext; the decryptor must verify the AES-GCM authentication tag.
*/
function isValidFamilyEncryptedRecord_(record) {
if (typeof record !== 'string') return false;

const token = record.trim();

if (!token || token.length > 3000) return false;

const parts = token.split('$');

if (parts.length !== 4 || parts[0] !== 'v1') {
return false;
}

const base64UrlPattern = /^[A-Za-z0-9_-]+$/;

const salt = parts[1];
const iv = parts[2];
const ciphertext = parts[3];

if (!base64UrlPattern.test(salt)) return false;
if (!base64UrlPattern.test(iv)) return false;
if (!base64UrlPattern.test(ciphertext)) return false;

if (salt.length < 16 || salt.length > 100) return false;
if (iv.length < 12 || iv.length > 40) return false;
if (ciphertext.length < 20) return false;

return true;
}

/**
 * Detect an encrypted vault record pasted into ordinary chat, ANYWHERE in the text (v19.84).
 * Real case: the owner pasted my whole "Family vault results" reply back; the record sat after "1. Name - Type - PAN",
 * so the old start-of-text check missed it and the message was saved as a Rs 1 "Home" expense with the record inside.
 * Also catches the bot's own vault banner / decrypter instructions pasted back.
 */
function looksLikeEncryptedVaultRecord_(text) {
const t = String(text || '');
if (/^\s*v1\$/i.test(t)) return true;
if (/(?:^|[^A-Za-z0-9])v1\$[A-Za-z0-9_-]{6,}\s*\$[A-Za-z0-9_-]{6,}\s*\$[A-Za-z0-9_-]{6,}/.test(t)) return true;
if (/\bv1\$[A-Za-z0-9_-]{16,}\$/.test(t)) return true;
return /family vault results|copy the complete encrypted record|family decrypter/i.test(t);
}

function getFamilyDecryptorUrl_() {
const url = String(
prop_('DRIVE_LINK_DECRYPTOR', false) || ''
).trim();

if (!url) return '';

// Accept only the two explicitly approved family decryptor links.
// Exact matching prevents arbitrary TinyURL links from being trusted.
const approvedUrls = decryptorLinks_().all.concat(decryptorLinks_().all.map(function(u) { return u.replace(/\/+$/, ''); }));
if (approvedUrls.indexOf(url) === -1) {
console.warn('Decryptor URL rejected: not an approved family decryptor URL.');
return '';
}

return pickDecryptorUrl_();
}

/**
* v19.64: preference order TinyURL -> GitHub page -> Apps Script link. A link is only used if it is
* checked as working (TinyURL must also redirect to your GitHub page or your script page). The choice is remembered for an hour.
* Only these three exact links can ever be returned. DRIVE_LINK_DECRYPTOR (if set to an approved link) switches the feature on.
*/
/** The three decrypter links come from script properties (any may be empty): DECRYPTOR_URL_SHORT (e.g. a short link), DECRYPTOR_URL_PAGE (e.g. a GitHub page), DECRYPTOR_URL_SCRIPT (your Apps Script page). Only https links are accepted. */
function decryptorLinks_() {
const get = function(n) { let v = ''; try { v = String(prop_(n, false) || '').trim(); } catch (caught_) { v = ''; } return /^https:\/\//i.test(v) ? v : ''; };
const tiny = get('DECRYPTOR_URL_SHORT'), page = get('DECRYPTOR_URL_PAGE'), script = get('DECRYPTOR_URL_SCRIPT');
return {tiny: tiny, page: page, script: script, all: [tiny, page, script].filter(Boolean)};
}

function pickDecryptorUrl_() {
const links = decryptorLinks_();
const TINY = links.tiny, PAGE = links.page, SCRIPT = links.script;
const cache = CacheService.getScriptCache();
try { const c = cache.get('DECRYPTOR_URL_V1'); if (c && links.all.indexOf(c) >= 0) return c; } catch (_) {}
let chosen = '';
let tinyProblem = '';
if (TINY) {
try {
const r = UrlFetchApp.fetch(TINY, {method: 'get', followRedirects: false, muteHttpExceptions: true});
const code = r.getResponseCode();
const hdrs = r.getHeaders() || {};
const loc = String(hdrs.Location || hdrs.location || '');
const target = loc.replace(/\/+$/, '');
if (code >= 300 && code < 400 && [PAGE, SCRIPT].filter(Boolean).some(function(u) { return target === u.replace(/\/+$/, ''); })) chosen = TINY; // the short link may point at either of your own two pages
else tinyProblem = 'HTTP ' + code + (loc ? ' redirecting somewhere unexpected' : '');
} catch (err) { tinyProblem = 'not reachable'; }
}
if (!chosen && PAGE) {
try {
const g = UrlFetchApp.fetch(PAGE, {method: 'get', followRedirects: true, muteHttpExceptions: true});
if (g.getResponseCode() === 200) chosen = PAGE;
} catch (err) { logCatch_('pickDecryptorUrl_github', err); }
}
if (!chosen) chosen = SCRIPT || PAGE || TINY;
if (TINY && chosen !== TINY) {
try { appendWebhookLog_('DECRYPTOR_LINK_FALLBACK', 'Using ' + (chosen === PAGE ? 'the GitHub decrypter link' : 'the Apps Script decrypter link'), 'TinyURL check: ' + (tinyProblem || 'ok'), '', '', null); } catch (_) {}
try { alertOwnerFailure_('DECRYPTOR_LINK_FALLBACK', 'TinyURL decrypter link failed its check (' + tinyProblem + '). Family now gets ' + (chosen === PAGE ? 'the GitHub link' : 'the Apps Script link') + '.'); } catch (_) {}
}
if (chosen) { try { cache.put('DECRYPTOR_URL_V1', chosen, 3600); } catch (_) {} }
return chosen;
}
function initializeVaultSheets() {
initializeVaultSheets_();
}

const WEBHOOK_LOG_HEADERS_ = Object.freeze(['Timestamp', 'Sender Number', 'Message Type', 'Message ID', 'Message Received', 'Error Type', 'Error Message', 'Stack Trace', 'Event', 'Context', 'Sender Masked', 'Message ID Hash', 'Details']);
// Message being processed right now (type + text), so every log row for it shows what was received.
let LOG_MSG_ = null;
let WEBHOOK_SHEET_MEMO_ = null;
let WEBHOOK_SHEET_MODE_ = false;

/**
* Append one diagnostic row to WebhookLogs. Fast path: after the header check has
* passed once (cached 6h) a log write is a single appendRow. Never throws.
*/
/** Records a caught-and-handled error in WebhookLogs so it can be debugged later. Never throws. */
function logCatch_(where, err, extra) {
try { appendWebhookLog_('CAUGHT_ERROR', 'Handled error in ' + String(where || 'unknown').slice(0, 80), String(extra || ''), '', '', err); } catch (_) {}
}

/**
* v19.85 (real bug seen in the log sheet): internal events pass the word 'system' as the sender, and the Sender Number column
* then received just "+", which Google Sheets reads as a formula -> #ERROR!. A sender with no digits is now written blank.
*/
function logSenderOrBlank_(sender) {
const s = String(sender === undefined || sender === null ? '' : sender);
return /\d/.test(s) ? s : '';
}

function appendWebhookLog_(eventName, context, details, sender, messageId, error) {
sender = logSenderOrBlank_(sender);
try {
const ss = spreadsheet_();
const actOn = activityLogOn_(ss);
const name = actOn ? ACTIVITY_SHEET_ : (CFG.WEBHOOK_LOG_SHEET || 'WebhookLogs');
const wantHeaders = actOn ? ACTIVITY_HEADERS_ : WEBHOOK_LOG_HEADERS_;
const hdrKey = actOn ? 'WL_HEADERS_v4A' : 'WL_HEADERS_v3';
const cache = CacheService.getScriptCache();
let sh = WEBHOOK_SHEET_MEMO_;
if (sh && WEBHOOK_SHEET_MODE_ !== actOn) sh = null;
let headers = null;
try {
const cachedHeaders = cache.get(hdrKey);
if (cachedHeaders) headers = JSON.parse(cachedHeaders);
} catch (_) { headers = null; }

if (!sh || !headers) {
sh = ss.getSheetByName(name);
if (!sh) sh = ss.insertSheet(name);
if (sh.getLastRow() === 0) {
sh.getRange(1, 1, 1, wantHeaders.length).setValues([wantHeaders.slice()]);
} else {
const width = Math.max(1, sh.getLastColumn());
const existing = sh.getRange(1, 1, 1, width).getDisplayValues()[0].map(function(h) { return String(h || '').trim(); });
const missing = wantHeaders.filter(function(h) { return existing.indexOf(h) < 0; });
if (missing.length) sh.getRange(1, width + 1, 1, missing.length).setValues([missing]);
}
headers = sh.getRange(1, 1, 1, sh.getLastColumn()).getDisplayValues()[0].map(function(h) { return String(h || '').trim(); });
try { cache.put(hdrKey, JSON.stringify(headers), 21600); } catch (_) {}
WEBHOOK_SHEET_MEMO_ = sh;
WEBHOOK_SHEET_MODE_ = actOn;
}

const values = new Array(headers.length).fill('');
const set = function(k, v) { const i = headers.indexOf(k); if (i >= 0) values[i] = v; };
const errMessage = scrubSecrets_(error && error.message ? String(error.message) : (error ? String(error) : ''));
const stack = scrubSecrets_(error && error.stack ? String(error.stack) : '');
set('Timestamp', now_());
set('Kind', 'WEBHOOK');
set('Event', sanitizeSheetText_(String(eventName || 'EVENT').slice(0, 100)));
set('Context', sanitizeSheetText_(scrubSecrets_(context).slice(0, 500)));
set('Sender Masked', sender ? logPhone_(sender) : ''); // v19.75: legacy column name, now the full number (like Sender Number)
set('Message ID Hash', messageId ? sha256Hex_(String(messageId)).slice(0, 20) : '');
set('Sender Number', sender ? '+' + cleanPhone_(sender) : '');
set('Message ID', messageId ? String(messageId).slice(0, 200) : '');
if (LOG_MSG_ && (!messageId || !LOG_MSG_.id || LOG_MSG_.id === String(messageId))) {
set('Message Type', LOG_MSG_.type || '');
set('Message Received', sanitizeSheetText_(String(LOG_MSG_.text || '').slice(0, 2000)));
}
set('Error Type', error ? String(error.name || 'Error').slice(0, 60) : '');
set('Details', sanitizeSheetText_(scrubSecrets_(details).slice(0, 2000)));
set('Error Message', sanitizeSheetText_(errMessage.slice(0, 2000)));
set('Stack Trace', sanitizeSheetText_(stack.slice(0, 5000)));
sh.appendRow(values);
} catch (loggingError) {
// If the spreadsheet itself is unavailable, WebhookLogs cannot record its own failure.
WEBHOOK_SHEET_MEMO_ = null;
console.error('WEBHOOKLOGS_WRITE_FAILURE event=' + String(eventName || 'EVENT') + ' context=' + String(context || '').slice(0, 300) + ' error=' + String(loggingError && loggingError.message || loggingError));
}
}

function logWebhookError_(error, context, sender, messageId) {
appendWebhookLog_('WEBHOOK_INTERNAL_ERROR', context || 'Unhandled processing error', '', sender, messageId, error);
}

/** Manual regression helper: verifies alias extraction only; never reads vault values. */

/** Local regression smoke tests; no live sheet writes, vault values, or API calls. */

function testV1984RoutingAndLanguage_() {
assertEq_('pan kitchen false vault', isDeterministicVaultLookupRequest_('Frying pan 450'), false);
assertEq_('pan fee false vault', isDeterministicVaultLookupRequest_('PAN card fee 450'), false);
// (family-name test omitted in the shareable package)
assertEq_('cooking pan category', (deterministicSingleExpense_('Frying pan 450') || {}).category, 'Home');
assertEq_('PAN application fee category', (deterministicSingleExpense_('PAN card fee 450') || {}).category, 'Tax');
assertEq_('hinglish groceries intent', classifyIntentDeterministically_('Maine groceries pe 500 kharch kiye'), 'EXPENSE_LOG');
assertEq_('hinglish groceries deterministic save', JSON.stringify((function(){const x=deterministicSingleExpense_('Maine groceries pe 500 kharch kiye');return x&&[x.amount,x.category];})()), JSON.stringify([500,'Groceries']));
assertEq_('hinglish milk intent', classifyIntentDeterministically_('Aaj 650 doodh kharida'), 'EXPENSE_LOG');
assertEq_('hinglish milk deterministic save', JSON.stringify((function(){const x=deterministicSingleExpense_('Aaj 650 doodh kharida');return x&&[x.amount,x.category,x.expenseDate];})()), JSON.stringify([650,'Groceries',extractExpenseDate_('today')]));
assertEq_('hinglish query intent', classifyIntentDeterministically_('Groceries par kitna kharch hua?'), 'EXPENSE_QUERY');
assertEq_('password advice stays general', classifyIntentDeterministically_('What is a good password manager?'), null);
assertEq_('pan card fee no amount not vault', isDeterministicVaultLookupRequest_('PAN card fee'), false);
assertEq_('frying pan without amount not vault', isDeterministicVaultLookupRequest_('Buy a frying pan'), false);
// (family-name test omitted in the shareable package)
assertEq_('password manager advice not broad vault', isBroadVaultLookupRequest_('What is a good password manager?'), false);
assertEq_('tonight 9 parsed 21h', parseReminderText_('Remind me tonight at 9 to call home', '2026-11-04', {alex:'Alex'}, '10:00').time, '21:00');
assertEq_('natural command retained', naturalReminderRewrite_('Remind me tomorrow to call home'), 'Remind me tomorrow to call home');
assertEq_('agenda tomorrow', reminderAgendaQuery_('What do I have tomorrow?', '2026-11-04').iso, '2026-11-05');
assertEq_('agenda next Friday', reminderAgendaQuery_('What do we have next Friday?', '2026-11-04').iso, '2026-11-06');
assertEq_('timed fallback before time', reminderDueForMode_({row:{time:'17:00'},daysLeft:0}, 'daily', false, '10:00'), false);
assertEq_('timed fallback after time', reminderDueForMode_({row:{time:'17:00'},daysLeft:0}, 'daily', false, '17:01'), true);
assertEq_('timed trigger owns item', reminderDueForMode_({row:{time:'17:00'},daysLeft:0}, 'daily', true, '17:01'), false);
assertEq_('no time daily item', reminderDueForMode_({row:{time:''},daysLeft:0}, 'daily', true, '10:00'), true);
return true;
}

function testV15IntentRegression_() {
const cases = [
['Paid health insurance premium 25000', 'EXPENSE_LOG'],
['Frying pan 450', 'EXPENSE_LOG'],
['I spent 1200 on groceries', 'EXPENSE_LOG'],
['Spent Rs 500 on lunch', 'EXPENSE_LOG'],
['What is a good password manager?', null],
["What's Amma Gmail password?", 'VAULT_LOOKUP'],
['How much did we spend on badminton this month?', 'EXPENSE_QUERY'],
['school fees 1.5 lakh', 'EXPENSE_LOG'],
['Spent 500 last month', 'AMBIGUOUS'],
['What is Asha Aadhaar number?', 'VAULT_LOOKUP'],
['Pan 450', 'EXPENSE_LOG'],
['PAN card fee 450', 'EXPENSE_LOG'],
['Frying pan 450 UPI', 'EXPENSE_LOG'],
['Maine groceries pe 500 kharch kiye', 'EXPENSE_LOG'],
['Aaj 650 doodh kharida', 'EXPENSE_LOG'],
['Groceries par kitna kharch hua?', 'EXPENSE_QUERY']
];
const results = cases.map(function(c) {
const got = classifyIntentDeterministically_(c[0]);
return {message:c[0], expected:c[1], actual:got, pass:got === c[1]};
});
const failures = results.filter(function(r){return !r.pass;});
if (failures.length) throw new Error('v15 regression failures: ' + JSON.stringify(failures));
return results;
}

/**
* Updates LED_STATUS expense metrics from expenses_ai.
*
* B4 = total recurring expenses in the previous 12 complete months
* B38 = average monthly recurring expenses (B4 / 12)
* B39 = recurring expenses in the previous complete calendar month
*
* Uses the existing expense headers and recurring-expense helper
* already present in the project.
*/

function updateLedStatusExpenses() { return triggerGuard_('updateLedStatusExpenses', updateLedStatusExpensesCore_); }

function updateLedStatusExpensesCore_() {
const ss = spreadsheet_();
const expenseSheet = ss.getSheetByName(CFG.EXPENSE_SHEET);
const ledSheet = ss.getSheetByName(CFG.LED_SHEET);

if (!expenseSheet) {
throw new Error('Missing sheet: ' + CFG.EXPENSE_SHEET);
}
if (!ledSheet) {
throw new Error('Missing sheet: ' + CFG.LED_SHEET);
}

const tz = IST_TZ_;
const today = todayIst_();

// Start of the current calendar month.
const currentMonthStart = isoMonthStart_(today);

// Start of the previous calendar month.
const previousMonthStart = isoAddMonths_(currentMonthStart, -1);

// Start of the current rolling 12 complete-month window.
const rollingStart = isoAddMonths_(currentMonthStart, -12);

// Start of the previous rolling 12 complete-month window.
const previousRollingStart = isoAddMonths_(currentMonthStart, -24);

// Read expense data. Header matching avoids relying on column positions.
ensureExpenseHeaders_(expenseSheet);

const lastRow = expenseSheet.getLastRow();
const lastCol = expenseSheet.getLastColumn();

let rolling12Total = 0;
let previousRolling12Total = 0;
let lastMonthTotal = 0;

if (lastRow >= 2 && lastCol >= 1) {
const headers = expenseSheet
.getRange(1, 1, 1, lastCol)
.getDisplayValues()[0]
.map(function(h) { return String(h || '').trim(); });

const col = {};
headers.forEach(function(h, i) { col[h] = i; });

if (col.ExpenseDate === undefined || col.Amount === undefined) {
throw new Error(
'expenses_ai must contain ExpenseDate and Amount headers.'
);
}

const rows = expenseSheet
.getRange(2, 1, lastRow - 1, lastCol)
.getValues();

rows.forEach(function(row) {
const rawDate = row[col.ExpenseDate] instanceof Date
? Utilities.formatDate(row[col.ExpenseDate], tz, 'yyyy-MM-dd')
: String(row[col.ExpenseDate] || '').slice(0, 10);

const date = normalizeExpenseDate_(rawDate);
const amount = Number(row[col.Amount]);

if (
!date ||
!Number.isFinite(amount) ||
amount <= 0
) {
return;
}

// Include only recurring expenses in the Recurring budget bucket.
const category = col.Category !== undefined
? String(row[col.Category] || 'Miscellaneous')
: 'Miscellaneous';

const bucket = col.BudgetBucket !== undefined
? String(row[col.BudgetBucket] || '')
: '';

const recurringValue = col.IsRecurring !== undefined
? row[col.IsRecurring]
: '';

if (
!isExpenseRecurringValue_(recurringValue, bucket, category) ||
bucket.trim().toLowerCase() !== 'recurring'
) {
return;
}

// Current rolling 12 COMPLETE calendar months.
if (date >= rollingStart && date < currentMonthStart) {
rolling12Total += amount;
}

// Previous rolling 12 COMPLETE calendar months.
if (
date >= previousRollingStart &&
date < rollingStart
) {
previousRolling12Total += amount;
}

// Previous COMPLETE calendar month.
if (date >= previousMonthStart && date < currentMonthStart) {
lastMonthTotal += amount;
}
});
}

// Write numerical values, not formatted text.
ledSheet.getRange('B4').setValue(rolling12Total);
ledSheet.getRange('B38').setValue(rolling12Total / 12);
ledSheet.getRange('B39').setValue(lastMonthTotal);
ledSheet.getRange('H7').setValue(previousRolling12Total);

ledSheet.getRange('B4').setNumberFormat('₹#,##0');
ledSheet.getRange('B38:B39').setNumberFormat('₹#,##0');
ledSheet.getRange('H7').setNumberFormat('₹#,##0');

console.log(
'LED_STATUS updated. B4=' + rolling12Total +
', B38=' + (rolling12Total / 12) +
', B39=' + lastMonthTotal +
', H7=' + previousRolling12Total
);
}

/**
* Run once to install an automatic daily refresh.
* Replaces only triggers for updateLedStatusExpenses.
*/
function installLedStatusExpenseTrigger() {
ScriptApp.getProjectTriggers().forEach(function(trigger) {
if (
trigger.getHandlerFunction() === 'updateLedStatusExpenses'
) {
ScriptApp.deleteTrigger(trigger);
}
});

ScriptApp.newTrigger('updateLedStatusExpenses')
.timeBased()
.everyDays(1)
.atHour(0)
.nearMinute(10)
.inTimezone('Asia/Kolkata')
.create();

console.log('Daily LED_STATUS expense refresh trigger installed.');
}


/**
* Log retention. Prunes WebhookLogs (default keep 3 days), SecurityEvents (180),
* whatsapp_logs (30) and Intent_Test_Log (30). Safe to run any time; header rows are preserved.
* The original daily trigger (clearWebhookLogsDaily_) now calls this.
*/
function pruneAllLogs_() {
const ss = spreadsheet_();
const report = {};
const jobs = [
[CFG.WEBHOOK_LOG_SHEET || 'WebhookLogs', 'Timestamp', retentionDays_('WEBHOOK_LOG_RETENTION_DAYS', 90)],
[CFG.LOG_SHEET, 'Timestamp', retentionDays_('SECURITY_LOG_RETENTION_DAYS', 365)],
[CFG.DEBUG_SHEET || 'whatsapp_logs', 'Timestamp', retentionDays_('DEBUG_LOG_RETENTION_DAYS', 30)],
[INTENT_TEST_LOG_SHEET_, 'Timestamp', retentionDays_('INTENT_LOG_RETENTION_DAYS', 30)]
];
const actOn = activityLogOn_(ss);
if (actOn) {
try { report[ACTIVITY_SHEET_] = pruneActivityLog_(ss.getSheetByName(ACTIVITY_SHEET_)); } catch (err) { report[ACTIVITY_SHEET_] = 'error: ' + String(err && err.message || err); }
}
jobs.forEach(function(job) {
try {
const sh = ss.getSheetByName(job[0]);
if (!sh && actOn && (job[0] === (CFG.WEBHOOK_LOG_SHEET || 'WebhookLogs') || job[0] === INTENT_TEST_LOG_SHEET_)) return;
report[job[0]] = sh ? pruneSheetByAge_(sh, job[1], job[2]) : 'missing';
} catch (err) {
report[job[0]] = 'error: ' + String(err && err.message || err);
}
});
return report;
}

/** Scheduled daily (see installDailyWebhookLogsCleanupTrigger). Name kept for existing triggers. */
function clearWebhookLogsDaily_() { return triggerGuard_('clearWebhookLogsDaily_', clearWebhookLogsDailyCore_); }

function clearWebhookLogsDailyCore_() {
const report = pruneAllLogs_();
// Keep the WebhookLogs header cache honest if the sheet was rebuilt.
try { CacheService.getScriptCache().remove('WL_HEADERS_v3'); CacheService.getScriptCache().remove('WL_HEADERS_v4A'); } catch (_) {}
WEBHOOK_SHEET_MEMO_ = null;
console.log('Log retention complete: ' + JSON.stringify(report));
appendWebhookLog_('LOG_RETENTION_COMPLETE', 'Old rows pruned from log sheets', JSON.stringify(report), '', '', null);
}

/** Manual entry point for the same job. */
function runLogRetentionNow() { clearWebhookLogsDaily_(); }

/* ========================================================================== */
/* DAILY BACKUP of expenses_ai (v19.81)                                        */
/* One small Google Sheet per day in your Drive: expenses_ai_backup_data_YYYY-MM-DD.   */
/* It holds a values copy of expenses_ai plus a _backup_info tab. Nothing is overwritten:  */
/* each day is its own file. Old backups are moved to the Drive Bin (recoverable 30 days)  */
/* only after BACKUP_KEEP_DAYS (default 90; 0 = keep everything).                         */
/* ========================================================================== */

const BACKUP_BASE_NAME_ = 'expenses_ai_backup_data';
const BACKUP_FOLDER_NAME_ = 'Family Finance Backups';

function backupSheetNames_() {
const raw = String(prop_('BACKUP_SHEETS', false) || CFG.EXPENSE_SHEET);
const out = [];
raw.split(',').forEach(function(n) { const t = String(n).trim(); if (t && out.indexOf(t) < 0 && out.length < 6) out.push(t); });
return out.length ? out : [CFG.EXPENSE_SHEET];
}

function backupKeepDays_() {
const raw = String(prop_('BACKUP_KEEP_DAYS', false) || '').trim();
if (raw === '') return 90;
const n = Number(raw);
if (!Number.isFinite(n) || n < 0) return 90;
return n === 0 ? 0 : Math.min(3650, Math.max(7, Math.round(n)));
}

function backupFolder_() {
const id = String(prop_('BACKUP_FOLDER_ID', false) || '').trim();
if (id) { try { const f = DriveApp.getFolderById(id); if (!f.isTrashed()) return f; } catch (caught_) { logCatch_('backupFolderById', caught_); } }
const it = DriveApp.getFoldersByName(BACKUP_FOLDER_NAME_);
const folder = it.hasNext() ? it.next() : DriveApp.createFolder(BACKUP_FOLDER_NAME_);
try { props_().setProperty('BACKUP_FOLDER_ID', folder.getId()); PROPS_MEMO_ = null; } catch (caught_) { logCatch_('backupFolderSave', caught_); }
return folder;
}

/** Copies the listed sheets (values) into today's backup file. Returns {file, url, sheets:[{name,rows,amount}], trashed}. Throws if the copy does not verify. */
function backupExpensesNow_() {
const ss = spreadsheet_();
const day = todayIst_();
const fileName = BACKUP_BASE_NAME_ + '_' + day;
const folder = backupFolder_();
const existing = folder.getFilesByName(fileName);
let file = null, bak;
if (existing.hasNext()) { file = existing.next(); bak = SpreadsheetApp.openById(file.getId()); }
else {
bak = SpreadsheetApp.create(fileName);
file = DriveApp.getFileById(bak.getId());
file.moveTo(folder);
bak.getSheets()[0].setName('_backup_info');
}
const report = [];
backupSheetNames_().forEach(function(name) {
const src = ss.getSheetByName(name);
if (!src) throw new Error('Backup check failed: the sheet "' + name + '" was not found (renamed or deleted?). Nothing was backed up for it.'); // v19.83: never report success for a missing sheet
if (src.getLastRow() < 1 || src.getLastColumn() < 1) { report.push({name: name, rows: 0, amount: 0, note: 'nothing to back up yet'}); return; }
const values = src.getDataRange().getValues();
const rows = values.length, width = values[0].length;
let tgt = bak.getSheetByName(name);
if (!tgt) tgt = bak.insertSheet(name);
tgt.clear();
if (tgt.getMaxRows() < rows) tgt.insertRowsAfter(tgt.getMaxRows(), rows - tgt.getMaxRows());
if (tgt.getMaxColumns() < width) tgt.insertColumnsAfter(tgt.getMaxColumns(), width - tgt.getMaxColumns());
for (let at = 0; at < rows; at += 2000) tgt.getRange(at + 1, 1, Math.min(2000, rows - at), width).setValues(values.slice(at, at + 2000));
// Verify: same number of rows, and the Amount column adds up to the same total.
const amtIdx = values[0].map(function(h) { return String(h || '').trim(); }).indexOf('Amount');
const sumOf = function(arr) { let t = 0; for (let i = 0; i < arr.length; i++) { const v = Number(arr[i][0]); if (Number.isFinite(v)) t += v; } return Math.round(t * 100) / 100; };
if (tgt.getLastRow() !== rows) throw new Error('Backup check failed for ' + name + ': ' + rows + ' rows in the sheet but ' + tgt.getLastRow() + ' in the copy.');
let amount = 0;
if (amtIdx >= 0 && rows > 1) {
amount = sumOf(values.slice(1).map(function(r) { return [r[amtIdx]]; }));
const copied = sumOf(tgt.getRange(2, amtIdx + 1, rows - 1, 1).getValues());
if (copied !== amount) throw new Error('Backup check failed for ' + name + ': Amount total ' + amount + ' in the sheet but ' + copied + ' in the copy.');
}
report.push({name: name, rows: rows - 1, amount: amount});
});
const info = bak.getSheetByName('_backup_info') || bak.insertSheet('_backup_info');
info.clear();
const infoRows = [['Backup of your family finance sheet', ''], ['Created (IST)', Utilities.formatDate(now_(), IST_TZ_, 'd MMM yyyy HH:mm')], ['Source spreadsheet ID', String(prop_('SPREADSHEET_ID', false) || '')], ['', ''], ['Sheet', 'Data rows', 'Amount total']];
report.forEach(function(r) { infoRows.push([r.name, r.rows, r.amount]); });
infoRows.push(['', ''], ['To restore: open the tab you need here, select all (Ctrl+A), copy, and paste into a NEW tab of your main sheet. Never paste over a live tab.', '']);
if (info.getMaxRows() < infoRows.length) info.insertRowsAfter(info.getMaxRows(), infoRows.length - info.getMaxRows());
if (info.getMaxColumns() < 3) info.insertColumnsAfter(info.getMaxColumns(), 3 - info.getMaxColumns());
info.getRange(1, 1, infoRows.length, 3).setValues(infoRows.map(function(r) { return [r[0], r[1] === undefined ? '' : r[1], r[2] === undefined ? '' : r[2]]; }));
return {file: fileName, url: file.getUrl(), sheets: report, trashed: backupTrashOld_(folder, day)};
}

/** Moves backups older than BACKUP_KEEP_DAYS to the Drive Bin. Only files in the backup folder named exactly like our backups. */
function backupTrashOld_(folder, day) {
const keep = backupKeepDays_();
if (!keep) return 0;
const cutoff = new Date(day + 'T00:00:00Z').getTime() - keep * 86400000;
let n = 0;
const it = folder.getFiles();
while (it.hasNext()) {
const f = it.next();
const m = /^expenses_ai_backup_data_(\d{4}-\d{2}-\d{2})$/.exec(String(f.getName()));
if (m && new Date(m[1] + 'T00:00:00Z').getTime() < cutoff) { f.setTrashed(true); n++; }
}
return n;
}

/** Daily trigger handler. */
function runDailyExpenseBackup() {
const lock = LockService.getScriptLock();
if (!lock.tryLock(30000)) { appendWebhookLog_('BACKUP_SKIPPED', 'Daily backup skipped: another job holds the lock; it will run again tomorrow or run runExpenseBackupNow', '', '', '', null); return; }
try {
const r = backupExpensesNow_();
props_().setProperty('BACKUP_LAST_OK', todayIst_()); PROPS_MEMO_ = null;
triggerOk_('runDailyExpenseBackup');
appendWebhookLog_('BACKUP_OK', 'Daily backup written: ' + r.file, r.sheets.map(function(x) { return x.name + ' ' + x.rows + ' rows'; }).join('; ') + (r.trashed ? '; ' + r.trashed + ' old backup(s) moved to the Bin' : ''), '', '', null);
} catch (err) {
appendWebhookLog_('BACKUP_FAILED', 'Daily backup failed', '', '', '', err);
try { securityEvent_('BACKUP_FAILED', String(err && err.message || err).slice(0, 200), 'system', false); } catch (caught_) { logCatch_('backupFailedEvent', caught_); }
alertOwnerFailure_('BACKUP_FAILED', 'The daily expenses backup failed: ' + String(err && err.message || err).slice(0, 150));
throw err;
} finally {
lock.releaseLock();
}
}

/** Run from the editor any time for an extra backup right now (it refreshes today's file). */
function runExpenseBackupNow() {
const r = backupExpensesNow_();
try { props_().setProperty('BACKUP_LAST_OK', todayIst_()); PROPS_MEMO_ = null; } catch (caught_) { logCatch_('backupLastOk', caught_); }
console.log('Backup written: ' + r.file + ' — ' + r.sheets.map(function(x) { return x.name + ': ' + x.rows + ' rows'; }).join(', ') + '\n' + r.url);
return r;
}

/** Run from the editor: lists the backups in your Drive folder, newest first. */
function listExpenseBackups() {
const folder = backupFolder_();
const out = [];
const it = folder.getFiles();
while (it.hasNext()) { const f = it.next(); if (/^expenses_ai_backup_data_/.test(f.getName())) out.push(f.getName() + '  ' + f.getUrl()); }
out.sort().reverse();
console.log(out.length ? out.join('\n') : 'No backups yet. Run runExpenseBackupNow.');
return out;
}

function installExpenseBackupTrigger() {
ScriptApp.getProjectTriggers().forEach(function(trigger) { if (trigger.getHandlerFunction() === 'runDailyExpenseBackup') ScriptApp.deleteTrigger(trigger); });
ScriptApp.newTrigger('runDailyExpenseBackup').timeBased().everyDays(1).atHour(2).nearMinute(30).inTimezone(IST_TZ_).create();
return 'daily around 02:30 IST';
}

/**
* Run once manually to schedule log pruning every morning.
* Uses the Asia/Kolkata timezone; Apps Script scheduling is approximate.
*/
function installDailyWebhookLogsCleanupTrigger() {
ScriptApp.getProjectTriggers().forEach(function(trigger) {
if (trigger.getHandlerFunction() === 'clearWebhookLogsDaily_') {
ScriptApp.deleteTrigger(trigger);
}
});

ScriptApp.newTrigger('clearWebhookLogsDaily_')
.timeBased()
.everyDays(1)
.atHour(6)
.inTimezone(IST_TZ_)
.create();
}

