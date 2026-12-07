/* ========================================================================== */
/* MESSAGE ROUTING AND AUTHENTICATION */
/* ========================================================================== */

/**
* Targeted, local-only typo/abbreviation normalisation for private-vault intent.
* This is deliberately NOT applied to expense text, briefing logic, logs, or
* stored values. It only improves recognition of known vault terms before
* deterministic routing. Keep substitutions narrow to avoid changing names.
*/
function normalizePrivateVaultIntentText_(text) {
let t = normalizeVaultText_(text);
const replacements = [
[/\b(?:adhar|adhaar|aadharh|aadhaarh)\b/g, 'aadhaar'],
[/\b(?:aadhar|adhaar)\s+(?:card\s+)?(?:no|num|number)\b/g, 'aadhaar number'],
[/\b(?:aadhar|adhaar)\s*(?:card|no)?\b/g, 'aadhaar'],
[/\b(?:uid no|uid number|uidai number)\b/g, 'aadhaar number'],
[/\b(?:pasword|passwrod|passwd|pass word|pwd)\b/g, 'password'],
[/\b(?:gamil|gmai|gmal)\b/g, 'gmail'],
[/\b(?:googel|gogle|googl)\b/g, 'google'],
[/\b(?:acount|accout|accont|accountt|acct)\b/g, 'account'],
[/\b(?:recovry|recoverey|recovey|recoveryy)\b/g, 'recovery'],
[/\b(?:back up code|backupcode|back-up codes?)\b/g, 'backup code'],
[/\b(?:insurence|insurace|insuranc|insurnce)\b/g, 'insurance'],
[/\b(?:polciy|polcy|policyy)\b/g, 'policy'],
[/\b(?:renewel|renewl|renewel|renwal)\b/g, 'renewal'],
[/\b(?:coverge|covergae|coveragee)\b/g, 'coverage'],
[/\b(?:sum insure[d]?|suminsured)\b/g, 'sum insured'],
[/\b(?:aadhaar|aadhar)\s+(?:card\s+)?(?:no|num|number)\b/g, 'aadhaar number'],
[/\b(?:policy|policies)\s+(?:no|num|nos)\b/g, 'policy number'],
[/\b(?:insurence|insurace)\s+(?:polciy|polcy)\b/g, 'insurance policy']
];
replacements.forEach(function (pair) { t = t.replace(pair[0], pair[1]); });
return t.replace(/\s+/g, ' ').trim();
}

/** PAN is also a common cooking-pan word. Only treat it as a private-record term when the wording supports retrieval. */
function isPanExpenseContext_(text) {
const t = normalizePrivateVaultIntentText_(text);
if (!/\bpan\b/i.test(t)) return false;
const hasAmount = /(?:₹|\brs\.?\s*|\binr\s*)?\b\d[\d,]*(?:\.\d{1,2})?\s*(?:k|lakh|lakhs|lac|lacs)?\b/i.test(t);
const cooking = /\b(frying|cooking|non[\s-]?stick|tawa|kadai|kadhai|wok|cookware|utensils?|kitchen)\b/i.test(t);
const fee = /\b(fee|application|apply|registration|correction|reprint|replacement|service charge)\b/i.test(t);
const retrieval = new RegExp(String.raw`\b(show|find|retrieve|lookup|look up|fetch|send|give|tell|what is|what's|my|our|` + personNameRegexSource_() + String.raw`|number|details|record)\b`, 'i').test(t);
if (cooking || fee) return true;
return hasAmount && !retrieval;
}

function looksLikePrivateVaultRequest_(text) {
text = normalizePrivateVaultIntentText_(text);
if (isPanExpenseContext_(text)) return false;
// Broad enough to catch natural-language variants, but still requires a
// recognizable stored-record term. This is a routing hint, not authorization.
return /\b(passwords?|passcodes?|gmail password|google account password|google password|email password|recovery codes?|recovery code|backup codes?|2fa codes?|authenticator codes?|bank account numbers?|account numbers?|ifsc|aadhaar|aadhar|uid(?:ai)?|pan(?: card| number)?|policy numbers?|policy number|policy no\.?|insurance policy|insurance details|insurance coverage|coverage amounts?|sum insured|renewal dates?|renewal date|health insurance|medical insurance|health policy|family floater|car insurance|term insurance|bank login|login credentials|helpline|customer care number|policy renewal|stored record)\b/i
.test(String(text || ''));
}

/** Pure: wording that clearly asks for a stored record even without "what is my ...": "Asha HDFC bank account number", "wifi password", "when does car insurance renew". */
function isBroadVaultLookupRequest_(text) {
const t = normalizePrivateVaultIntentText_(text);
if (!t || t.length > 120) return false;
if (isPanExpenseContext_(t)) return false;
if (/\d{4,}/.test(t.replace(/\s/g, ''))) return false; // a message carrying a long number is being saved, not looked up
if (/^\s*(?:save|remember|note|remind|upload|add|delete|edit|pay|paid|bought|spent)\b/.test(t)) return false;
if (/\b(how (?:do|to|can|should)|strong|manager|advice|tips?|best|why|invest|loan|rates?|compare|difference|should i|bill|recharge|emi)\b/.test(t)) return false;
const noun = /\b(bank account(?: number| no)?|account (?:number|no)|a\/c(?: number| no)?|ifsc|customer id|cust id|cif(?: number)?|(?:credit |debit |atm )?card number|demat|uan|epf|(?:driving )?licen[sc]e(?: number)?|dl number|passport(?: number)?|locker(?: code| number| no| key)?|safe code|vault code|wi-?fi(?: password)?|passwords?|logins?|username|helpline|toll free|(?:health|medical|car|motor|term|life|home) (?:insurance|plan)|insurance (?:due|renewal|expiry)|renew(?:s|al)?|policy|pan|aadhaar|aadhar)\b/.test(t);
if (!noun) return false;
const cue = /\b(what|whats|show|give|find|retrieve|tell|send|need|want|where|when|which|my|our|number|code|details|due|renew|renews|renewal|expiry|expires)\b/.test(t);
const person = new RegExp(String.raw`\b(` + personNameRegexSource_() + String.raw`)\b`).test(t);
return cue || person || t.split(/\s+/).length <= 5;
}

function isDeterministicVaultLookupRequest_(text) {
const t = normalizePrivateVaultIntentText_(text);
// Password-manager/security advice is general conversation, not a stored-vault retrieval.
if (/\b(password manager|create a strong password|make a strong password|password security|how to choose a password)\b/i.test(t) && !new RegExp(String.raw`\b(my|our|family|` + personNameRegexSource_() + String.raw`)\b`, 'i').test(t) && !/\b(retrieve|look up|lookup|show me|send me|what is my|what's my)\b/i.test(t)) return false;
if (isPanExpenseContext_(t)) return false;
if (isBroadVaultLookupRequest_(text)) return true;
// Require retrieval context for broad terms such as "password" so advice
// questions (e.g. "how do I make a strong password?") stay in normal chat.
const retrieval = new RegExp(String.raw`\b(what(?:'s| is)?|whats|tell me|show(?: me)?|give(?: me)?|get|share|provide|pull up|forward|read|copy|find|retrieve|look up|lookup|check|fetch|display|send(?: me)?|need|want|my|` + personNameRegexSource_() + String.raw`|family)\b`).test(t);
const credential = /\b(password|passcode|login credentials|gmail password|google password|email password|recovery codes?|backup codes?|2fa codes?|authenticator codes?)\b/.test(t);
// v19.47: other stored items (card PIN, card grid, card number, phone PIN, PF, Gmail id) need a retrieval cue.
if (/\b(card pin|atm pin|card grid|card number|card no|phone pin|mobile pin|pf account|pf number|\bpf\b|epf|provident fund|(?:gmail|google|email) (?:id|address))\b/.test(t) && retrieval) return true;
if (credential && (retrieval || /\b(?:gmail|google|email)\b/.test(t))) return true;
// v19.49: any word in the keyword table (passport, licence, UAN...) with a retrieval cue, unless it looks like an expense with an amount.
if (retrieval && !/\b\d{3,}\b/.test(t) && vaultKeywordLookup_(t)) return true;
if (new RegExp(String.raw`\b(` + personNameRegexSource_() + String.raw`)\b`).test(t) && /\b(hdfc|icici|sbi|axis|kotak|pnb|idfc|yes bank|canara|bank of baroda|lombard|prudential|star health|lic)\b/.test(t) && t.split(' ').length <= 7 && !/\b\d{2,}\b/.test(t) && !/\b(spent|paid|expenses?|spending|report|summary|remind|reminder|upload|edit|delete)\b/.test(t)) return true;
if (new RegExp(String.raw`\b(` + personNameRegexSource_() + String.raw`)\b`).test(t) && /\b(details?|info|information)\b/.test(t) && !/\b\d{3,}\b/.test(t) && !/\b(spent|paid|expenses?|spending|report|summary)\b/.test(t)) return true;
if (/\b(get|fetch|share|give|send|show|tell|check|retrieve|provide|what|whats|need)\b/.test(t) && new RegExp(String.raw`\b(` + personNameRegexSource_() + String.raw`)\b`).test(t) && /\b(number|no|details?|id|pin|account|card|licen[cs]e|passport)\b/.test(t) && !/\b\d{3,}\b/.test(t) && !/\b(spent|paid|expense|expenses|spending|bought)\b/.test(t)) return true;
if (retrieval && !/\b\d{3,}\b/.test(t) && /\b(pin|pins)\b/.test(t) && new RegExp(String.raw`\b(` + personNameRegexSource_() + String.raw`|my|card|phone|bank|atm|debit|credit)\b`).test(t)) return true;
if (/\b(aadhaar|uidai|pan card|pan number|permanent account number)\b/.test(t) &&
new RegExp(String.raw`\b(number|no\.?|card|details|what|tell|show|give|find|retrieve|my|` + personNameRegexSource_() + String.raw`)\b`).test(t)) return true;
if (/\b(policy number|policy id|sum insured|coverage amount|cover amount|renewal date|insurance policy details|insurance details|insurance coverage|claim helpline|customer care number)\b/.test(t)) return true;
if (/\binsurance policy\b/.test(t) && retrieval) return true;
// Insurance lookup needs a record-oriented qualifier; generic insurance
// education/questions must not be diverted into the private vault.
if (/\b(health|medical|car|motor|term) insurance\b/.test(t) &&
/\b(policy|number|details|coverage|cover|sum insured|renewal|expiry|provider|insurer)\b/.test(t)) return true;
return false;
}

function looksLikeSensitiveUserMessage_(text) {
const s = String(text || '').trim();

if (/^(?:my\s+)?(?:password|passcode|pin|api key|access token|secret key|account number|bank account number|aadhaar|pan)\s*(?:is|:|=)\s*\S+/i.test(s)) {
return true;
}

if (/^(?:\d{8,}|[A-Za-z0-9_-]{24,})$/.test(s)) {
return true;
}

return false;
}

function handleFamilyMessage_(sender, message, ss, messageId, replyToId) {
AI_USED_THIS_REQUEST_ = false;
REPLY_TO_ID_ = String(replyToId || '');
const cache = CacheService.getScriptCache();
const senderHash = sha256Hex_(sender).slice(0, 32);
const sessionKey = 'AUTH_' + senderHash;
const failureKey = 'PIN_FAIL_' + senderHash;
const lockKey = 'PIN_LOCK_' + senderHash;
const whitelisted = isAllowedPhone_(sender);
let text = String(message || '').trim();

// v19.83: a PIN typed inside ordinary text is never processed, saved, logged or sent to the AI.
if (text && !INBOUND_MEDIA_ && pinLeakedInText_(text)) {
securityEvent_('PIN_IN_MESSAGE', 'PIN-like text inside a message from ' + logPhone_(sender) + ' (not processed, not saved)', sender, false);
sendWhatsAppMessage_(sender, '🔒 That message looks like it contains your PIN, so I did not save or process it. To unlock, send only: PIN followed by your PIN. Please delete that message from this chat.');
return;
}

// v19.84: an encrypted vault record (or the bot's own vault reply) pasted back is never saved as an expense/note or sent to the AI.
if (text && !INBOUND_MEDIA_ && looksLikeEncryptedVaultRecord_(text)) {
securityEvent_('ENCRYPTED_RECORD_IN_MESSAGE', 'Encrypted vault record pasted into chat by ' + logPhone_(sender) + ' (not processed, not saved)', sender, false);
sendWhatsAppMessage_(sender, '🔒 That looks like an encrypted vault record (or my vault reply) pasted back into the chat, so I did not save or process it. Paste it only into the family decrypter. You can delete that message from this chat.');
return;
}

// v19.84: one of the bot's OWN replies pasted back ("✅ Expense recorded: ...", "✅ Reminder R3 set ...") is not a new request.
if (text && !INBOUND_MEDIA_ && /^\s*(?:[✅🔐🔒⚠️📌]\s*)*(?:expense recorded|reminder\s+r?\d+\s+set)\b/i.test(text)) {
sendWhatsAppMessage_(sender, 'That looks like one of my own replies pasted back, so I did not save it again. To add something new, send it in your own words, like: petrol 500.');
return;
}

// A picture or PDF: store it in Drive (needs PIN; handled entirely by the upload flow).
if (INBOUND_MEDIA_) {
const mediaIn = INBOUND_MEDIA_;
INBOUND_MEDIA_ = null;
handleMediaUpload_(sender, text === '[file]' ? '' : text, mediaIn, ss);
return;
}
// Answers to an upload question (file name, record number, NEW, CANCEL).
if (text && handleUploadReply_(sender, text, ss)) return;

// v19.51: answers while the guided vault menu is open.
if (text && handleQuestionMapReply_(sender, text, ss)) return; // v19.56: number after "Did you mean"
if (text && handleVaultMenuReply_(sender, text, ss)) return;

// Resume an outstanding vault clarification before normal classification.
// State is sender-scoped, expires quickly, and stores criteria only (never values).
const vaultPendingKey = 'VAULT_PENDING_' + senderHash;
const vaultPendingRaw = cache.get(vaultPendingKey);
if (vaultPendingRaw && text && !/^PIN\s|^LOGOUT$/i.test(text)) {
let pendingVault = null;
try { pendingVault = JSON.parse(vaultPendingRaw); } catch (caught_) { logCatch_('handleFamilyMessage_', caught_); cache.remove(vaultPendingKey); }
if (pendingVault && pendingVault.criteria && Date.now() - Number(pendingVault.at || 0) < 600000) {
const answer = text.replace(/[.!?]+$/g, '').trim();
const c = pendingVault.criteria;
if (/^(cancel|stop|never mind)$/i.test(answer)) {
cache.remove(vaultPendingKey);
sendWhatsAppMessage_(sender, 'Cancelled the pending vault lookup.');
return;
}
if (pendingVault.options && pendingVault.options.length) {
// v19.48: the user picks from a numbered list (or types a word from it). Never a dead end.
const opts = pendingVault.options;
let chosen = null;
const num = answer.match(/^#?\s*(\d{1,2})\)?$/);
if (num) chosen = opts.filter(function(o) { return o.n === Number(num[1]); })[0] || null;
else {
const words = normalizeVaultText_(answer).split(' ').filter(function(w) { return w.length > 1 && ['the','of','my','for','one','please','and'].indexOf(w) < 0; });
const hits = words.length ? opts.filter(function(o) { const hay = ' ' + normalizeVaultText_(o.label) + ' '; return words.every(function(w) { return hay.indexOf(w) >= 0; }); }) : [];
if (hits.length === 1) chosen = hits[0];
else if (hits.length > 1) { pendingVault.options = hits.map(function(o, i) { return {n: i + 1, rowNumber: o.rowNumber, id: o.id, label: o.label}; }); pendingVault.at = Date.now(); cache.put(vaultPendingKey, JSON.stringify(pendingVault), 600); sendWhatsAppMessage_(sender, vaultOptionsMenu_('That still fits ' + hits.length + ' records.', pendingVault.options, hits.length)); return; }
else if (words.length >= 3) { cache.remove(vaultPendingKey); pendingVault = null; }
}
if (pendingVault) {
if (!chosen) { pendingVault.at = Date.now(); cache.put(vaultPendingKey, JSON.stringify(pendingVault), 600); sendWhatsAppMessage_(sender, vaultOptionsMenu_('I did not recognise that.', opts, pendingVault.total || opts.length)); return; }
cache.remove(vaultPendingKey);
c.rowNumber = chosen.rowNumber;
if (chosen.id) c.expectId = chosen.id;
handleVaultLookup_(sender, c, ss);
return;
}
} else {
const aliasPerson = inferVaultPersonFromAliases_(ss, answer);
if (aliasPerson) c.person = aliasPerson;
else if (/^[\p{L}][\p{L} .'-]{0,50}$/u.test(answer) && /family member|which person|who do you mean/i.test(String(pendingVault.question || ''))) c.person = answer;
else if (/^[\p{L}][\p{L}0-9 .&'-]{0,60}$/u.test(answer)) c.provider = answer;
else {
sendWhatsAppMessage_(sender, 'Please reply with the family member, provider, or account label requested—or send CANCEL.');
return;
}
cache.remove(vaultPendingKey);
handleVaultLookup_(sender, c, ss);
return;
}
}
cache.remove(vaultPendingKey);
}

if (!whitelisted && cache.get(lockKey)) {
sendWhatsAppMessage_(sender, '🔒 Authentication is temporarily locked after repeated failures. Try again later.');
securityEvent_('PIN_LOCKED_ACCESS', 'Locked sender attempted access ' + logPhone_(sender), sender, false);
return;
}

if (deadmanHandleRecipientMessage_(sender, text)) return;
if (deadmanHandleOwnerMessage_(sender, text)) return;

const debugCmd = text.match(/^DEBUG\s+(HELP|HEALTH|ERRORS|TESTS|PRUNE|DEADMAN|RENEWALS|REMINDERS)(?:\s+(.{1,30}))?$/i);
if (debugCmd && whitelisted && isDebugToSheet_()) {
handleDebugCommand_(sender, debugCmd[1].toUpperCase(), debugCmd[2]);
return;
}

if (handleHelpCommand_(sender, text, whitelisted, cache)) return;
if (handleVaultMenuStart_(sender, text, ss, cache)) return; // v19.51: "give me the menu"
if (handleQuestionMapAuto_(sender, text, ss, cache)) return; // v19.56: phrasebook (QUESTION_MAP) confident match
if (handleVaultInventory_(sender, text, ss, cache)) return; // v19.55: "what are our insurances?"
if (handleAiStatusCommand_(sender, text, isAuthenticatedSender_(sender, cache))) return;

if (/^LOGOUT$/i.test(text)) {
cache.remove(sessionKey);
// v19.66: also revoke the fresh-vault authorisation and any pending lookups, uploads and menus for this phone
try { cache.remove('VAULT_ONCE_' + sha256Hex_(cleanPhone_(sender)).slice(0, 32)); } catch (_) {}
try { clearPending_(sender); } catch (_) {}
try { const hh = sha256Hex_(cleanPhone_(sender)).slice(0, 32); ['VAULT_PENDING_', 'VAULT_PIN_PENDING_', 'UPLOAD_STATE_', 'VAULT_MENU_', 'QM_PENDING_', 'EXP_ALIAS_PENDING_'].forEach(function(k) { cache.remove(k + hh); }); } catch (_) {}
sendWhatsAppMessage_(sender, whitelisted
? '🔒 Any temporary session and vault unlock have been closed. This whitelisted number still does not need a PIN for everyday use; the vault asks for a fresh PIN each time.'
: '🔒 Financial query session closed. A PIN is required again.');
securityEvent_('SESSION_LOGOUT', 'Session logout for ' + logPhone_(sender), sender, false);
return;
}

// Vault retrieval always requires a fresh PIN, including whitelisted phones.
// The whitelist controls who may use the bot; it does not bypass vault authentication.

// PIN verification is local. For recovery access, require at least 12 characters.
if (/^PIN\s+/i.test(text)) {
// v19.83: the 30-minute lockout also applies to whitelisted phones (a stolen or shared phone must not be able to keep guessing). Everyday expense logging is not affected.
if (cache.get(lockKey)) {
securityEvent_('PIN_LOCKED_ACCESS', 'Locked sender attempted a PIN ' + logPhone_(sender), sender, false);
sendWhatsAppMessage_(sender, '🔒 PIN entry is temporarily locked after repeated failures. Try again later.');
return;
}
const suppliedPin = text.replace(/^PIN\s+/i, '').trim();
if (!/^\S{12,}$/.test(suppliedPin)) {
const failures = Number(cache.get(failureKey) || 0) + 1;
cache.put(failureKey, String(failures), CFG.PIN_LOCK_SECONDS);
securityEvent_('PIN_FORMAT_FAILURE', 'PIN must be at least 12 characters, no spaces, for ' + logPhone_(sender), sender, false);
if (failures >= CFG.MAX_PIN_FAILURES) {
cache.put(lockKey, '1', CFG.PIN_LOCK_SECONDS);
cache.remove(sessionKey);
sendWhatsAppMessage_(sender, '🚨 Too many invalid PIN attempts. Access locked for 30 minutes.');
} else {
sendWhatsAppMessage_(sender, 'PIN must be at least 12 characters long (letters, numbers or symbols, no spaces). Attempts remaining: ' + (CFG.MAX_PIN_FAILURES - failures) + '.');
}
return;
}

const storedHash = prop_('FINANCIAL_PIN_HASH', true).toLowerCase();
if (safeEq_(sha256Hex_(suppliedPin).toLowerCase(), storedHash)) {
cache.remove(failureKey);
cache.put(sessionKey, '1', CFG.SESSION_SECONDS);
cache.put('VAULT_ONCE_' + senderHash, '1', vaultPinWindowSeconds_() || 300);
securityEvent_('SESSION_UNLOCK', (isAllowedPhone_(sender) ? 'Two-minute recovery session unlocked for ' : 'SESSION OPENED BY AN UNLISTED NUMBER: ') + logPhone_(sender), sender, !isAllowedPhone_(sender)); // v19.70: an unlisted number getting in always alerts the owner
const pinWin = vaultPinWindowSeconds_();
let reply = '🔓 Authentication successful. ' + (pinWin
? 'Vault lookups, documents and uploads are unlocked for ' + (pinWin >= 120 ? Math.round(pinWin / 60) + ' minutes' : pinWin + ' seconds') + '.'
: 'This PIN covers ONE retrieval or upload (valid for 5 minutes). A search that finds nothing does not use it up.') + ' Send LOGOUT to lock immediately.';
const decryptorUrl = getFamilyDecryptorUrl_();
if (decryptorUrl) reply += '\n\n🔐 Family password decrypter:\n' + decryptorUrl;
reply += '\n\nEncrypted records must be decrypted locally. Never send your shared decryption key to this bot.';
sendWhatsAppMessage_(sender, reply);
// Resume a pending vault lookup after the PIN has been verified. The
// one-use authorization created above is consumed by handleVaultLookup_.
const vaultResumeKey = 'VAULT_PIN_PENDING_' + senderHash;
const vaultResumeRaw = cache.get(vaultResumeKey);
if (vaultResumeRaw) {
let vaultResume = null;
try { vaultResume = JSON.parse(vaultResumeRaw); } catch (caught_) { logCatch_('handleFamilyMessage_', caught_);}
cache.remove(vaultResumeKey);
if (vaultResume && vaultResume.upload) {
resumeUploadAfterPin_(sender, ss);
} else if (vaultResume && vaultResume.notes && Date.now() - Number(vaultResume.at || 0) <= 600000) {
handleNotesCommand_(sender, vaultResume.notes, ss);
} else if (vaultResume && vaultResume.docText && Date.now() - Number(vaultResume.at || 0) <= 600000) {
handleDocumentCommand_(sender, vaultResume.docText, ss);
} else if (vaultResume && vaultResume.criteria &&
Date.now() - Number(vaultResume.at || 0) <= 600000) {
handleVaultLookup_(sender, vaultResume.criteria, ss);
} else {
sendWhatsAppMessage_(sender, 'Your pending vault lookup expired. Please send the lookup request again.');
}
}
} else {
const failures = Number(cache.get(failureKey) || 0) + 1;
cache.put(failureKey, String(failures), CFG.PIN_LOCK_SECONDS);
securityEvent_('PIN_FAILURE', 'Failed PIN attempt ' + failures + ' for ' + logPhone_(sender), sender, failures >= 3);
if (failures >= CFG.MAX_PIN_FAILURES) {
cache.put(lockKey, '1', CFG.PIN_LOCK_SECONDS);
cache.remove(sessionKey);
sendWhatsAppMessage_(sender, '🚨 Too many incorrect PIN attempts. Access locked for 30 minutes. The family security contacts have been alerted.');
} else {
sendWhatsAppMessage_(sender, 'Incorrect PIN. Attempts remaining before temporary lock: ' + (CFG.MAX_PIN_FAILURES - failures) + '.');
}
}
return;
}

// Password-vault access is PIN-protected. Expense logging is allowed for
// whitelisted phones directly; every other sender needs a valid PIN session.
const passwordMatch = text.match(/^PASSWORD\s+(.+?)\s*$/i);
if (passwordMatch) {
if (!isAuthenticatedSender_(sender, cache)) {
sendWhatsAppMessage_(sender, '🔒 Password-vault access is locked. Send PIN followed by your PIN.');
securityEvent_('NON_WHITELISTED_ACCESS_REQUEST', 'PIN required for password vault ' + logPhone_(sender), sender, false);
return;
}
handlePasswordRequest_(sender, passwordMatch[1], ss);
return;
}

if (handleNoteSaveCommand_(sender, text, ss)) return;
if (handleNotesCommand_(sender, text, ss)) return;
if (handleDoneCommand_(sender, text, ss)) return;

if (looksLikeEncryptedVaultRecord_(text)) {
sendWhatsAppMessage_(sender, '🔒 Encrypted password records cannot be processed as ordinary chat messages. Send PASSWORD followed by the service name instead.');
securityEvent_('ENCRYPTED_RECORD_DIRECT_MESSAGE', 'Encrypted record supplied as ordinary chat; AI processing skipped', sender, false);
return;
}

if (looksLikeSensitiveUserMessage_(text)) {
sendWhatsAppMessage_(sender, 'For security, do not send plaintext passwords, PINs, keys, or account numbers to this bot. Use a vault lookup instead.');
return;
}

const authenticated = isAuthenticatedSender_(sender, cache);
if (handlePendingFollowUp_(sender, text, ss, messageId, authenticated)) return;
if (handleExpenseAliasConfirmation_(ss, sender, text)) return;
if (handleMoneyReviewCommand_(sender, text, ss, authenticated)) return; // v19.43: read-only money review; changes only on APPROVE
if (handleExpenseEditCommand_(sender, text, messageId, ss, authenticated)) return;
if (handleExpenseDeleteCommand_(sender, text, messageId, ss, authenticated)) return;
if (handleExpenseCorrection_(sender, text, messageId, ss, authenticated)) return;
if (handleReminderMove_(sender, text, ss)) return;
if (handleReminderCommand_(sender, text, ss)) return;
if (handleUploadTextCommand_(sender, text, ss)) return;
if (handleDocumentCommand_(sender, text, ss)) return;
if (handleDeleteLikeExpenseWording_(sender, text)) return; // v19.83
if (handleSmallTalk_(sender, text)) return;
if (handleCommandTypoHint_(sender, text)) return;

// Deterministic private-vault routing for explicit credential/identity/insurance
// retrieval requests. This avoids an AI GENERAL label swallowing a valid lookup.
// Criteria come only from the user's wording; vault RecordValue is never sent to AI.
if (isDeterministicVaultLookupRequest_(text)) {
if (!isAuthenticatedSender_(sender, cache)) {
sendWhatsAppMessage_(sender, '🔒 Private family-record lookups are locked. Send PIN followed by your PIN.');
securityEvent_('NON_WHITELISTED_ACCESS_REQUEST', 'PIN required for deterministic vault lookup ' + logPhone_(sender), sender, false);
return;
}
if (handleVaultWordFallback_(sender, text, ss, true)) return;
const deterministicCriteria = inferVaultCriteriaFromText_(text);
const aliasPerson = inferVaultPersonFromAliases_(ss, text);
if (aliasPerson) deterministicCriteria.person = aliasPerson;
handleVaultLookup_(sender, {
recordCategory: deterministicCriteria.recordCategory || 'ANY',
recordDetails: deterministicCriteria.recordDetails || null,
provider: deterministicCriteria.provider || null,
person: deterministicCriteria.person || null,
accountLabel: deterministicCriteria.accountLabel || null,
familyWide: deterministicCriteria.familyWide === true
}, ss);
appendWebhookLog_('VAULT_DETERMINISTIC_ROUTED', 'Explicit private-record request routed without AI intent classification', safeAuditMessage_(text), sender, messageId, null);
return;
}

// New or unusual vault rows (e.g. "Bank locker number"): match the words against row metadata.
if (handleVaultWordFallback_(sender, text, ss)) return;
if (authenticated && tryNotesQuestion_(sender, text, ss)) return; // v19.54
if (handleQuestionMapSuggest_(sender, text, ss, cache)) return; // v19.56: "Did you mean..." or log for the phrasebook

// Resolve a previous ambiguity with a simple numbered reply. This is deliberately
// sender-scoped and short-lived; the original text is not sent to the AI until chosen.
const pendingKey = 'INTENT_PENDING_' + sha256Hex_(sender).slice(0, 32);
const pendingRaw = cache.get(pendingKey);
if (pendingRaw && /^(1|2)$/.test(text)) {
let pending = null; try { pending = JSON.parse(pendingRaw); } catch (caught_) { logCatch_('handleFamilyMessage_', caught_);}
cache.remove(pendingKey);
if (pending && pending.text) {
if (text === '2') {
if (!isAuthenticatedSender_(sender, cache)) {
sendWhatsAppMessage_(sender, '🔒 Expense summaries require authentication for this phone. Send PIN followed by your PIN.');
return;
}
sendWhatsAppMessage_(sender, withAiFootnote_(answerExpenseQuery_(ss, pending.text)));
logIntentDecision_(ss, pending.messageId, pending.text, 'AMBIGUOUS', 'EXPENSE_QUERY', 'USER_CLARIFIED', 'APPROVED');
} else {
const extracted = deterministicSingleExpense_(pending.text);
if (extracted) {
if (!isAuthenticatedSender_(sender, cache)) {
sendWhatsAppMessage_(sender, '🔒 Expense logging requires authentication for this phone. Send PIN followed by your PIN.');
return;
}
const validated = validateExpenses_([extracted], pending.text);
if (validated.length) {
const saved = writeExpenses_(ss, sender, validated, pending.text, pending.messageId || messageId);
sendExpenseAck_(sender, saved.duplicate ? 'ℹ️ This WhatsApp message was already recorded.' : formatExpenseConfirmation_(saved.rows), saved.duplicate ? '' : (pending.messageId || messageId), ss);
logIntentDecision_(ss, pending.messageId, pending.text, 'AMBIGUOUS', 'EXPENSE_LOG', 'USER_CLARIFIED', 'APPROVED');
} else sendWhatsAppMessage_(sender, 'I could not safely extract the expense. Please resend it with the amount and item.');
} else {
cache.put('INTENT_REPLAY_' + sha256Hex_(sender).slice(0, 32), pending.text, 600);
sendWhatsAppMessage_(sender, 'Please resend the message with the expense item and amount (for example, “Coffee 400”).');
}
}
return;
}
}


// Deterministic-first intent routing. Clear cases bypass AI classification;
// only unresolved messages proceed to approved examples + AI fallback.
const deterministicIntent = classifyIntentDeterministically_(text);
logIntentDecision_(ss, messageId, text, deterministicIntent || 'UNRESOLVED', deterministicIntent || 'AI_FALLBACK', deterministicIntent ? 'DETERMINISTIC' : 'FALLBACK', 'AUTO');

if (deterministicIntent === 'EXPENSE_QUERY') {
if (!isAuthenticatedSender_(sender, cache)) {
sendWhatsAppMessage_(sender, '🔒 Expense summaries require authentication for this phone. Send PIN followed by your PIN. The session expires after 2 minutes.');
securityEvent_('NON_WHITELISTED_EXPENSE_QUERY', 'PIN required for expense query ' + logPhone_(sender), sender, false);
return;
}
sendWhatsAppMessage_(sender, withAiFootnote_(answerExpenseQuery_(ss, text)));
return;
}

if (deterministicIntent === 'AMBIGUOUS') {
const h = sha256Hex_(sender).slice(0, 32);
cache.put('INTENT_PENDING_' + h, JSON.stringify({text:text, messageId:String(messageId || ''), at:Date.now()}), 600);
sendWhatsAppMessage_(sender, 'Do you want me to (1) record this as an expense, or (2) answer a spending question? Reply 1 or 2.');
logIntentDecision_(ss, messageId, text, 'AMBIGUOUS', 'AMBIGUOUS', 'CLARIFICATION_REQUESTED', 'PENDING');
return;
}


// Reliability-first expense path: save a confidently parsed single expense without depending on AI availability.
// This is intentionally conservative; uncertain or multi-item messages continue to the classifier.
if (deterministicIntent === 'EXPENSE_LOG') {
const directExpense = deterministicSingleExpense_(text);
const directMulti = directExpense ? null : deterministicMultiExpense_(text);
if (directExpense || directMulti) {
if (!isAuthenticatedSender_(sender, cache)) {
sendWhatsAppMessage_(sender, '🔒 Expense logging requires authentication for this phone. Send PIN followed by your PIN.');
securityEvent_('NON_WHITELISTED_EXPENSE_LOG', 'PIN required for deterministic expense logging ' + logPhone_(sender), sender, false);
return;
}
try {
const validatedDirect = validateExpenses_(directMulti || [directExpense], text);
if (validatedDirect.length) {
const savedDirect = writeExpenses_(ss, sender, validatedDirect, text, messageId);
appendWebhookLog_(savedDirect.duplicate ? 'EXPENSE_DUPLICATE' : 'EXPENSE_SAVED_DETERMINISTIC', 'Expense persisted without AI dependency', directMulti ? 'items=' + directMulti.length + '; ' + directMulti.map(function(x) { return x.category + ' ' + x.amount; }).join(', ') : 'category=' + directExpense.category + '; amount=' + directExpense.amount, sender, messageId, null);
sendExpenseAck_(sender, savedDirect.duplicate ? 'ℹ️ This WhatsApp message was already recorded. No duplicate expense was added.' : formatExpenseConfirmation_(savedDirect.rows), savedDirect.duplicate ? '' : messageId, ss);
return;
}
} catch (directExpenseErr) {
appendWebhookLog_('EXPENSE_DETERMINISTIC_WRITE_ERROR', 'Deterministic expense persistence failed', 'Message content omitted; length=' + text.length, sender, messageId, directExpenseErr);
try { alertOwnerFailure_('EXPENSE_WRITE_FAILED', 'An expense could not be saved: ' + String(directExpenseErr && directExpenseErr.message || directExpenseErr).slice(0, 120)); } catch (caught_) { logCatch_('expenseWriteAlert', caught_); } // v19.83
sendWhatsAppMessage_(sender, 'I could not save that expense because of a spreadsheet or schema error. The failure was logged. Please retry after the sheet is available.');
return;
}
}
}

// Classify intent before routing expense analytics. The old early
// isExpenseQueryMessage_ check misrouted questions containing words such as
// "insurance" and "how much" before the model could identify a vault lookup.
// Only safe metadata (never RecordValue or encrypted tokens) is supplied.
let safeVaultMetadata = '';
try {
const vaultRelated = looksLikePrivateVaultRequest_(text) || isDeterministicVaultLookupRequest_(text);
safeVaultMetadata = (vaultRelated ? buildSafeVaultMetadataForAi_(ss) + '\n\n' : '') + buildApprovedIntentExamplesForAi_(ss);
}
catch (metadataErr) {
appendWebhookLog_('VAULT_METADATA_READ_ERROR', 'Safe vault metadata unavailable; classifier will use built-in schema guidance', '', sender, messageId, metadataErr);
}

let ai;
if (/^\s*(?:yes|y|yep|yeah|yup|ok|okay|sure|haan|ha|no|n|nope|nah)\s*[.!]*\s*$/i.test(String(text || ''))) {
if (handleAiReviewReply_(ss, sender, text, authenticated)) return;
if (handleExpenseAliasConfirmation_(ss, sender, text)) return;
sendWhatsAppMessage_(sender, 'Nothing is waiting for a yes or no. AI-read expenses can be confirmed or rejected for 24 hours after they are saved; after that, review them in the expense sheet.');
return;
}
try { ai = callAiModel_(buildSystemPrompt_(authenticated, safeVaultMetadata), text); }
catch (err) {
appendWebhookLog_('AI_REQUEST_FAILED', 'callAiModel_ failed; request could not be resolved', safeAuditMessage_(text), sender, messageId, err);
console.warn('AI request failed; details logged to WebhookLogs.');
try { if (rescueExpenseWithoutAi_(sender, text, ss, messageId, authenticated, deterministicIntent, err)) return; }
catch (rescueErr) { appendWebhookLog_('EXPENSE_RESCUE_FAILED', 'Saving without AI failed', '', sender, messageId, rescueErr); }
sendWhatsAppMessage_(sender, isAiCapError_(err) ? AI_CAP_USER_MESSAGE_ : 'I could not understand that, and the AI helper is not available right now. ' + UNKNOWN_HELP_);
return;
}

const parsed = parseAiJson_(ai);
// v19.84: not for wording the quick parser deliberately refuses ("not paid rent", "budget for", "will pay", "last friday"): the AI may say it is not an expense.
if (parsed && forceExpenseIntent_(deterministicIntent, text)) parsed.intent = 'EXPENSE';
if (parsed && deterministicIntent === 'GENERAL') parsed.intent = 'GENERAL';
if (!parsed) {
appendWebhookLog_('AI_UNRESOLVED_COMMAND', 'AI returned invalid structured response', safeAuditMessage_(text), sender, messageId, new Error('parseAiJson_ returned null'));
sendWhatsAppMessage_(sender, UNKNOWN_HELP_);
securityEvent_('AI_INVALID_RESPONSE', 'AI returned invalid structured response', sender, false);
return;
}

logIntentDecision_(ss, messageId, text, deterministicIntent || 'AI_FALLBACK', parsed.intent, 'AI_CLASSIFIED', 'PENDING');

// If the message contains explicit stored-record language but the model
// labels it as QUERY/GENERAL, prefer a conservative vault fallback rather
// than letting insurance/amount wording route it to expense analytics.
// The model's criteria are retained when present; otherwise infer only the
// narrow type/detail terms explicitly stated by the user.
if (looksLikePrivateVaultRequest_(text)) {
// Deterministic local rules take precedence over a mistaken GENERAL/QUERY
// label and over conflicting/missing AI criteria for explicitly named data.
// This function reads message wording only; it never reads vault values.
parsed.intent = 'VAULT_LOOKUP';
const inferred = inferVaultCriteriaFromText_(text);
const aliasPerson = inferVaultPersonFromAliases_(ss, text);
if (aliasPerson) inferred.person = aliasPerson;
if (inferred.recordCategory) parsed.recordCategory = inferred.recordCategory;
else if (!parsed.recordCategory) parsed.recordCategory = 'ANY';
if (inferred.recordDetails) parsed.recordDetails = inferred.recordDetails;
if (inferred.provider) parsed.provider = inferred.provider;
if (inferred.person) parsed.person = inferred.person;
if (inferred.accountLabel) parsed.accountLabel = inferred.accountLabel;
if (inferred.familyWide) parsed.familyWide = true;
}

// Route expense analytics only after AI has had a chance to classify the
// message as a vault lookup. This preserves the existing expenses_ai schema.
if (parsed.intent === 'EXPENSE_QUERY') {
if (!isAuthenticatedSender_(sender, cache)) {
sendWhatsAppMessage_(sender, '🔒 Expense summaries require authentication for this phone. Send PIN followed by your PIN. The session expires after 2 minutes.');
securityEvent_('NON_WHITELISTED_EXPENSE_QUERY', 'PIN required for expense query ' + logPhone_(sender), sender, false);
return;
}
const aiSpec = expenseSpecFromAiQuery_(parsed.query, todayIst_());
appendWebhookLog_('EXPENSE_QUERY_AI_PLANNED', aiSpec ? 'AI planned the query; the application ran it locally' : 'AI query object rejected; using rule-based reading', safeAuditMessage_(text) + ' | ' + JSON.stringify(parsed.query || null).slice(0, 300), sender, messageId, null);
sendWhatsAppMessage_(sender, withAiFootnote_(answerExpenseQuery_(ss, text, aiSpec)));
return;
}
if (parsed.intent === 'QUERY' && isExpenseQueryMessage_(text)) {
if (!isAuthenticatedSender_(sender, cache)) {
sendWhatsAppMessage_(sender, '🔒 Expense summaries require authentication for this phone. Send PIN followed by your PIN. The session expires after 2 minutes.');
securityEvent_('NON_WHITELISTED_EXPENSE_QUERY', 'PIN required for expense query ' + logPhone_(sender), sender, false);
return;
}
sendWhatsAppMessage_(sender, withAiFootnote_(answerExpenseQuery_(ss, text)));
return;
}

// Guardrail: a model label alone must never turn ordinary text into a vault search.
// Require recognisable stored-record language before accepting VAULT_LOOKUP.
if (parsed.intent === 'VAULT_LOOKUP' && !looksLikePrivateVaultRequest_(text)) {
parsed.intent = 'GENERAL';
parsed.recordCategory = null;
parsed.recordDetails = null;
parsed.provider = null;
parsed.person = null;
parsed.accountLabel = null;
parsed.familyWide = false;
}

// Deterministic single-expense override: common amount + category messages must not be lost
// if the model labels them GENERAL or QUERY. Multi-item messages remain model-extracted.
let expenseOverridden = false;
if (parsed.intent !== 'EXPENSE') {
const deterministicExpense = deterministicSingleExpense_(text);
if (deterministicExpense) {
parsed.intent = 'EXPENSE';
parsed.expenses = [deterministicExpense];
expenseOverridden = true;
}
}

if (parsed.intent === 'EXPENSE') {
// Enforce the sender policy after AI and deterministic intent classification,
// so a non-whitelisted sender cannot bypass PIN by wording the message differently.
if (!isAuthenticatedSender_(sender, cache)) {
sendWhatsAppMessage_(sender, '🔒 Expense logging requires authentication for this phone. Send PIN followed by your PIN. The session expires after 2 minutes.');
securityEvent_('NON_WHITELISTED_EXPENSE_LOG', 'PIN required for expense logging ' + logPhone_(sender), sender, false);
return;
}
const expenses = validateExpenses_(parsed.expenses, text);
if (!expenses.length) {
appendWebhookLog_('EXPENSE_UNRESOLVED', 'AI/deterministic extraction produced no valid expenses', safeAuditMessage_(text), sender, messageId, new Error('validateExpenses_ returned empty array'));
sendWhatsAppMessage_(sender, 'I could not identify an expense to record. Please send the expense description; if the amount is missing, it can still be saved for review.');
return;
}
// v19.80: no rule recognised this as an expense, only the AI did. It is saved at once (nothing is lost if you never reply) and flagged
// for review. "yes" clears the flag; "no" removes just this entry. See handleAiReviewReply_.
// v19.84: anything the AI read is flagged, even when a rule had recognised the message as an expense (the quick parser refused it, so the AI extracted it).
const aiAwaiting = aiReadNeedsReview_(expenseOverridden);
if (aiAwaiting) {
expenses.forEach(function(x) { x.needsReview = true; x.reviewNotes = (x.reviewNotes ? x.reviewNotes + '; ' : '') + AI_REVIEW_MARK_; });
logIntentDecision_(ss, messageId, text, 'AI_FALLBACK', 'EXPENSE', 'SAVED_FOR_REVIEW', 'AWAITING_YES_NO');
}
let result;
try { result = writeExpenses_(ss, sender, expenses, text, messageId); }
catch (expenseErr) {
appendWebhookLog_('EXPENSE_WRITE_ERROR', 'writeExpenses_ failed to persist expense rows', 'Expense details omitted; message length=' + text.length, sender, messageId, expenseErr);
try { alertOwnerFailure_('EXPENSE_WRITE_FAILED', 'An expense could not be saved: ' + String(expenseErr && expenseErr.message || expenseErr).slice(0, 120)); } catch (caught_) { logCatch_('expenseWriteAlert', caught_); } // v19.83
sendWhatsAppMessage_(sender, 'I could not save that expense because of a spreadsheet or schema error. The technical error has been recorded for diagnosis.');
return;
}
if (result.duplicate) {
sendWhatsAppMessage_(sender, 'ℹ️ This WhatsApp message was already recorded. No duplicate expense was added.');
} else {
sendExpenseAck_(sender, formatExpenseConfirmation_(result.rows) + (aiAwaiting ? '\n\n' + AI_REVIEW_PROMPT_ : '') + (EXPENSE_OVER_CAP_NOTE_ > 0 ? '\n\n⚠️ ' + EXPENSE_OVER_CAP_NOTE_ + ' more item(s) in that message were NOT saved (limit ' + CFG.MAX_EXPENSES_PER_MESSAGE + ' per message). Please send them again.' : ''), messageId, ss);
// The AI categorised this one: remember the word as a PENDING alias for you to approve in expense_alias (for AI-read entries, after your yes).
if (!expenseOverridden && !aiAwaiting) suggestExpenseAlias_(ss, text, expenses, sender);
}
return;
}

// Ordinary conversation is not a private-record lookup and does not require a PIN.
if (parsed.intent === 'GENERAL') {
appendWebhookLog_('AI_COMMAND_REDIRECTED', 'Classified as GENERAL; redirected outside WhatsApp bot', safeAuditMessage_(text), sender, messageId, null);
sendWhatsAppMessage_(sender, withAiFootnote_('I’m your family finance manager, focused on expense logging, family financial summaries, and authorised family-record lookups. Send HELP to see everything I can do. To keep WhatsApp messaging costs down, please use ChatGPT, Gemini, or Meta AI for general conversation and general-knowledge questions.'));
return;
}

// Private vault lookups and authenticated financial queries remain PIN-gated.
if (!isAuthenticatedSender_(sender, cache)) {
sendWhatsAppMessage_(sender, '🔒 This phone is not whitelisted. To log expenses, view expense summaries, or access private family records, send PIN followed by your PIN. The session expires after 2 minutes.');
securityEvent_('NON_WHITELISTED_ACCESS_REQUEST', 'PIN required for non-expense request ' + logPhone_(sender), sender, false);
return;
}

if (parsed.intent === 'VAULT_LOOKUP') {
if (!isAuthenticatedSender_(sender, cache)) {
sendWhatsAppMessage_(sender, '🔒 Private family lookups are locked. Send PIN followed by your PIN.');
return;
}
handleVaultLookup_(sender, {
recordCategory: parsed.recordCategory,
recordDetails: parsed.recordDetails,
provider: parsed.provider,
person: parsed.person,
accountLabel: parsed.accountLabel,
familyWide: parsed.familyWide === true
}, ss);
// The vault reply itself is never modified; a separate short note tells the user AI was used to read the request.
if (AI_USED_THIS_REQUEST_) sendWhatsAppMessage_(sender, '🤖 *Generated by AI* · ' + aiUsageShort_() + '. Your wording was not recognised directly, so AI helped read it. Asking like “Asha PAN number” or “Health insurance policy number” skips AI.');
return;
}

if (parsed.intent === 'QUERY') {
if (!isAuthenticatedSender_(sender, cache)) {
sendWhatsAppMessage_(sender, '🔒 Financial queries are locked. Send PIN followed by your PIN.');
return;
}
sendWhatsAppMessage_(sender, withAiFootnote_(sanitizeAiReply_(parsed.replyText || 'I can answer general finance questions, but I cannot see personal financial figures unless they are available in the expense ledger or an authorised family record.')));
return;
}

appendWebhookLog_('AI_UNRESOLVED_COMMAND', 'No handler matched the parsed intent', safeAuditMessage_(text), sender, messageId, new Error('Unhandled intent: ' + String(parsed.intent || 'empty')));
sendWhatsAppMessage_(sender, 'I could not determine the request. Try an expense like “450 groceries” or a specific family-record lookup.');
}

/* ========================================================================== */
/* AI PROMPT AND RESPONSE PARSING */
/* ========================================================================== */

/**
* Build a compact vocabulary from non-secret PASSWORD_VAULT metadata and the
* configured person-alias sheet. RecordValue, Encrypted, IDs, and other
* secret-bearing fields are never read into the AI prompt.
*/
function buildSafeVaultMetadataForAi_(ss) {
const lines = [];
const seen = {};
const add = function(line) {
const value = String(line || '').replace(/[\r\n|]+/g, ' ').replace(/\s+/g, ' ').trim();
if (!value) return;
const key = normalizeVaultText_(value);
if (!seen[key] && lines.length < 120) { seen[key] = true; lines.push(value.slice(0, 220)); }
};

const sh = getVaultSheet_(ss);
if (sh && sh.getLastRow() >= 2) {
const map = getVaultColumnMap_(sh);
const rows = sh.getRange(2, 1, sh.getLastRow() - 1, sh.getLastColumn()).getDisplayValues();
rows.forEach(function(row) {
const status = map.Status == null ? '' : normalizeVaultText_(row[map.Status]);
if (status && /^(inactive|disabled|deleted|archived|false|no)$/.test(status)) return;
const category = row[map.RecordCategory] || '';
const details = row[map.RecordDetails] || '';
const provider = row[map.Provider] || '';
const person = row[map.Person] || '';
const account = row[map.AccountLabel] || '';
// Deliberately allowlist metadata columns only. Never touch RecordValue.
add('RecordCategory=' + category + '; RecordDetails=' + details + '; Provider=' + provider + '; Person=' + person + '; AccountLabel=' + account);
});
}

// VAULT_ALIASES currently uses CanonicalPerson | Alias. Read only these
// two declared non-secret columns; tolerate a missing sheet gracefully.
personAliasRows_(ss, false).forEach(function(row) {
if (row[0] && row[1]) add('Person alias: ' + row[1] + ' => ' + row[0]);
});

return lines.length ? 'SAFE VAULT METADATA VOCABULARY (not record values):\n' + lines.join('\n') : '';
}

/** Conservative fallback used only when the text already resembles a vault lookup. */
/**
* Detect an explicitly written person alias in the user's message and resolve
* it using VAULT_ALIASES. Longest aliases win; the generic alias "my" is
* intentionally excluded because it depends on the sender's identity.
* Returns a canonical person name or an empty string. Reads aliases only,
* never vault values.
*/
/** Edit distance between two short words, capped at 2 (2 means "more than one edit"). */
function nameDistance_(a, b) {
a = String(a || ''); b = String(b || '');
if (a === b) return 0;
if (Math.abs(a.length - b.length) > 1) return 2;
let prev = [];
for (let j = 0; j <= b.length; j++) prev.push(j);
for (let i = 1; i <= a.length; i++) {
const cur = [i];
let rowMin = i;
for (let j = 1; j <= b.length; j++) {
cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a.charAt(i - 1) === b.charAt(j - 1) ? 0 : 1));
if (cur[j] < rowMin) rowMin = cur[j];
}
if (rowMin > 1) return 2;
prev = cur;
}
return Math.min(prev[b.length], 2);
}

/** Pure: is this word a person's name as typed? Exact, possessive ("ashas", "asha's") or one letter off (meena / meera, 5+ letters). */
function isPersonWord_(word, personWord) {
const w = String(word || ''), p = String(personWord || '');
if (w.length < 3 || p.length < 3) return false;
if (w === p || w === p + 's') return true;
return w.length >= 5 && p.length >= 5 && (nameDistance_(w, p) <= 1 || nameDistance_(w.replace(/s$/, ''), p) <= 1);
}

/**
 * Person named in a message, taken from YOUR data (PASSWORD_VAULT Person column, family_members names and aliases),
 * so no name is hard-coded. Returns the Person exactly as the vault spells it, or '' when none or unclear.
 */
function inferPersonFromKnownNames_(ss, message) {
const words = docNorm_(message).split(' ').filter(function(w) { return w.length >= 3; });
if (!words.length) return '';
const variants = [];
const add = function(variant, canonical) { const v = docNorm_(variant); if (v && v.length >= 3 && canonical) variants.push({v: v, c: canonical}); };
const skip = {family: 1, note: 1, notes: 1, all: 1, everyone: 1};
const vaultPersons = [];
try {
const sh = getVaultSheet_(ss);
if (sh && sh.getLastRow() >= 2) {
const col = getVaultColumnMap_(sh);
if (col.Person !== undefined) {
sh.getRange(2, col.Person + 1, sh.getLastRow() - 1, 1).getDisplayValues().forEach(function(r) {
const p = String(r[0] || '').trim();
if (p && !skip[docNorm_(p)] && vaultPersons.indexOf(p) < 0) vaultPersons.push(p);
});
}
}
} catch (caught_) { logCatch_('inferPersonFromKnownNames_', caught_); }
vaultPersons.forEach(function(p) { add(p, p); });
try {
familyMembers_(ss).forEach(function(m) {
const names = [m.name].concat(m.aliases || []);
const home = vaultPersons.filter(function(p) { return names.some(function(n) { return isPersonWord_(docNorm_(n), docNorm_(p)) || isPersonWord_(docNorm_(p), docNorm_(n)); }); });
const canonical = home.length === 1 ? home[0] : (home.length === 0 ? m.name : '');
names.forEach(function(n) { add(n, canonical); });
});
} catch (caught_) { logCatch_('inferPersonFromKnownNames_', caught_); }
const found = function(test) {
const hit = [];
words.forEach(function(w) { variants.forEach(function(x) { if (test(w, x.v) && hit.indexOf(x.c) < 0) hit.push(x.c); }); });
return hit;
};
let hit = found(function(w, v) { return w === v || w === v + 's'; });
if (!hit.length) hit = found(function(w, v) { return isPersonWord_(w, v); });
return hit.length === 1 ? hit[0] : '';
}

/** The alias sheet first (VAULT_ALIASES), then the names found in your own data. */
function inferVaultPersonFromAliases_(ss, message) {
const viaSheet = inferVaultPersonFromAliasSheet_(ss, message);
if (viaSheet) return viaSheet;
try { return inferPersonFromKnownNames_(ss, message); } catch (err) { logCatch_('inferVaultPersonFromAliases_', err); return ''; }
}

function inferVaultPersonFromAliasSheet_(ss, message) {
const text = normalizeVaultText_(message);
if (!text) return '';
const rows = ss ? personAliasRows_(ss, false) : [];
if (!rows.length) return '';
const candidates = [];
rows.forEach(function(row) {
const canonical = String(row[0] || '').trim();
const alias = String(row[1] || '').trim();
if (!canonical || !alias || normalizeVaultText_(alias) === 'my') return;
const escaped = normalizeVaultText_(alias).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const re = new RegExp('(^|[^\\p{L}\\p{N}])' + escaped + '(?=$|[^\\p{L}\\p{N}])', 'iu');
const match = text.match(re);
if (match) candidates.push({canonical: canonical, alias: alias, length: normalizeVaultText_(alias).length});
});
if (!candidates.length) return '';
candidates.sort(function(a, b) { return b.length - a.length; });
const longest = candidates.filter(function(c) { return c.length === candidates[0].length; });
const names = [];
longest.forEach(function(c) {
const name = normalizeVaultText_(c.canonical);
if (names.indexOf(name) === -1) names.push(name);
});
// If equally specific aliases point to different people, do not guess.
if (names.length !== 1) return '';
return longest[0].canonical;
}

