/* ========================================================================== */
/* VAULT DOCUMENTS — PDFs/scans stored in Google Drive, sent over WhatsApp      */
/*   PASSWORD_VAULT gets an optional column  DocumentLink  (Drive file link).   */
/*   Optional column  DocumentDelivery : LINK = never attach, send the link.    */
/*   Ask: "Asha passport copy", "Meera Aadhaar pdf", "cheque leaf HDFC".    */
/*   DOCUMENTS lists what is stored. A fresh PIN is required for every request, */
/*   exactly like vault lookups. The file is attached when possible; otherwise  */
/*   the Drive link is sent (link only opens for the Google accounts you share  */
/*   it with). Every send is written to SecurityEvents.                         */
/* ========================================================================== */

const DOC_TYPES_ = [
{k: 'aadhaar', re: /\b(aadhaar|aadhar|adhaar|uid)\b/, words: ['aadhaar', 'aadhar', 'adhaar', 'uid']},
{k: 'pan', re: /\bpan\b/, words: ['pan']},
{k: 'passport', re: /\bpassport\b/, words: ['passport']},
{k: 'cheque', re: /\b(cheque|check leaf|cancelled check)\b/, words: ['cheque', 'check']},
{k: 'licence', re: /\b(driving licen[cs]e|licen[cs]e|dl)\b/, words: ['licence', 'license', 'driving', 'dl']},
{k: 'voter', re: /\bvoter\b/, words: ['voter']},
{k: 'ration', re: /\bration\b/, words: ['ration']},
{k: 'birth', re: /\bbirth certificate\b/, words: ['birth']},
{k: 'marriage', re: /\bmarriage certificate\b/, words: ['marriage']},
{k: 'health', re: /\b(health|medical|mediclaim|family floater)\b/, words: ['health', 'medical', 'mediclaim', 'floater']},
{k: 'car', re: /\b(car|motor|vehicle)\b/, words: ['car', 'motor', 'vehicle']},
{k: 'term', re: /\bterm\b/, words: ['term']},
{k: 'insurance', re: /\b(insurance|policy)\b/, words: ['insurance', 'policy']},
{k: 'passbook', re: /\bpassbook\b/, words: ['passbook']},
{k: 'debit', re: /\bdebit\b/, words: ['debit']},
{k: 'credit', re: /\bcredit\b/, words: ['credit']},
{k: 'bank card', re: /\b(bank|atm) card\b/, words: ['debit', 'credit', 'atm', 'bank']},
{k: 'rc', re: /\b(rc book|registration certificate|vehicle registration|rc)\b/, words: ['rc', 'registration']},
{k: 'itr', re: /\b(itr|form 16|tax return)\b/, words: ['itr', 'form 16', 'tax']}
];
const DOC_WORD_RE_ = /\b(documents?|docs?|copy|copies|scans?|scanned|pdfs?|files?|photocopy|photocopies|xerox|softcopy|soft copy|hard copy|hardcopy|images?|photos?|photographs?|pictures?|pics?|snaps?|snapshots?|screenshots?|screen shots?|jpe?g|png|attachments?|front|back)\b/;
const DOC_VERB_RE_ = /\b(send|share|forward|email|whatsapp|give|show|download|fetch|get|retrieve|check|provide|pull up|need|want|open|see|view|display)\b/;
const DOC_STOP_ = ['photo', 'photos', 'photograph', 'picture', 'pictures', 'pic', 'pics', 'image', 'images', 'snap', 'snapshot', 'screenshot', 'screenshots', 'screen', 'shot', 'pdf', 'pdfs', 'scan', 'scans', 'scanned', 'file', 'files', 'front', 'back', 'get', 'fetch', 'check', 'provide', 'retrieve', 'soft', 'hard', 'jpg', 'jpeg', 'png', 'docs', 'see', 'view', 'open', 'pull', 'display', 'whats', 'what', 'send', 'me', 'my', 'our', 'the', 'a', 'an', 'of', 'for', 'please', 'can', 'you', 'could', 'i', 'need', 'want', 'share', 'give', 'forward', 'show', 'get', 'card', 'leaf', 'copy', 'copies', 'and', 'to', 'in', 'family', 'documents', 'document', 'doc', 'docs', 'pdf', 'scan', 'scanned', 'file', 'files', 'photocopy', 'xerox', 'softcopy', 'soft', 'image', 'photo', 'picture', 'attachment', 'whatsapp', 'email', 'download', 'fetch', 'with', 'this', 'that', 'it', 'is', 'are', 'on', 'us'];

function docNorm_(v) { return normalizeVaultText_(v).replace(/[_\-\/]+/g, ' ').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim(); }
function docHasWord_(hay, w) { return (' ' + hay + ' ').indexOf(' ' + w + ' ') >= 0; }

/** Pure: Drive link -> {id, kind: 'file' | 'folder' | ''}. */
function extractDriveFileId_(link) {
const s = String(link || '').trim();
let m = s.match(/\/folders\/([A-Za-z0-9_-]{10,})/);
if (m) return {id: m[1], kind: 'folder'};
m = s.match(/\/d\/([A-Za-z0-9_-]{10,})/) || s.match(/[?&]id=([A-Za-z0-9_-]{10,})/);
if (m) return {id: m[1], kind: 'file'};
if (/^[A-Za-z0-9_-]{25,}$/.test(s)) return {id: s, kind: 'file'};
return {id: '', kind: ''};
}

function isDocumentListRequest_(text) {
return /^\s*(?:list|show|what)?\s*(?:me\s+)?(?:my\s+|our\s+|the\s+|all\s+|family\s+|available\s+)*(?:documents?|docs)(?:\s+(?:available|stored|list))?\s*[?.!]*\s*$/i.test(String(text || ''));
}

/** Pure: does this message ask for a stored document (not a number/detail, not an expense)? */
function isDocumentRequest_(text) {
const raw = String(text || '');
if (/\d/.test(raw)) return false;
const t = docNorm_(raw);
if (!t) return false;
// With a file word (photo, image, pdf, screenshot...) only money, secret and date words block it; otherwise number/detail words do.
const blockRe50 = DOC_WORD_RE_.test(t) ? /\b(password|passcode|renew|renewal|expiry|expire|how much|spent|expenses?)\b/ : /\b(number|no|details?|code|password|passcode|renew|renewal|expiry|expire|date|when|what|how much|spent|expenses?)\b/;
if (blockRe50.test(t)) return false;
const hits = DOC_TYPES_.filter(function(d) { return d.re.test(t); });
if (!hits.length) return false;
if (DOC_WORD_RE_.test(t)) return true;
const strong = hits.some(function(d) { return ['aadhaar', 'pan', 'passport', 'cheque', 'licence', 'voter'].indexOf(d.k) >= 0; });
return strong && DOC_VERB_RE_.test(t);
}

/** Pure: what the user asked for. person may be '' (unknown). */
function documentRequestFromText_(text, person, knownPersons) {
const t = docNorm_(text);
const hits = DOC_TYPES_.filter(function(d) { return d.re.test(t); });
const personWords = {};
(knownPersons || []).concat(person ? [person] : []).forEach(function(p) { docNorm_(p).split(' ').forEach(function(w) { if (w) personWords[w] = true; }); });
const typeWords = {};
hits.forEach(function(d) { d.words.concat(d.k.split(' ')).forEach(function(w) { typeWords[w] = true; }); });
const personish = function(w) { return Object.keys(personWords).some(function(pw) { return isPersonWord_(w, pw); }); };
const content = t.split(' ').filter(function(w) { return w.length >= 3 && DOC_STOP_.indexOf(w) < 0 && !personWords[w] && !typeWords[w] && !personish(w); });
return {person: person || '', types: hits, content: content};
}

/** Pure: rows [{person, provider, details, category, accountLabel, hay}] -> matching rows. */
function matchDocumentRows_(rows, req) {
const narrow = function(set) {
let r = set;
req.types.forEach(function(d) { r = r.filter(function(x) { return d.words.some(function(w) { return docHasWord_(x.hay, w); }); }); });
if (req.content.length) {
let n = r.filter(function(x) { return req.content.every(function(w) { return docHasWord_(x.hay, w); }); });
if (!n.length && !req.types.length) n = r.filter(function(x) { return req.content.some(function(w) { return docHasWord_(x.hay, w); }); });
if (n.length) r = n; else if (!req.types.length) r = [];
}
return r;
};
if (!req.person) return narrow(rows);
const p = docNorm_(req.person);
const own = narrow(rows.filter(function(x) { return docNorm_(x.person) === p; }));
if (own.length) return own;
return narrow(rows.filter(function(x) { return docNorm_(x.person) === 'family'; }));
}

function documentLabel_(row) {
const details = vaultDetailsWords_(row.details, row.category).trim();
const parts = [row.person, row.provider, details, row.accountLabel].filter(function(x) { return String(x || '').trim(); });
return parts.join(' · ') || 'Document';
}

/** Active vault rows that have a DocumentLink. */
function documentRows_(ss) {
const sh = getVaultSheet_(ss);
if (!sh || sh.getLastRow() < 2) return [];
const col = getVaultColumnMap_(sh);
if (col.DocumentLink === undefined) return [];
const rows = sh.getRange(2, 1, sh.getLastRow() - 1, sh.getLastColumn()).getDisplayValues();
const out = [];
rows.forEach(function(r, i) {
if (normalizeVaultText_(r[col.Status]) !== 'active') return;
const link = String(r[col.DocumentLink] || '').trim();
if (!link) return;
const row = {rowNumber: i + 2, person: String(r[col.Person] || '').trim(), provider: String(r[col.Provider] || '').trim(), details: String(r[col.RecordDetails] || '').trim(), category: String(r[col.RecordCategory] || '').trim(), accountLabel: String(r[col.AccountLabel] || '').trim(), link: link, delivery: col.DocumentDelivery !== undefined ? normalizeVaultText_(r[col.DocumentDelivery]) : ''};
row.hay = docNorm_([row.person, row.provider, row.details, row.category, row.accountLabel].join(' '));
out.push(row);
});
return out;
}

/** Pure: how a Drive file can be delivered. */
function documentDeliveryKind_(mime, sizeBytes, maxDocMb) {
const m = String(mime || '').toLowerCase();
const mb = Number(sizeBytes) / 1048576;
if (/^image\/(jpeg|png)$/.test(m)) return mb <= 5 ? 'image' : 'link';
if (/^(application\/pdf|application\/msword|application\/vnd\.ms-excel|application\/vnd\.ms-powerpoint|text\/plain|application\/vnd\.openxmlformats-officedocument\.(wordprocessingml\.document|spreadsheetml\.sheet|presentationml\.presentation))$/.test(m)) return mb <= (maxDocMb || 20) ? 'document' : 'link';
return 'link';
}

function documentExtension_(mime) {
const m = String(mime || '').toLowerCase();
if (m === 'application/pdf') return '.pdf';
if (m === 'image/jpeg') return '.jpg';
if (m === 'image/png') return '.png';
if (/wordprocessingml|msword/.test(m)) return '.docx';
if (/spreadsheetml|ms-excel/.test(m)) return '.xlsx';
if (/presentationml|ms-powerpoint/.test(m)) return '.pptx';
if (m === 'text/plain') return '.txt';
return '';
}

function safeDocFilename_(label, mime) {
const base = String(label || 'Document').replace(/[^A-Za-z0-9 ._-]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/ /g, '_').slice(0, 60) || 'Document';
return base + documentExtension_(mime);
}

function uploadWhatsAppMedia_(blob, filename, mime) {
const phoneId = prop_('WHATSAPP_PHONE_NUMBER_ID', true);
const token = prop_('WHATSAPP_ACCESS_TOKEN', true);
const url = 'https://graph.facebook.com/' + (prop_('META_GRAPH_VERSION', false) || 'v23.0') + '/' + encodeURIComponent(phoneId) + '/media';
const res = UrlFetchApp.fetch(url, {method: 'post', headers: {Authorization: 'Bearer ' + token}, payload: {messaging_product: 'whatsapp', type: mime, file: blob.setName(filename)}, muteHttpExceptions: true});
const code = res.getResponseCode();
if (code < 200 || code >= 300) throw new Error('WhatsApp media upload failed HTTP ' + code);
const id = JSON.parse(res.getContentText()).id;
if (!id) throw new Error('WhatsApp media upload returned no id');
return String(id);
}

function sendWhatsAppMediaMessage_(phone, kind, mediaId, filename, caption) {
const phoneId = prop_('WHATSAPP_PHONE_NUMBER_ID', true);
const token = prop_('WHATSAPP_ACCESS_TOKEN', true);
const media = kind === 'image' ? {id: mediaId, caption: String(caption || '').slice(0, 1000)} : {id: mediaId, filename: filename, caption: String(caption || '').slice(0, 1000)};
const payload = {messaging_product: 'whatsapp', recipient_type: 'individual', to: cleanPhone_(phone), type: kind === 'image' ? 'image' : 'document'};
payload[payload.type] = media;
const res = UrlFetchApp.fetch('https://graph.facebook.com/' + (prop_('META_GRAPH_VERSION', false) || 'v23.0') + '/' + encodeURIComponent(phoneId) + '/messages', {method: 'post', contentType: 'application/json', headers: {Authorization: 'Bearer ' + token}, payload: JSON.stringify(payload), muteHttpExceptions: true});
const code = res.getResponseCode();
if (code < 200 || code >= 300) throw new Error('WhatsApp document send failed HTTP ' + code);
return true;
}

/** Sends one document: attached file when possible, otherwise the Drive link. Never throws. */
function deliverVaultDocument_(sender, row) {
const links = splitDocLinks_(row.link);
if (links.length <= 1) return deliverOneVaultDocument_(sender, row, '');
const modes = [];
links.slice(0, UPLOAD_MAX_FILES_ + 4).forEach(function(l, i) {
const copy = {}; Object.keys(row).forEach(function(k) { copy[k] = row[k]; });
copy.link = l;
modes.push(deliverOneVaultDocument_(sender, copy, documentLabel_(row) + ' (' + (i + 1) + ' of ' + links.length + ')'));
});
return modes.join(',');
}

function deliverOneVaultDocument_(sender, row, labelOverride) {
const label = labelOverride || documentLabel_(row);
const linkText = function(why) { return '📎 ' + label + '\n' + why + '\n' + row.link + '\n(The link opens only for the Google accounts it is shared with.)'; };
let mode = 'LINK';
try {
if (isDebugToSheet_()) {
sendWhatsAppMessage_(sender, '📎 [debug] Document would be sent as a file: ' + label + '\n' + row.link);
return 'DEBUG';
}
const ref = extractDriveFileId_(row.link);
if (row.delivery === 'link' || ref.kind !== 'file') {
sendWhatsAppMessage_(sender, linkText(row.delivery === 'link' ? 'Drive link:' : 'Drive link (this is a folder or an unrecognised link):'));
return 'LINK';
}
const file = DriveApp.getFileById(ref.id);
const mime = String(file.getMimeType() || '');
const kind = documentDeliveryKind_(mime, file.getSize(), Number(prop_('DOC_MAX_MB', false)) || 20);
if (kind === 'link') {
sendWhatsAppMessage_(sender, linkText('This file type or size cannot be attached, so here is the Drive link:'));
return 'LINK';
}
const name = safeDocFilename_(label, mime);
const mediaId = uploadWhatsAppMedia_(file.getBlob(), name, mime);
sendWhatsAppMediaMessage_(sender, kind, mediaId, name, '📎 ' + label);
mode = 'FILE';
return mode;
} catch (err) {
appendWebhookLog_('VAULT_DOCUMENT_SEND_ERROR', 'Document could not be attached; link sent instead', 'row=' + row.rowNumber, sender, '', err);
try { sendWhatsAppMessage_(sender, linkText('I could not attach the file, so here is the Drive link:')); mode = 'LINK_AFTER_ERROR'; } catch (caught_) { logCatch_('deliverOneVaultDocument_', caught_); mode = 'FAILED'; }
return mode;
} finally {
securityEvent_('VAULT_DOCUMENT_SENT', 'Document delivered as ' + mode + ': ' + label.slice(0, 120) + ' (row ' + row.rowNumber + ')', sender, false);
}
}

/** Returns true when the message was a document request or the DOCUMENTS command (handled, with a reply). */
function handleDocumentCommand_(sender, text, ss) {
const isList = isDocumentListRequest_(text);
let rows = null;
if (!isList && !isDocumentRequest_(text)) {
// Generic wording ("property documents"): only a document request when the words match a stored document.
const n = docNorm_(text);
if (!DOC_WORD_RE_.test(n) || /\d/.test(text) || n.split(' ').length > 7) return false;
try { rows = documentRows_(ss); } catch (caught_) { logCatch_('handleDocumentCommand_', caught_); return false; }
const words = documentRequestFromText_(text, '', rows.map(function(r) { return r.person; })).content;
if (!words.length || !rows.some(function(r) { return words.some(function(w) { return docHasWord_(r.hay, w); }); })) return false;
}
const cache = CacheService.getScriptCache();
if (!isAuthenticatedSender_(sender, cache)) {
sendWhatsAppMessage_(sender, '🔒 Documents are locked. Send PIN followed by your PIN first.');
return true;
}
try { if (!rows) rows = documentRows_(ss); }
catch (err) { appendWebhookLog_('VAULT_DOCUMENT_LOOKUP_ERROR', 'Could not read documents from PASSWORD_VAULT', '', sender, '', err); sendWhatsAppMessage_(sender, 'I could not read the document list. Check the PASSWORD_VAULT sheet.'); return true; }
// v19.49: "fetch asha pan card" may mean the NUMBER, not a picture. Unless the user asked for a file (image/photo/copy/scan/pdf/document), hand over to the normal vault lookup when no document fits.
const wantsFile49 = /\b(image|images|photo|photos|picture|pictures|pic|pics|scan|scanned|copy|copies|pdf|documents?|files?|front|back|attachment)\b/i.test(text);
if (!rows.length) { if (!isList && !wantsFile49) return false; sendWhatsAppMessage_(sender, 'No documents are stored yet. Add a Drive link in the DocumentLink column of PASSWORD_VAULT.'); return true; }
if (isList) {
sendWhatsAppMessage_(sender, ('📁 Documents available (' + rows.length + '):\n' + rows.map(function(r, i) { return (i + 1) + '. ' + documentLabel_(r); }).join('\n') + '\n\nAsk for one, e.g. “Asha passport copy”. A fresh PIN is needed each time.').slice(0, 3500));
return true;
}
const persons = rows.map(function(r) { return r.person; }).filter(function(p) { return p; });
let person = inferVaultPersonFromAliases_(ss, text) || '';
if (!person) {
const norm = docNorm_(text);
const found = persons.filter(function(p, i) { return persons.indexOf(p) === i && docHasWord_(norm, docNorm_(p)); });
if (found.length === 1) person = found[0];
}
if (!person) person = inferVaultCriteriaFromText_(text).person || '';
const req = documentRequestFromText_(text, person, persons);
const matches = matchDocumentRows_(rows, req);
if (!matches.length) { if (!wantsFile49) return false; sendWhatsAppMessage_(sender, noDocumentReply_(ss, text)); return true; }
if (matches.length > 3) { vaultPickFromRows_(sender, matches, 'That matches ' + matches.length + ' documents.', true); return true; }
const senderHash = sha256Hex_(sender).slice(0, 32);
if (!consumeFreshVaultPin_(sender)) {
cache.put('VAULT_PIN_PENDING_' + senderHash, JSON.stringify({docText: String(text).slice(0, 300), at: Date.now()}), 600);
sendWhatsAppMessage_(sender, '🔒 For documents, send PIN followed by your PIN. I will send ' + (matches.length === 1 ? 'the document' : 'the ' + matches.length + ' documents') + ' right after verification.');
securityEvent_('VAULT_FRESH_PIN_REQUIRED', 'Document request paused pending fresh PIN verification', sender, false);
return true;
}
cache.remove('VAULT_PIN_PENDING_' + senderHash);
// "asha passport back": send only that side (files are stored front first, then back).
const tNorm50 = docNorm_(text);
const side50 = /\bfront\b/.test(tNorm50) && !/\bback\b/.test(tNorm50) ? 0 : (/\bback\b/.test(tNorm50) && !/\bfront\b/.test(tNorm50) ? 1 : -1);
matches.forEach(function(r) {
let row = r;
if (side50 >= 0) {
const ls = splitDocLinks_(r.link);
if (ls.length > 1) {
// Pick by file name first (newest match wins, "(old)" files are ignored); fall back to position (front = 1st, back = 2nd).
const want = side50 === 0 ? /front/i : /back/i;
let pick = -1;
ls.forEach(function(l, idx) { try { const ref = extractDriveFileId_(l); if (ref.kind === 'file') { const nm = String(DriveApp.getFileById(ref.id).getName()); if (want.test(nm) && !/\(old\)\s*$/i.test(nm)) pick = idx; } } catch (nameErr) { /* position fallback */ } });
if (pick < 0) pick = Math.min(side50, ls.length - 1);
row = Object.assign({}, r, {link: ls[pick]});
}
}
deliverVaultDocument_(sender, row);
});
return true;
}

/* ========================================================================== */
/* BACKEND UPLOAD (v19.50): drop files in a Drive folder, run importVaultDocuments */
/*                                                                            */
/*  FILE NAME  =  Person__Item__Provider__Side.ext   (Provider and Side optional) */
/*   Asha__Passport__front.jpg            Asha__Passport__back.jpg              */
/*   Meena__Bank Card__HDFC__front.jpg Meena__Bank Card__HDFC__back.jpg   */
/*   Asha__Cheque Book__HDFC.pdf          Family__Home Papers.pdf               */
/*   Asha__Health Insurance__ICICI Lombard__page2.pdf                           */
/*  Separator: two underscores (or " - "). Side: front, back, page2, page3...   */
/*  Several files with the same Person+Item+Provider go on ONE vault row, in    */
/*  side order, so "asha passport back" sends only the back.                    */
/*  Folder: Drive folder "Family Vault Inbox" (or DOC_INBOX_FOLDER_ID).         */
/*  Done files move to its "Imported" subfolder. Nothing is sent to WhatsApp.   */
/* ========================================================================== */

/** Pure: "Asha__Passport__back.jpg" -> {person, item, provider, side, rank} or null. */
function parseBackendDocName_(filename) {
let base = String(filename || '').replace(/\.[A-Za-z0-9]{2,5}$/, '').trim();
if (!base) return null;
let parts = base.indexOf('__') >= 0 ? base.split('__') : base.split(/\s+-\s+/);
parts = parts.map(function(x) { return x.replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim(); }).filter(Boolean);
if (parts.length && /^\d{4}-\d{2}-\d{2}$/.test(parts[parts.length - 1])) parts.pop();
let side = '', rank = 9;
if (parts.length > 2) {
const last = parts[parts.length - 1].toLowerCase();
const m = last.match(/^(front|back|side ?([12])|page ?(\d{1,2})|p ?(\d{1,2})|(\d{1,2}))$/);
if (m) {
side = last; parts.pop();
rank = last === 'front' ? 0 : last === 'back' ? 1 : Number(m[2] || m[3] || m[4] || m[5] || 9) + 1;
}
}
if (parts.length < 2) return null;
return {person: parts[0], item: parts[1], provider: parts[2] || '', side: side, rank: rank};
}

function backendInboxFolder_() {
const fixed = String(prop_('DOC_INBOX_FOLDER_ID', false) || '').trim();
if (fixed) return DriveApp.getFolderById(fixed);
const it = DriveApp.getRootFolder().getFoldersByName('Family Vault Inbox');
return it.hasNext() ? it.next() : DriveApp.getRootFolder().createFolder('Family Vault Inbox');
}

/** Pure-ish: the vault Details name for an item word, using the keyword table. */
function backendDetailsFor_(item) {
const kw = vaultKeywordLookup_(item);
if (kw && kw.details) return {details: kw.details, category: kw.category === 'ANY' ? 'OTHER' : kw.category};
return {details: String(item || '').trim().toUpperCase().replace(/[\s-]+/g, '_').slice(0, 60), category: 'OTHER'};
}

/**
 * Run from the editor. Links every correctly named file in the inbox to PASSWORD_VAULT (see the convention above).
 * Safe to run repeatedly. Returns and logs a report. Never sends anything.
 */
function importVaultDocuments() {
const ss = spreadsheet_();
const report = [];
const lock = LockService.getScriptLock();
lock.waitLock(20000);
try {
const inbox = backendInboxFolder_();
const sh = getVaultSheet_(ss);
if (!sh) throw new Error('PASSWORD_VAULT not found');
let col = getVaultColumnMap_(sh);
if (col.DocumentLink === undefined) { sh.getRange(1, sh.getLastColumn() + 1).setValue('DocumentLink'); col = getVaultColumnMap_(sh); }
const files = [];
const it = inbox.getFiles();
while (it.hasNext()) files.push(it.next());
if (!files.length) { report.push('Inbox "' + inbox.getName() + '" is empty. Name files like Asha__Passport__front.jpg and drop them there.'); }
const groups = {};
files.forEach(function(f) {
const name = String(f.getName());
const pn = parseBackendDocName_(name);
if (!pn) { report.push('SKIPPED ' + name + ' — name needs at least Person__Item (for example Asha__Passport__front.jpg).'); return; }
let person = /^(family|all|everyone)$/i.test(pn.person) ? 'Family' : inferPersonFromKnownNames_(ss, pn.person);
if (!person) { report.push('SKIPPED ' + name + ' — I do not know the person “' + pn.person + '”. Use the name exactly as in PASSWORD_VAULT or family_members.'); return; }
const dt = backendDetailsFor_(pn.item);
const provider = pn.provider ? (pn.provider.length <= 5 ? pn.provider.toUpperCase() : pn.provider.replace(/\b([a-z])/g, function(c) { return c.toUpperCase(); })) : '';
const key = [normalizeVaultText_(person), dt.details, normalizeVaultText_(provider)].join('|');
(groups[key] = groups[key] || {person: person, dt: dt, provider: provider, items: []}).items.push({file: f, name: name, rank: pn.rank});
});
let imported = null;
const importedFolder = function() { if (imported) return imported; const q = inbox.getFoldersByName('Imported'); imported = q.hasNext() ? q.next() : inbox.createFolder('Imported'); return imported; };
const dateText = Utilities.formatDate(now_(), IST_TZ_, 'yyyyMMdd');
Object.keys(groups).forEach(function(k) {
const g = groups[k];
g.items.sort(function(a, b) { return a.rank - b.rank || (a.name < b.name ? -1 : 1); });
const rows = vaultRowsForUpload_(ss).filter(function(r) {
return vaultPersonMatches_(r.person, g.person) && vaultFieldMatches_(r.details, g.dt.details, 'details') && (!g.provider || vaultFieldMatches_(r.provider, g.provider, 'provider'));
});
if (rows.length > 1 && !g.provider) { g.items.forEach(function(x) { report.push('SKIPPED ' + x.name + ' — ' + rows.length + ' records fit “' + g.person + ' ' + g.dt.details + '”. Add the provider: ' + g.person + '__' + g.items[0].name.split('__')[1] + '__HDFC__front.jpg'); }); return; }
const newLinks = g.items.map(function(x) { return x.file.getUrl(); });
if (rows.length >= 1) {
const target = rows[0];
const have = splitDocLinks_(target.link);
const haveIds = have.map(function(l) { return extractDriveFileId_(l).id; });
const add = newLinks.filter(function(l) { return haveIds.indexOf(extractDriveFileId_(l).id) < 0; });
sh.getRange(target.rowNumber, col.DocumentLink + 1).setValue(have.concat(add).join('\n'));
report.push('LINKED ' + g.items.length + ' file(s) to row ' + target.rowNumber + ' (' + documentLabel_(target) + ')');
} else {
const width = sh.getLastColumn();
const row = new Array(width).fill('');
const put = function(key, v) { if (col[key] !== undefined) row[col[key]] = v; };
put('RecordID', 'DOC-' + dateText + '-' + Utilities.getUuid().slice(0, 4).toUpperCase());
put('RecordCategory', g.dt.category);
put('RecordDetails', g.dt.details);
put('Person', g.person);
put('Provider', sanitizeSheetText_(g.provider));
put('RecordValue', 'See document');
put('Encrypted', 'No');
put('Status', 'Active');
put('DocumentLink', newLinks.join('\n'));
sh.appendRow(row);
report.push('NEW RECORD row ' + sh.getLastRow() + ': ' + g.person + (g.provider ? ' · ' + g.provider : '') + ' · ' + g.dt.details.replace(/_/g, ' ').toLowerCase() + ' with ' + g.items.length + ' file(s)');
}
g.items.forEach(function(x) { try { x.file.moveTo(importedFolder()); } catch (mv) { report.push('NOTE ' + x.name + ' stays in the inbox (could not move it): it will be skipped next time because it is already linked.'); } });
});
securityEvent_('VAULT_DOCUMENT_IMPORTED', 'Backend import: ' + files.length + ' file(s) seen', 'backend', false);
} finally { try { lock.releaseLock(); } catch (_) {} }
const out = report.join('\n') || 'Nothing to import.';
console.log(out);
return out;
}

/** Run once from the editor: triggers Google's permission prompt for Drive access (needed to attach files). */
/**
 * Run ONCE from the editor. Makes every Timestamp column (WebhookLogs, expenses, SecurityEvents, whatsapp_logs...) display in IST.
 * The stored moments do not change, only how the sheet shows them. Also reports the script timezone.
 */
function setSpreadsheetTimeZoneToIst() {
const ss = spreadsheet_();
const before = ss.getSpreadsheetTimeZone();
if (before !== IST_TZ_) ss.setSpreadsheetTimeZone(IST_TZ_);
const out = 'Spreadsheet timezone: ' + before + ' -> ' + ss.getSpreadsheetTimeZone() + '. Script timezone: ' + Session.getScriptTimeZone() + (Session.getScriptTimeZone() === IST_TZ_ ? ' (OK).' : ' (change appsscript.json "timeZone" to "' + IST_TZ_ + '" and redeploy).');
console.log(out);
return out;
}

/**
 * ONE-CLICK SETUP. Run this from the editor after every update (it is safe to run again and again).
 * It never overwrites data, PINs, keys or Script Properties. It:
 *   1. sets the spreadsheet timezone to IST          5. installs / replaces every trigger (briefing, watchdog,
 *   2. grants full Drive access (uploads)               LED refresh, log cleanup, dead-man check if enabled)
 *   3. creates / repairs every sheet and header      6. runs the health check and lists what still needs you
 *   4. adds missing columns and dropdowns            7. writes a SETUP row to WebhookLogs
 * Not done here on purpose: your PIN (run setupHashFinancialPin yourself) and your Meta/WhatsApp keys.
 */
function setupEverything() {
const steps = [];
const run = function(name, fn) {
try { const r = fn(); steps.push('✅ ' + name + (r ? ' — ' + r : '')); }
catch (err) { steps.push('❌ ' + name + ' — ' + String(err && err.message || err).slice(0, 160)); try { appendWebhookLog_('SETUP_STEP_FAILED', 'setupEverything step failed: ' + name, '', '', '', err); } catch (caught_) { console.warn(caught_); } }
};
const ss = spreadsheet_();
run('Spreadsheet timezone = IST', function() { return setSpreadsheetTimeZoneToIst(); });
run('Drive access (full)', function() { authorizeDriveAccess(); return 'granted'; });
run('Security + log sheets', function() { initializeSecuritySheets(); });
run('Vault + intent sheets', function() { initializeVaultSheets_(); });
run('Expense sheet headers', function() { const sh = ss.getSheetByName(CFG.EXPENSE_SHEET); if (!sh) return 'no expenses sheet yet (created on first expense)'; ensureExpenseHeaders_(sh); return 'checked'; });
run('Expense alias sheet', function() { setupExpenseAliasSheet(); });
run('Reminder + family sheets', function() { setupReminderSheets(); });
run('Expense, Money Review and phrasebook sheets', function() { return createMissingBotSheets_(ss); });
run('MF-tracker sheets (read-only check)', function() { return mfTrackerSheetsReport_(ss); });
run('Dead-man release sheet', function() { ensureDeadmanReleaseSheet_(ss); });
run('Trigger: daily briefing 10:00-11:00 + watchdog 12:00', function() { installDailyCombinedBriefingTrigger(); });
run('Trigger: LED status refresh 00:10', function() { installLedStatusExpenseTrigger(); });
run('Trigger: timed reminders every 15 min', function() { return installTimedReminderTrigger(); });
run('Trigger: log cleanup 06:00', function() { installDailyWebhookLogsCleanupTrigger(); });
run('Trigger: expenses backup ~02:30', function() { return installExpenseBackupTrigger(); });
run('First backup of expenses_ai (Drive folder "Family Finance Backups")', function() { const r = backupExpensesNow_(); props_().setProperty('BACKUP_LAST_OK', todayIst_()); PROPS_MEMO_ = null; return r.file + ' — ' + r.sheets.map(function(x) { return x.name + ' ' + x.rows + ' rows'; }).join(', '); });
run('Trigger: dead-man check 10:00 (only if DEADMAN_ENABLED=1)', function() { CacheService.getScriptCache().remove('DM_TRIG_SYNC'); ensureDeadmanTrigger_(); return String(prop_('DEADMAN_ENABLED', false) || '').trim() === '1' ? 'on' : 'off (not enabled)'; });
run('Trigger: weekly money review Mondays ~20:00 (only if WHATSAPP_TEMPLATE_WEEKLY_REVIEW is set)', function() { if (!String(prop_('WHATSAPP_TEMPLATE_WEEKLY_REVIEW', false) || '').trim()) return 'skipped (set WHATSAPP_TEMPLATE_WEEKLY_REVIEW first, then run setupEverything again)'; return installWeeklyMoneyReviewTrigger(); }); // v19.83
let health = null;
run('Health check', function() { health = debugHealthCheck(); return health && health.problems && health.problems.length ? health.problems.length + ' item(s) need you' : 'no problems'; });
const triggers = ScriptApp.getProjectTriggers().map(function(t) { return t.getHandlerFunction(); }).sort();
const failedSteps = steps.filter(function(x) { return /^❌/.test(x); }).length;
const out = ['SETUP FINISHED — ' + (failedSteps ? failedSteps + ' STEP(S) FAILED' : '0 FAILURES') + ' (' + Utilities.formatDate(now_(), IST_TZ_, 'd MMM yyyy HH:mm') + ' IST)', ''].concat(steps);
out.push('Weekly Money Review: installed automatically when WHATSAPP_TEMPLATE_WEEKLY_REVIEW is set (the template must be Approved in Meta, with the same language).');
out.push('', 'Triggers now installed: ' + (triggers.join(', ') || 'none'));
if (health && health.problems && health.problems.length) { out.push('', 'STILL NEEDS YOU:'); health.problems.forEach(function(p) { out.push('• ' + p); }); }
out.push('', 'Always manual: deploy a NEW VERSION of the web app after pasting new code; PIN (setupHashFinancialPin); Meta templates and Script Properties.');
const text = out.join('\n');
console.log(text);
try { appendWebhookLog_('SETUP_COMPLETED', 'setupEverything finished', steps.filter(function(x) { return x.indexOf('❌') === 0; }).length + ' failed step(s)', '', '', null); } catch (caught_) { console.warn(caught_); }
return text;
}

/**
 * Creates every bot sheet that is missing, with its header row only. A sheet that already exists is never touched
 * (getOrCreateSheet_ writes headers only into a completely empty sheet). Returns a one-line report.
 */
function createMissingBotSheets_(ss) {
const wanted = [[CFG.EXPENSE_SHEET, EXPENSE_HEADERS_.slice()], [MR_PROPOSALS_SHEET_, MR_PROPOSAL_HEADERS_.slice()], [MR_LOG_SHEET_, MR_LOG_HEADERS_.slice()]];
const made = [];
wanted.forEach(function(w) { if (!ss.getSheetByName(w[0])) { getOrCreateSheet_(ss, w[0], w[1]); made.push(w[0]); } });
if (!ss.getSheetByName(QM_SHEET_) || !ss.getSheetByName(QM_LOG_SHEET_)) { setupQuestionMap(); made.push(QM_SHEET_ + ' / ' + QM_LOG_SHEET_); }
if (!ss.getSheetByName(CFG.LED_SHEET)) { ledStatusStarter_(ss); made.push(CFG.LED_SHEET + ' (starter layout)'); }
return made.length ? 'created: ' + made.join(', ') : 'all present, nothing changed';
}

/**
 * Only called when LED_STATUS does not exist. The bot WRITES B4 (last 12 months spend), B38 (monthly average), B39 (last month) and H7 (previous 12 months);
 * it READS B20:B28 (device values: B20 health 0-100, then eight LED statuses 0-2) and B40/B41 (retirement ages for the daily briefing). Labels only: link B20:B28 and B40:B41 to your own tracker formulas.
 */
function ledStatusStarter_(ss) {
const sh = ss.insertSheet(CFG.LED_SHEET);
const put = function(a1, v) { const m = /^([A-Z])(\d+)$/.exec(a1); sh.getRange(Number(m[2]), m[1].charCodeAt(0) - 64).setValue(v); };
put('A1', 'LED_STATUS - starter layout. Cells marked (bot) are written by the bot; cells marked (you) must be linked to your own tracker formulas.');
put('A4', 'Last 12 complete months of recurring spend (bot)');
put('A20', 'Overall health 0-100 (you)');
for (let r = 21; r <= 28; r++) { put('A' + r, 'LED ' + (r - 20) + ' status 0, 1 or 2 (you; meaning is set by your device)'); }
for (let r = 20; r <= 28; r++) { put('B' + r, 0); }
put('A38', 'Latest monthly average (bot)'); put('A39', 'Last complete month (bot)'); put('G7', 'Previous 12 months (bot) in H7');
put('A40', 'Age the retirement fund lasts to (you)'); put('A41', 'Age debt funds alone last to (you)');
return sh;
}

/** Read-only: the tracker itself uses Settings, Dashboard and Transactions; they come with the MF-tracker template and are never created or edited here. */
function mfTrackerSheetsReport_(ss) {
const names = ['Settings', 'Dashboard', 'Transactions'];
const missing = names.filter(function(n) { return !ss.getSheetByName(n); });
return missing.length ? 'missing (they come with the MF-tracker template, not created here): ' + missing.join(', ') : 'all present';
}

function authorizeDriveAccess() {
// Creating (and trashing) a throw-away folder makes Google ask for FULL Drive access
// (https://www.googleapis.com/auth/drive). Merely reading the root folder only asks for read access,
// which is why uploads and attachments failed even after this function had been run.
const root = DriveApp.getRootFolder();
const tmp = DriveApp.createFolder('_bot_permission_test_' + Date.now());
const f = tmp.createFile('test.txt', 'ok');
f.getBlob();
f.setTrashed(true);
tmp.setTrashed(true);
console.log('Drive FULL access OK for: ' + root.getName() + '. Now deploy a NEW VERSION of the web app (Deploy > Manage deployments > edit > Version: New version > Deploy).');
}

/** Editor helper: checks every DocumentLink (reachable, type, size, how it will be sent). Sends nothing. */
function debugCheckVaultDocuments() {
const rows = [];
documentRows_(spreadsheet_()).forEach(function(r0) { const ls = splitDocLinks_(r0.link); (ls.length > 1 ? ls : [r0.link]).forEach(function(l, i) { const c = {}; Object.keys(r0).forEach(function(k) { c[k] = r0[k]; }); c.link = l; c.partNo = ls.length > 1 ? i + 1 : 0; rows.push(c); }); });
const report = rows.map(function(r) {
const ref = extractDriveFileId_(r.link);
if (ref.kind !== 'file') return documentLabel_(r) + ': ' + (ref.kind === 'folder' ? 'FOLDER link, will send link only' : 'link not recognised');
try {
const f = DriveApp.getFileById(ref.id);
const kind = documentDeliveryKind_(f.getMimeType(), f.getSize(), Number(prop_('DOC_MAX_MB', false)) || 20);
return documentLabel_(r) + ': OK, ' + f.getMimeType() + ', ' + Math.round(f.getSize() / 1024) + ' KB, will be sent as ' + (r.delivery === 'link' ? 'LINK (forced)' : kind.toUpperCase());
} catch (err) { return documentLabel_(r) + ': CANNOT OPEN (' + String(err && err.message || err).slice(0, 80) + ')'; }
});
console.log(report.length ? report.join('\n') : 'No documents found. Add a DocumentLink column to PASSWORD_VAULT.');
return report;
}

function testVaultDocuments_() {
assertEq_('id file', JSON.stringify(extractDriveFileId_('https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUv/view?usp=sharing')), JSON.stringify({id: '1AbCdEfGhIjKlMnOpQrStUv', kind: 'file'}));
assertEq_('id open', extractDriveFileId_('https://drive.google.com/open?id=1AbCdEfGhIjKlMnOpQrStUv').id, '1AbCdEfGhIjKlMnOpQrStUv');
assertEq_('id folder', extractDriveFileId_('https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOpQrStUv').kind, 'folder');
assertEq_('id bad', extractDriveFileId_('hello').kind, '');
assertEq_('req passport copy', isDocumentRequest_('Asha passport copy'), true);
assertEq_('req send aadhaar', isDocumentRequest_('please send Meera aadhar pdf'), true);
assertEq_('req cheque leaf', isDocumentRequest_('cheque leaf HDFC'), false); // no document word and no verb
assertEq_('req cheque leaf copy', isDocumentRequest_('HDFC cheque leaf copy'), true);
assertEq_('req send passport', isDocumentRequest_('send me Asha passport'), true);
assertEq_('aadhaar number is a lookup', isDocumentRequest_('Asha Aadhaar number'), false);
assertEq_('send aadhaar number is a lookup', isDocumentRequest_('send me Asha aadhaar number'), false);
assertEq_('expense with amount', isDocumentRequest_('Xerox copy 20'), false);
assertEq_('expense passport photos', isDocumentRequest_('Passport photos 300'), false);
assertEq_('plain chat', isDocumentRequest_('hello how are you'), false);
assertEq_('list', isDocumentListRequest_('documents') && isDocumentListRequest_('Show my documents?') && isDocumentListRequest_('list documents'), true);
assertEq_('list not a request', isDocumentListRequest_('documents 500'), false);
const rows = [
{person: 'Asha', provider: 'Govt', details: 'PASSPORT', category: 'NUMBER', accountLabel: '', hay: docNorm_('Asha Govt PASSPORT NUMBER')},
{person: 'Asha', provider: 'Govt', details: 'AADHAAR', category: 'NUMBER', accountLabel: '', hay: docNorm_('Asha Govt AADHAAR NUMBER')},
{person: 'Meera', provider: 'Govt', details: 'AADHAAR', category: 'NUMBER', accountLabel: '', hay: docNorm_('Meera Govt AADHAAR NUMBER')},
{person: 'Asha', provider: 'HDFC', details: 'CANCELLED_CHEQUE', category: 'OTHER', accountLabel: 'Savings', hay: docNorm_('Asha HDFC CANCELLED_CHEQUE OTHER Savings')},
{person: 'Asha', provider: 'ICICI', details: 'CANCELLED_CHEQUE', category: 'OTHER', accountLabel: 'Savings', hay: docNorm_('Asha ICICI CANCELLED_CHEQUE OTHER Savings')},
{person: 'Family', provider: 'ICICI Lombard', details: 'HEALTH_INSURANCE', category: 'POLICY_NUMBER', accountLabel: '', hay: docNorm_('Family ICICI Lombard HEALTH_INSURANCE POLICY_NUMBER')}
];
const persons = ['Asha', 'Meera', 'Family'];
const find = function(txt, person) { return matchDocumentRows_(rows, documentRequestFromText_(txt, person, persons)).map(function(r) { return r.provider + '/' + r.details; }).join(','); };
assertEq_('asha passport', find('Asha passport copy', 'Asha'), 'Govt/PASSPORT');
assertEq_('meera aadhaar', find('Meera aadhaar pdf', 'Meera'), 'Govt/AADHAAR');
assertEq_('hdfc cheque', find('Asha hdfc cheque leaf copy', 'Asha'), 'HDFC/CANCELLED_CHEQUE');
assertEq_('two cheques', find('Asha cheque copy', 'Asha'), 'HDFC/CANCELLED_CHEQUE,ICICI/CANCELLED_CHEQUE');
assertEq_('family health policy', find('health insurance pdf', ''), 'ICICI Lombard/HEALTH_INSURANCE');
assertEq_('unknown type for a person falls back to family rows', find('Meera health insurance copy', 'Meera'), 'ICICI Lombard/HEALTH_INSURANCE');
assertEq_('kind pdf', documentDeliveryKind_('application/pdf', 3 * 1048576, 20), 'document');
assertEq_('kind big pdf', documentDeliveryKind_('application/pdf', 30 * 1048576, 20), 'link');
assertEq_('kind jpg', documentDeliveryKind_('image/jpeg', 2 * 1048576, 20), 'image');
assertEq_('kind big jpg', documentDeliveryKind_('image/jpeg', 8 * 1048576, 20), 'link');
assertEq_('kind google doc', documentDeliveryKind_('application/vnd.google-apps.document', 100, 20), 'link');
assertEq_('filename', safeDocFilename_('Asha · Govt · passport', 'application/pdf'), 'Asha_Govt_passport.pdf');
return true;
}

function testExpenseAliasSheet_() {
const p = parseExpenseAliasRows_([['Coffee', 'eating out', 'YES', ''], ['  Tea  ', 'Eating Out', '', ''], ['xyz', 'Nonsense', 'YES', ''], ['milk', 'Groceries', 'NO', ''], ['', '', '', '']]);
assertEq_('alias parsed', JSON.stringify(p.map), JSON.stringify({coffee: 'Eating Out', tea: 'Eating Out'}));
assertEq_('bad category reported', p.problems.length, 1);
const map = {coffee: 'Eating Out', 'ice cream': 'Eating Out', cream: 'Groceries', milk: 'Groceries'};
assertEq_('simple', categoryFromAliasMap_('Coffee 450', map), 'Eating Out');
assertEq_('phrase beats part', categoryFromAliasMap_('ice cream 120', map), 'Eating Out');
assertEq_('ambiguous goes to AI', categoryFromAliasMap_('coffee and milk 300', map), null);
assertEq_('no match', categoryFromAliasMap_('xyzzy 300', map), null);
assertEq_('whole word only', categoryFromAliasMap_('coffeemaker 300', map), null);
const d = defaultExpenseAliases_();
assertEq_('defaults valid', parseExpenseAliasRows_(Object.keys(d).map(function(k) { return [k, d[k], 'YES', '']; })).problems.length, 0);
return true;
}

function testHelpAndAiNotes_() {
assertEq_('help plain', helpTopicFromText_('help'), 'MAIN');
assertEq_('help upper', helpTopicFromText_('HELP'), 'MAIN');
assertEq_('help punct', helpTopicFromText_('Help!'), 'MAIN');
assertEq_('menu', helpTopicFromText_('menu'), 'MAIN');
assertEq_('help topic', helpTopicFromText_('help vault'), 'RECORDS');
assertEq_('help reports', helpTopicFromText_('HELP reports'), 'REPORTS');
assertEq_('help protector', helpTopicFromText_('help dead man'), 'PROTECTOR');
assertEq_('not help: sentence', helpTopicFromText_('help me find my groceries 450 expense please'), null);
assertEq_('not help: expense', helpTopicFromText_('Helper 450'), null);
const t = buildHelpText_('MAIN', {authenticated: true, isOwner: true, deadmanEnabled: true, releaseDays: 21, maxPauseDays: 30});
assertEq_('help mentions protector', /Family protector/.test(t) && /DEADMAN STATUS/.test(t) && /EDIT/.test(t), true);
assertEq_('help not too long', t.length < 3500, true);
AI_USED_THIS_REQUEST_ = false;
const row = {amount: 450, category: 'Groceries', expenseDate: '2026-11-02', description: 'x', paymentMethod: 'UPI', isRecurring: true, needsReview: false, reviewNotes: ''};
const plain = formatExpenseConfirmation_([row]);
assertEq_('no AI mark', /Items for review: 0\.\n/.test(plain) && plain.indexOf('Generated by AI') < 0, true);
assertEq_('edit hint present', plain.indexOf('EDIT <new message>') > 0, true);
AI_USED_THIS_REQUEST_ = true;
const ai = formatExpenseConfirmation_([row]);
AI_USED_THIS_REQUEST_ = false;
assertEq_('AI mark after review line', /Items for review: 0\.\*\n/.test(ai) && /\n\* \*Generated by AI\* · AI calls this month: \d+/.test(ai), true);
return true;
}

function handleExpenseEditCommand_(sender, text, messageId, ss, authenticated) {
const cmd = parseEditCommand_(text);
if (!cmd) return false;
if (!authenticated) {
sendWhatsAppMessage_(sender, '🔒 Editing requires authentication for this phone. Send PIN followed by your PIN.');
return true;
}
if (!cmd.body) {
sendWhatsAppMessage_(sender, 'To correct your last expense, send EDIT followed by the corrected message, e.g. EDIT Coffee 450. It replaces your last logged message (within 24 hours).');
return true;
}
// Parse the corrected message exactly like a new expense: deterministic first, AI only for multi-item text.
let items = null;
const single = deterministicSingleExpense_(cmd.body);
if (single) {
items = [single];
} else {
try {
const parsed = parseAiJson_(callAiModel_(buildSystemPrompt_(true, ''), cmd.body));
if (parsed && parsed.intent === 'EXPENSE' && Array.isArray(parsed.expenses)) items = parsed.expenses;
} catch (err) {
if (isAiCapError_(err)) { sendWhatsAppMessage_(sender, AI_CAP_USER_MESSAGE_); return true; }
appendWebhookLog_('EXPENSE_EDIT_PARSE_FAILED', 'AI could not parse the corrected expense', safeAuditMessage_(cmd.body), sender, messageId, err);
}
}
const validated = items ? validateExpenses_(items, cmd.body) : [];
if (!validated.length) {
sendWhatsAppMessage_(sender, 'I could not read an expense in that message, so nothing was changed. Send EDIT followed by the corrected expense, e.g. EDIT Coffee 450.');
return true;
}

const sh = ss.getSheetByName(CFG.EXPENSE_SHEET);
if (!sh) { sendWhatsAppMessage_(sender, 'No expenses have been recorded yet, so there is nothing to edit.'); return true; }
const lock = LockService.getScriptLock();
lock.waitLock(10000);
let reply = '';
try {
const found = findLastExpenseBatch_(sh, sender);
if (found.error === 'none') {
reply = 'I could not find a recent expense of yours to edit.';
} else if (found.error === 'noack') {
reply = 'That message is not one of my recent expense confirmations (or it is older than the records I keep), so nothing was changed. Reply to the “✅ Expense recorded” message itself, or send ' + 'EDIT <new message> without replying to correct your last expense.';
} else if (found.error) {
reply = 'I could not edit because the expense sheet columns are not as expected. Nothing was changed.';
} else {
const col = found.col;
const stamp = found.rows[0].values[col.Timestamp];
const loggedAt = stamp instanceof Date ? stamp.getTime() : Date.parse(String(stamp));
if (!Number.isFinite(loggedAt)) {
reply = 'I could not verify when your last expense was logged, so nothing was changed. Please correct it in the sheet.';
} else if (now_().getTime() - loggedAt > EDIT_WINDOW_MS_) {
reply = 'Your last expense was logged more than 24 hours ago, so it cannot be edited here. Please correct it in the expense sheet.';
} else if (found.rows.length !== validated.length) {
reply = 'Your last message recorded ' + found.rows.length + ' expense' + (found.rows.length === 1 ? '' : 's') + ', but the corrected message has ' + validated.length + '. Nothing was changed. Please send EDIT with the same number of expenses, or fix it in the sheet.';
} else {
const editedOn = Utilities.formatDate(now_(), IST_TZ_, 'd MMM yyyy');
const lines = ['✏️ Expense corrected' + (validated.length === 1 ? '' : ' (' + validated.length + ' items)') + ':'];
found.rows.forEach(function(r, i) {
const x = validated[i];
const v = r.values;
const was = expenseEditLine_('Was:', v[col.Amount], v[col.Category], editDateText_(v[col.ExpenseDate]));
const now = expenseEditLine_('Now:', x.amount, x.category, x.expenseDate);
const set = function(name, value) { if (col[name] !== undefined) sh.getRange(r.rowNumber, col[name] + 1).setValue(value); };
set('ExpenseDate', x.expenseDate);
set('Amount', x.amount == null ? '' : x.amount);
set('Category', x.category);
set('BudgetBucket', x.budgetBucket);
set('PaymentMethod', x.paymentMethod);
set('Item Description', sanitizeSheetText_(String(x.description || '') + ' | User message: ' + cmd.body));
set('IncludeInRetirementBaseline', x.isRecurring ? 'Yes' : '');
set('IsRecurring', x.isRecurring ? 'Yes' : 'No');
set('NeedsReview', x.needsReview ? 'Yes' : 'No');
const note = (x.reviewNotes ? x.reviewNotes + '; ' : '') + 'Edited ' + editedOn + ' (was ' + (v[col.Amount] === '' ? 'no amount' : '₹' + v[col.Amount]) + ', ' + v[col.Category] + ')';
set('ReviewNotes', sanitizeSheetText_(note.slice(0, 500)));
lines.push(was, now, ' ' + x.description + ' | ' + x.paymentMethod + ' | Recurring: ' + (x.isRecurring ? 'Yes' : 'No'));
if (x.needsReview) lines.push(' ⚠️ Needs review: ' + (x.reviewNotes || 'Please check this row in expenses_ai'));
appendWebhookLog_('EXPENSE_EDITED', 'Last expense edited by sender', 'row=' + r.rowNumber + '; ' + was + ' -> ' + now, sender, messageId, null);
securityEvent_('EXPENSE_EDITED', ('row ' + r.rowNumber + ' by ' + logPhone_(sender) + ': ' + was + ' -> ' + now).replace(/\s+/g, ' '), sender, false); // v19.76: long-lived trail
});
reply = withAiFootnote_(lines.join('\n').slice(0, 3000), AI_TIP_EXPENSE_);
}
}
} finally {
lock.releaseLock();
}
sendWhatsAppMessage_(sender, reply);
return true;
}

