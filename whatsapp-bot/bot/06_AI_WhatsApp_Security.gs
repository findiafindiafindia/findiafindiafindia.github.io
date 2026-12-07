/* ========================================================================== */
/* AI PROVIDERS — GEMINI FIRST, GROQ FALLBACK */
/* ========================================================================== */

function callAiModel_(systemInstruction, userQuery) {
const p = props_();
const geminiKey = p.getProperty('GEMINI_API_KEY') || '';
const groqKey = p.getProperty('GROQ_API_KEY') || '';

if (!geminiKey && !groqKey) {
throw new Error('No AI provider key configured');
}
userQuery = redactForAi_(userQuery); // long numbers, emails and "password is x" never leave the script
aiRegisterCall_();
AI_USED_THIS_REQUEST_ = true;

// Try Gemini first.
if (geminiKey) {
try {
const geminiModel = geminiModelName_();
const url = 'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(geminiModel) + ':generateContent?key=' + encodeURIComponent(geminiKey);

const geminiCfg = geminiGenerationConfig_(geminiModel);
let response = geminiPost_(url, systemInstruction, userQuery, geminiCfg);
// If the model rejects the thinking setting, retry once without it rather than falling through to the backup provider.
if (response.getResponseCode() === 400 && geminiCfg.thinkingConfig) response = geminiPost_(url, systemInstruction, userQuery, {temperature: 0.2, responseMimeType: 'application/json'});

if (response.getResponseCode() >= 200 &&
response.getResponseCode() < 300) {
const d = JSON.parse(response.getContentText());

// v19.77: take the text parts, not blindly parts[0] (a model may put a non-text or thought part first).
const geminiParts = (d.candidates && d.candidates[0] && d.candidates[0].content && d.candidates[0].content.parts) || [];
const t = geminiParts.filter(function(p) { return p && typeof p.text === 'string' && !p.thought; }).map(function(p) { return p.text; }).join('');

if (t) return t;
}

appendWebhookLog_('AI_PROVIDER_HTTP_ERROR', 'Gemini returned HTTP ' + response.getResponseCode(), '', '', '', new Error('Gemini HTTP ' + response.getResponseCode()));
console.warn('Gemini failed with HTTP ' + response.getResponseCode());
} catch (err) {
appendWebhookLog_('AI_PROVIDER_ERROR', 'Gemini provider call failed', '', '', '', err);
console.warn('Gemini call failed; error logged to WebhookLogs.');
}
}

// Fall back to Groq if Gemini fails, errors, or returns no usable text.
if (groqKey) {
try {
const response = UrlFetchApp.fetch(
'https://api.groq.com/openai/v1/chat/completions',
{
method: 'post',
contentType: 'application/json',
muteHttpExceptions: true,
headers: {Authorization: 'Bearer ' + groqKey},
payload: JSON.stringify({
model: prop_('GROQ_MODEL', false) || 'openai/gpt-oss-20b',
messages: [
{role: 'system', content: systemInstruction},
{
role: 'user',
content: String(userQuery).slice(0, CFG.MAX_MESSAGE_CHARS)
}
],
temperature: 0.2,
response_format: {type: 'json_object'}
})
}
);

if (response.getResponseCode() >= 200 &&
response.getResponseCode() < 300) {
const d = JSON.parse(response.getContentText());

const t = d.choices &&
d.choices[0] &&
d.choices[0].message &&
d.choices[0].message.content;

if (t) return t;
}

appendWebhookLog_('AI_PROVIDER_HTTP_ERROR', 'Groq returned HTTP ' + response.getResponseCode(), '', '', '', new Error('Groq HTTP ' + response.getResponseCode()));
console.warn('Groq failed with HTTP ' + response.getResponseCode());
} catch (err) {
appendWebhookLog_('AI_PROVIDER_ERROR', 'Groq provider call failed', '', '', '', err);
console.warn('Groq call failed; error logged to WebhookLogs.');
}
}

alertOwnerFailure_('AI_PROVIDERS_FAILED', 'Gemini and Groq both failed, so messages that need AI are not being understood. See WebhookLogs.');
throw new Error('All configured AI providers failed');
}

/* ========================================================================== */
/* WHATSAPP DELIVERY */
/* ========================================================================== */

/**
* Send an approved WhatsApp template. Template names/language codes are configuration,
* never guessed. Body variables must match the approved template's BODY placeholders.
* Template names come from properties (WHATSAPP_TEMPLATE_COMBINED_BRIEFING, WHATSAPP_TEMPLATE_SECURITY_ALERT,
* WHATSAPP_TEMPLATE_DEADMAN_*); optional *_LANGUAGE properties default to en.
*/
/** v19.68: true while templates are only previewed in whatsapp_logs (debug mode). A preview must never count as a real delivery. */
function templatePreviewMode_() {
try { return isDebugToSheet_() && String(prop_('WHATSAPP_DEBUG_SEND_TEMPLATES_LIVE', false) || '').trim() !== '1'; } catch (_) { return false; }
}

function sendWhatsAppTemplate_(targetPhone, templateName, bodyParameters, languageCode) {
const name = String(templateName || '').trim();
if (!/^[a-z0-9_]{1,512}$/.test(name)) {
throw new Error('Approved WhatsApp template name is missing or invalid');
}
const phone = cleanPhone_(targetPhone);
if (!phone || !/^\d{8,15}$/.test(phone)) throw new Error('Invalid recipient number');
// DEBUG MODE: keep approved templates off the paid WhatsApp API and show them in whatsapp_logs instead (no credentials needed).
if (templatePreviewMode_()) {
const previewLines = (bodyParameters || []).map(function(v, i) { return '{{' + (i + 1) + '}} ' + String(v == null ? '' : v); });
appendWhatsAppDebugLog_(phone, '[TEMPLATE ' + name + ' | ' + (String(languageCode || 'en').trim() || 'en') + ']\n' + previewLines.join('\n'), 'TEMPLATE_SHEET_ONLY');
appendWebhookLog_('WHATSAPP_TEMPLATE_DEBUG_ROUTED', 'Template routed to whatsapp_logs (debug mode)', 'template=' + name + '; params=' + previewLines.length, phone, '', null);
return true;
}
const phoneId = prop_('WHATSAPP_PHONE_NUMBER_ID', true);
const token = prop_('WHATSAPP_ACCESS_TOKEN', true);
const params = (bodyParameters || []).map(function(v) {
return { type: 'text', text: String(v == null ? '' : v).slice(0, 1024) };
});
const payload = {
messaging_product: 'whatsapp',
to: phone,
type: 'template',
template: {
name: name,
language: { code: String(languageCode || 'en').trim() || 'en' },
components: params.length ? [{ type: 'body', parameters: params }] : undefined
}
};
const url = 'https://graph.facebook.com/' +
(prop_('META_GRAPH_VERSION', false) || 'v23.0') + '/' +
encodeURIComponent(phoneId) + '/messages';
let res;
try {
res = UrlFetchApp.fetch(url, {
method: 'post', contentType: 'application/json',
headers: { Authorization: 'Bearer ' + token },
payload: JSON.stringify(payload), muteHttpExceptions: true
});
} catch (err) {
appendWebhookLog_('WHATSAPP_TEMPLATE_FETCH_EXCEPTION', 'Template request threw', 'template=' + name + '; body omitted', phone, '', err);
throw err;
}
const code = res.getResponseCode();
if (code < 200 || code >= 300) {
appendWebhookLog_('WHATSAPP_TEMPLATE_REJECTED', 'WhatsApp rejected template send', 'template=' + name + '; HTTP=' + code + '; response body omitted', phone, '', new Error('WhatsApp template HTTP ' + code));
return false;
}
let providerId = '';
try {
const j = JSON.parse(res.getContentText() || '{}');
providerId = String(j && j.messages && j.messages[0] && j.messages[0].id || '');
} catch (caught_) { logCatch_('sendWhatsAppTemplate_', caught_);}
LAST_OUTBOUND_WAMID_ = providerId;
appendWebhookLog_('WHATSAPP_TEMPLATE_ACCEPTED', 'WhatsApp API accepted template send', 'template=' + name + '; providerMessageIdPresent=' + Boolean(providerId), phone, providerId, null);
if (!providerId) appendWebhookLog_('WHATSAPP_PROVIDER_ID_MISSING', 'Template accepted (HTTP 2xx) without a message ID; treated as accepted to avoid duplicate sends', 'template=' + name, phone, '', new Error('Missing messages[0].id in template response'));
return true;
}


function ensureWhatsAppDebugSheet_(ss) {
const name = CFG.DEBUG_SHEET || 'whatsapp_logs';
const sh = ss.getSheetByName(name) || ss.insertSheet(name);
if (DEBUG_SHEET_READY_) return sh;
const headers = ['Timestamp', 'Direction', 'Phone', 'Message', 'Mode',
'Debug Recipient', 'Your Reply', 'Reply Status', 'Processed At'];
if (sh.getLastRow() === 0) sh.appendRow(headers);
else {
// Add debug-only workflow columns at the end; never rewrite existing log columns.
const existing = sh.getRange(1, 1, 1, Math.max(sh.getLastColumn(), 1)).getValues()[0];
headers.forEach(function(h) {
if (existing.indexOf(h) === -1) {
sh.getRange(1, sh.getLastColumn() + 1).setValue(h);
existing.push(h);
}
});
}
DEBUG_SHEET_READY_ = true;
return sh;
}

/** Self-managing: the first debug write installs the 1-minute reply trigger (checked once per 6h). */
function ensureDebugReplyTrigger_() {
try {
const cache = CacheService.getScriptCache();
if (cache.get('DBG_TRIG_OK')) return;
const exists = ScriptApp.getProjectTriggers().some(function(t) { return t.getHandlerFunction() === 'processWhatsAppDebugReplies_'; });
if (!exists) ScriptApp.newTrigger('processWhatsAppDebugReplies_').timeBased().everyMinutes(1).create();
cache.put('DBG_TRIG_OK', '1', 21600);
} catch (err) {
console.warn('Debug reply trigger auto-install failed: ' + String(err && err.message || err));
}
}

function appendWhatsAppDebugLog_(targetPhone, message, mode) {
ensureDebugReplyTrigger_();
const ss = spreadsheet_();
const sh = ensureWhatsAppDebugSheet_(ss);
const headers = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(function(h) { return String(h || '').trim(); });
const row = new Array(headers.length).fill('');
const put = function(name, value, fallbackIdx) {
let i = headers.indexOf(name);
if (i < 0) i = fallbackIdx;
if (i >= 0 && i < row.length) row[i] = value;
};
put('Timestamp', now_(), 0);
put('Direction', 'OUTBOUND', 1);
put('Phone', logPhone_(targetPhone), 2);
put('Message', sanitizeSheetText_(message), 3);
put('Mode', String(mode || 'SHEET_ONLY'), 4);
put('Debug Recipient', cleanPhone_(targetPhone), -1);
sh.appendRow(row);
}

/** DEBUG MODE ONLY: run once after setting WHATSAPP_DEBUG_TO_SHEET=1. */
function installWhatsAppDebugReplyTrigger_() {
if (!isDebugToSheet_()) {
throw new Error('Set Script Property WHATSAPP_DEBUG_TO_SHEET=1 before installing the debug reply trigger.');
}
const exists = ScriptApp.getProjectTriggers().some(function(t) {
return t.getHandlerFunction() === 'processWhatsAppDebugReplies_';
});
if (!exists) ScriptApp.newTrigger('processWhatsAppDebugReplies_').timeBased().everyMinutes(1).create();
ensureWhatsAppDebugSheet_(spreadsheet_());
}

function removeWhatsAppDebugReplyTrigger_() {
ScriptApp.getProjectTriggers().forEach(function(t) {
if (t.getHandlerFunction() === 'processWhatsAppDebugReplies_') ScriptApp.deleteTrigger(t);
});
}

/** DEBUG MODE ONLY: process sheet replies using the normal sender-scoped handler. */
function processWhatsAppDebugReplies_() {
// Flag off => this trigger removes itself. Set WHATSAPP_DEBUG_TO_SHEET=1 again and the next debug write reinstalls it.
if (!isDebugToSheet_()) {
removeWhatsAppDebugReplyTrigger_();
try { CacheService.getScriptCache().remove('DBG_TRIG_OK'); } catch (caught_) { logCatch_('processWhatsAppDebugReplies_', caught_);}
return;
}
const lock = LockService.getScriptLock();
if (!lock.tryLock(5000)) return;
try {
const ss = spreadsheet_();
const sh = ensureWhatsAppDebugSheet_(ss);
const last = sh.getLastRow();
if (last < 2) return;
const headers = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];
const col = {};
headers.forEach(function(h, i) { col[String(h).trim()] = i + 1; });

// Cheap scan first: only the reply + status columns of the most recent 1000 rows.
const firstRow = Math.max(2, last - 999);
const count = last - firstRow + 1;
const replies = sh.getRange(firstRow, col['Your Reply'], count, 1).getValues();
const statuses = sh.getRange(firstRow, col['Reply Status'], count, 1).getValues();
const candidates = [];
for (let i = 0; i < count; i++) {
const reply = String(replies[i][0] || '').trim();
const status = String(statuses[i][0] || '').trim();
if (reply && status !== 'DONE' && status !== 'PROCESSING' && status.indexOf('ERROR') !== 0) candidates.push(firstRow + i);
}
if (!candidates.length) return;

candidates.forEach(function(r) {
const direction = String(sh.getRange(r, col.Direction).getValue() || '');
const mode = String(sh.getRange(r, col.Mode).getValue() || '');
let reply = String(sh.getRange(r, col['Your Reply']).getValue() || '').trim();
const statusCell = sh.getRange(r, col['Reply Status']);
if (direction !== 'OUTBOUND' || mode !== 'SHEET_ONLY') return;
const recipient = cleanPhone_(String(sh.getRange(r, col['Debug Recipient']).getValue() || ''));
if (!recipient || !/^\d{8,15}$/.test(recipient) || !isAllowedPhone_(recipient)) {
statusCell.setValue('ERROR: recipient not allowlisted');
return;
}
// DEBUG MODE ONLY: allow entering a numeric PIN by itself in Your Reply.
// Normalize it before the normal handler; never write the raw PIN to audit logs.
if (/^\d{12,}$/.test(reply)) reply = 'PIN ' + reply;
if (reply.length > CFG.MAX_MESSAGE_CHARS) {
statusCell.setValue('ERROR: reply too long');
return;
}
statusCell.setValue('PROCESSING');
SpreadsheetApp.flush();
try {
const syntheticId = 'SHEET_DEBUG_' + Utilities.getUuid();
appendWebhookAudit_(recipient, 'debug_sheet_text', syntheticId, /^PIN\s/i.test(reply) ? 'PIN ************' : reply);
appendWebhookLog_('DEBUG_SHEET_REPLY_PROCESSING', 'Processing sheet-entered debug reply',
'row=' + r + '; textLength=' + reply.length, recipient, syntheticId, null);
handleFamilyMessage_(recipient, reply, ss, syntheticId);
statusCell.setValue('DONE');
sh.getRange(r, col['Processed At']).setValue(now_());
} catch (err) {
statusCell.setValue('ERROR: ' + String(err && err.message || err).slice(0, 180));
logWebhookError_(err, 'Debug sheet reply processing failed', recipient, '');
}
});
} finally {
lock.releaseLock();
}
}

/** v19.62: EVERY text reply of a request that used AI ends with the "Generated by AI" line and the monthly count, wherever it was sent from. */
function ensureAiFootnote_(text) {
const t = String(text == null ? '' : text);
if (!AI_USED_THIS_REQUEST_ || /Generated by AI/i.test(t)) return t;
const foot = '\n\n' + aiFootnoteLine_('');
return t.slice(0, Math.max(0, 3500 - foot.length)) + foot;
}

function sendWhatsAppMessage_(targetPhone, messageText) {
const vaultValueReply = VAULT_VALUE_REPLY_; VAULT_VALUE_REPLY_ = false; // one-shot: only the very next send is treated as a vault-value reply
messageText = ensureAiFootnote_(messageText);
// DEBUG-ONLY OVERRIDE: when enabled, route EVERY outbound reply to whatsapp_logs,
// including vault/identity responses. No WhatsApp API call is made in this mode.
// When disabled, production delivery follows the original WhatsApp path below.
if (isDebugToSheet_()) {
const debugText = vaultValueReply ? '[vault reply withheld from the debug log · ' + String(messageText || '').length + ' characters]' : String(messageText || '').slice(0, 3500);
appendWhatsAppDebugLog_(targetPhone, debugText, 'SHEET_ONLY');
return true;
}
const phoneId = prop_('WHATSAPP_PHONE_NUMBER_ID', true);
const token = prop_('WHATSAPP_ACCESS_TOKEN', true);
const phone = cleanPhone_(targetPhone);

if (!phone || !/^\d{8,15}$/.test(phone)) {
throw new Error('Invalid recipient number');
}

const url = 'https://graph.facebook.com/' +
(prop_('META_GRAPH_VERSION', false) || 'v23.0') + '/' +
encodeURIComponent(phoneId) + '/messages';

const payload = {
messaging_product: 'whatsapp',
to: phone,
type: 'text',
text: {
preview_url: false,
body: String(messageText || '').slice(0, 3500)
}
};

let res;
try {
res = UrlFetchApp.fetch(url, {
method: 'post',
contentType: 'application/json',
headers: {Authorization: 'Bearer ' + token},
payload: JSON.stringify(payload),
muteHttpExceptions: true
});
} catch (fetchErr) {
appendWebhookLog_('WHATSAPP_FETCH_EXCEPTION', 'UrlFetchApp.fetch threw while sending WhatsApp message', 'Recipient masked; message body and access token omitted', phone, '', fetchErr);
throw fetchErr;
}

const code = res.getResponseCode();

if (code < 200 || code >= 300) {
let body = '';

try {
body = res.getContentText();
} catch (e) {
appendWebhookLog_('WHATSAPP_ERROR_BODY_READ_FAILED', 'Could not read WhatsApp API error response body', 'HTTP status=' + code, targetPhone, '', e);
body = '';
}

// Logging intentionally retained as requested.
appendWebhookLog_('WHATSAPP_DELIVERY_ERROR', 'sendWhatsAppMessage_ returned HTTP ' + code, 'WhatsApp API rejected message; response body intentionally omitted to avoid logging provider payloads or sensitive content', targetPhone, '', new Error('WhatsApp API HTTP ' + code));
console.error('WhatsApp API error — HTTP ' + code + ' — response recorded in WebhookLogs.');
return false;
}

let providerMessageId = '';
let providerStatus = '';
try {
const responseJson = JSON.parse(res.getContentText() || '{}');
const firstMessage = responseJson && Array.isArray(responseJson.messages) ? responseJson.messages[0] : null;
providerMessageId = String(firstMessage && firstMessage.id || '');
LAST_OUTBOUND_WAMID_ = providerMessageId;
providerStatus = String(firstMessage && firstMessage.message_status || '');
} catch (responseParseError) {
appendWebhookLog_('WHATSAPP_RESPONSE_PARSE_ERROR', 'WhatsApp returned HTTP success but response JSON could not be parsed', 'HTTP status=' + code + '; response body omitted', targetPhone, '', responseParseError);
}
appendWebhookLog_('WHATSAPP_DELIVERY_ACCEPTED', 'WhatsApp API accepted outbound message',
'HTTP status=' + code + '; providerMessageIdPresent=' + Boolean(providerMessageId) +
'; providerMessageIdHash=' + (providerMessageId ? sha256Hex_(providerMessageId).slice(0, 20) : 'missing') +
'; providerMessageStatus=' + (providerStatus || 'not supplied') +
'; actual delivery/read will be logged by subsequent WHATSAPP_STATUS_* callbacks', targetPhone, providerMessageId, null);
if (!providerMessageId) {
appendWebhookLog_('WHATSAPP_PROVIDER_ID_MISSING', 'WhatsApp API returned success without a usable outbound message ID', 'HTTP status=' + code + '; delivery status cannot be correlated reliably', targetPhone, '', new Error('Missing messages[0].id in successful WhatsApp API response'));
}
return true;
}

/* ========================================================================== */
/* SECURITY LOGGING AND ALERTS — LEFT AS REQUESTED */
/* ========================================================================== */

function securityEvent_(eventType, description, actor, alert) {
try {
const lock = LockService.getScriptLock();

if (!lock.tryLock(1500)) {
appendWebhookLog_('SECURITY_LOG_LOCK_BUSY', 'securityEvent_ could not acquire script lock', 'eventType=' + String(eventType || ''), actor, '', new Error('Security event lock timeout'));
console.warn('Security event lock unavailable: ' + eventType);
return;
}

try {
const ss = spreadsheet_();

const sh = getOrCreateSheet_(
ss,
CFG.LOG_SHEET,
[
'Timestamp',
'Event Type',
'Description',
'Actor Number',
'Alert Attempted'
]
);

sh.appendRow([
now_(),
String(eventType).slice(0, 80),
scrubSecrets_(description).slice(0, 250),
(cleanPhone_(actor) && /^\+?\d[\d\s-]{7,}$/.test(String(actor)) ? logPhone_(actor) : String(actor || 'unknown')),
alert ? 'YES' : 'NO'
]);
} finally {
lock.releaseLock();
}
} catch (err) {
appendWebhookLog_('SECURITY_LOG_WRITE_ERROR', 'securityEvent_ could not write to SecurityEvents', '', actor, '', err);
console.error('Security event could not be written; error recorded in WebhookLogs.');
}

if (alert) alertSecurityContacts_(eventType, description);
}

function alertSecurityContacts_(eventType, description) {
const cache = CacheService.getScriptCache();
const cooldownKey =
'ALERT_COOLDOWN_' +
sha256Hex_(eventType + ':' + description).slice(0, 32);

const previewOnly = templatePreviewMode_(); // v19.69: a sheet-only preview does not use up the live alert allowance
if (!previewOnly && cache.get(cooldownKey)) return;

if (!previewOnly) cache.put(cooldownKey, '1', CFG.ALERT_COOLDOWN_SECONDS);

const hourKey = 'ALERT_HOUR_COUNT';
const count = Number(cache.get(hourKey) || 0);

if (!previewOnly && count >= CFG.MAX_ALERTS_PER_HOUR) {
console.error('Security alert hourly cap reached');
return;
}

if (!previewOnly) cache.put(hourKey, String(count + 1), 3600);

const recipients = allowlist_();
const timestamp = Utilities.formatDate(
now_(),
IST_TZ_,
'yyyy-MM-dd HH:mm:ss z'
);

const templateName = prop_('WHATSAPP_TEMPLATE_SECURITY_ALERT', false).trim();
recipients.forEach(function(phone) {
try {
if (!templateName) {
appendWebhookLog_('SECURITY_ALERT_TEMPLATE_NOT_CONFIGURED', 'Security alert not sent: approved template is not configured', 'Set WHATSAPP_TEMPLATE_SECURITY_ALERT after Meta approval; no free-form fallback attempted', phone, '', null);
return;
}
const ok = sendWhatsAppTemplate_(phone, templateName,
[String(eventType).slice(0, 80), String(description).slice(0, 250), timestamp],
prop_('WHATSAPP_TEMPLATE_SECURITY_ALERT_LANGUAGE', false) || 'en');
if (!ok) appendWebhookLog_('SECURITY_ALERT_TEMPLATE_FAILED', 'Security alert template send was not accepted', 'template=' + templateName, phone, '', null);
} catch (err) {
appendWebhookLog_('SECURITY_ALERT_DELIVERY_ERROR', 'Security alert template send threw an exception', 'eventType=' + String(eventType || ''), phone, '', err);
console.error('Alert delivery failed; error recorded in WebhookLogs.');
}
});
}

function safeAuditMessage_(message) {
const value = String(message || '');
if (/^\s*PIN(?:\s|$)/i.test(value) || pinLeakedInText_(value)) return 'PIN [REDACTED]';
if (looksLikeSensitiveUserMessage_(value) || looksLikeEncryptedVaultRecord_(value)) {
return '[REDACTED SENSITIVE MESSAGE]';
}
if (/\b(?:password|passcode|pin|api key|access token|secret key|shared decryption key|account number|aadhaar|pan)\b.{0,30}(?:is|:|=)\s*\S+/i.test(value)) {
return '[REDACTED SENSITIVE MESSAGE]';
}
return value.slice(0, 2000);
}

/**
* v19.83: true when a message appears to contain the PIN typed inside ordinary text ("PIN: ...", "my pin is ...", "pin123456789012",
* "Asha PAN PIN ...", or any word that hashes to the real PIN). The proper command "PIN <pin>" alone is NOT flagged here (it is handled and redacted elsewhere).
*/
function pinLeakedInText_(text) {
const t = String(text || '');
if (!t || t.length > 600) return false;
if (/^\s*PIN\s+\S+\s*$/i.test(t)) return false;
if (/\bpin\b\s*(?:is|number|no\.?|code)?\s*[:=\-]\s*\S{8,}|\b(?:my|the)\s+pin\s+(?:is\s+)?\S{8,}|\bpin(?=[A-Za-z0-9]*\d)[A-Za-z0-9]{8,}\b|\bpin\s+(?=\S*\d)\S{8,}|\bpin\s+(?:number|no\.?|code)\s+is\s*[:=\-]?\s*\S{4,}|\b(?:my|the)\s+pin\s+is\s*[:=\-]?\s*\S{3,}|\bpin\s+is\s*[:=\-]?\s*\d{2,}/i.test(t)) return true;
try {
const stored = String(prop_('FINANCIAL_PIN_HASH', false) || '').trim().toLowerCase();
if (/^[0-9a-f]{64}$/.test(stored)) {
const toks = t.split(/[\s:=,;"'()\[\]]+/).filter(Boolean).slice(0, 40);
for (let i = 0; i < toks.length; i++) {
const tok = toks[i];
if (tok.length < 8 || tok.length > 100) continue;
if (sha256Hex_(tok).toLowerCase() === stored || sha256Hex_(tok.replace(/^pin/i, '')).toLowerCase() === stored) return true;
}
}
} catch (caught_) { logCatch_('pinLeakedInText_', caught_); }
return false;
}

/** v19.83: what may be written to the "Message Received" log column: never a PIN, never saved-note text. */
function logSafeInbound_(message) {
const m = String(message || '');
if (/^\s*PIN\s+\S+\s*$/i.test(m) || pinLeakedInText_(m)) return 'PIN ************';
let isNote = false;
try { isNote = !!parseNoteSave_(m); } catch (caught_) { logCatch_('logSafeInbound_', caught_); }
if (isNote) return '[note: content not logged]';
return safeAuditMessage_(m || '(no text)');
}

/** v19.83: removes API keys / tokens that Apps Script puts into fetch error messages (the Gemini key travels in the URL). */
function scrubSecrets_(t) {
return String(t == null ? '' : t).replace(/((?:^|[?&\s,;"'(])(?:key|access_token|token|api_key|apikey)=)[^&\s"')]+/gi, '$1[hidden]').replace(/(Bearer\s+)[A-Za-z0-9._\-]{12,}/g, '$1[hidden]');
}

function appendWebhookAudit_(sender, type, messageId, messageText) {
appendWebhookLog_(
'INBOUND_MESSAGE',
'WhatsApp message received',
safeAuditMessage_(messageText),
sender,
messageId,
null
);
}

/** v19.75: phone numbers in LOGS are written in full ("+91..."); only the PIN is ever hidden. maskPhone_ stays for data columns that act as keys (expense rows, reminder owner). */
function logPhone_(phone) {
const p = cleanPhone_(phone);
return p ? '+' + p : '';
}

function maskPhone_(phone) {
const p = cleanPhone_(phone);

return p.length <= 4
? '****'
: '*'.repeat(Math.max(0, p.length - 4)) + p.slice(-4);
}

/* ========================================================================== */
/* WHATSAPP EXPENSE QUERIES — reads the expenses_ai ledger */
/* ========================================================================== */

function isExpenseQueryMessage_(text) {
const t = String(text || '').toLowerCase();
const spendTerms = /\b(bills?|orders?|expense|expenses|spent|spending|spend|spends|spendings|expenditures?|outgoings?|transactions?|purchases|costs?|paid|outgo|budget|money spent|total spend|how much|amount spent|recurring|regular expenses?|school fees|tuition fees)\b/i.test(t);
const categoryTerms = /\b(education|vacation|holiday|holidays|travel|groceries|health|fuel|insurance|utilities|category|categories)\b/i.test(t);
const periodTerms = /\b(last month|previous month|this month|month.to.date|mtd|last week|past week|this week|last year|previous year|this year|year.to.date|ytd|entire year|whole year|full year|annual(?:ly)?|yearly|last \d+ days?|past \d+ days?|from .+ to .+|between .+ and .+|yesterday|today|(?:in|during|for|year)\s+\d{4}|quarter|fy|financial year|so far|all time|overall|lifetime|during|since|(?:last|past) \d+ (?:months?|weeks?)|jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b/i.test(t);
const analyticsIntent = /\b(what('?s| is| are)?|show|tell me|give me|how much|total|summary|breakdown|list|calculate|compare|analyse|analyze|report|track|why|top|biggest|largest|highest|average|avg|trend|vs|versus|compare|review|flagged)\b/i.test(t);
const rankTerms = /\b(top\s+\d{1,2}|top|biggest|largest|highest|costliest|most expensive|average|avg|breakdown|total)\b/i.test(t);
// "top 5 eating out this year": no "expenses" word, but a ranking word + a known category + a period.
const catHit = !!detectExpenseCategoryInQuestion_(t);
const notVault = !/\b(password|policy|coverage|renewal|aadhaar|aadhar|pan|account number|helpline|premium due|sum insured)\b/i.test(t);
const rankedCategory = rankTerms && catHit && notVault && !hasRealAmount_(t);
const reviewAsk = notVault && /\b(flagged|needs? review|needing review|for review|to review)\b/i.test(t) && !/\b(remind|reminder|note|document)\b/i.test(t);
const whyCategory = catHit && notVault && /\b(why|so much|too much|high|spike|spiked|went up|increase|increased|overspen[dt])\b/i.test(t);
const financeTerms = spendTerms || (categoryTerms && periodTerms) || rankedCategory || whyCategory || reviewAsk;
return financeTerms && (periodTerms || analyticsIntent || rankedCategory || whyCategory || reviewAsk || /\b(?:19|20)\d{2}\b/.test(t) || /\b(recent|latest|flagged|review|any|per month|monthly|so far|till now)\b/.test(t));
}

