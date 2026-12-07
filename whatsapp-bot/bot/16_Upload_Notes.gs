/* ========================================================================== */
/* UPLOAD VIA WHATSAPP — photo / PDF → Google Drive → linked to PASSWORD_VAULT   */
/*   Send the file with a caption ("ICICI debit card", "Asha passport"), or say  */
/*   "upload icici debit card" first and then send the file. A fresh PIN is       */
/*   needed. The file goes to Drive folder "Family Vault Documents/<Person>"      */
/*   (or DOC_UPLOAD_FOLDER_ID), DocumentLink is set, and an older linked file is   */
/*   kept in Drive renamed "(old)". No matching vault row → a new row is created. */
/* ========================================================================== */

const UPLOAD_MIMES_ = ['image/jpeg', 'image/png', 'application/pdf', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'];
const UPLOAD_NOISE_ = ['upload', 'uploads', 'uploading', 'save', 'store', 'add', 'attach', 'link', 'put', 'picture', 'photo', 'pic', 'image', 'pdf', 'scan', 'scanned', 'document', 'copy', 'file', 'number', 'details', 'detail', 'record', 'drive', 'vault', 'password', 'this', 'new', 'my', 'our', 'the', 'a', 'an', 'of', 'for', 'to', 'in', 'into', 'on', 'with', 'and', 'please', 'it', 'as', 'is', 'also', 'another', 'append', 'front', 'back', 'rear', 'side', 'first', 'second', 'third', 'page', 'pages', 'both'];

function uploadStateKey_(sender) { return 'UPLOAD_STATE_' + sha256Hex_(cleanPhone_(sender)).slice(0, 32); }

/** Pure: "upload icici debit card picture to icici debit card number" -> {label, target}. */
function parseUploadLabel_(text) {
let s = String(text || '').replace(/\bpage\s*\d+\b/ig, ' ').replace(/\s+/g, ' ').trim();
const toSplit = s.split(/\b(?:to|into|against|for)\b/i);
let target = s;
if (toSplit.length > 1) { const right = toSplit.slice(1).join(' ').trim(); if (right) target = right; }
const clean = function(x) { return String(x || '').split(/[\s,.;:!?]+/).filter(function(w) { return w && UPLOAD_NOISE_.indexOf(w.toLowerCase()) < 0; }).join(' ').trim(); };
const label = clean(target) || clean(s);
return {label: label, target: clean(target) || label};
}

/** Pure: is this text the start of an upload ("upload ...", "save ... photo")? */
function isUploadStart_(text) {
const t = String(text || '');
if (/\d{4,}/.test(t.replace(/\s/g, ''))) return false; // never accept long digit runs (card numbers) in chat
return /^\s*(?:(?:please|pls|kindly)\s+|(?:i\s+)?(?:want|need|would\s+like)\s+to\s+|let\s+me\s+|can\s+you\s+)?upload(?:s|ing)?\b/i.test(t) || (/^\s*(?:save|store)\b/i.test(t) && /\b(photo|picture|pic|image|pdf|scan|document|copy)\b/i.test(t));
}

function vaultRowsForUpload_(ss) {
const sh = getVaultSheet_(ss);
if (!sh || sh.getLastRow() < 2) return [];
const col = getVaultColumnMap_(sh);
const rows = sh.getRange(2, 1, sh.getLastRow() - 1, sh.getLastColumn()).getDisplayValues();
const out = [];
rows.forEach(function(r, i) {
if (normalizeVaultText_(r[col.Status]) !== 'active') return;
const row = {rowNumber: i + 2, id: col.RecordID !== undefined ? String(r[col.RecordID] || '').trim() : '', ph: col.RecordValue !== undefined && isDocumentPlaceholderValue_(r[col.RecordValue]), person: String(r[col.Person] || '').trim(), provider: String(r[col.Provider] || '').trim(), details: String(r[col.RecordDetails] || '').trim(), category: String(r[col.RecordCategory] || '').trim(), accountLabel: String(r[col.AccountLabel] || '').trim(), link: col.DocumentLink !== undefined ? String(r[col.DocumentLink] || '').trim() : ''};
row.hay = docNorm_([row.person, row.provider, row.details, row.category, row.accountLabel].join(' '));
out.push(row);
});
return out;
}

/** Pure: "Family · Home Papers · home papers" becomes "Family · home papers" (no part repeated inside another). */
function uploadDisplayName_(row) {
const parts = [row.person, row.provider, String(row.details || '').replace(/_/g, ' ').toLowerCase()].filter(Boolean);
return parts.filter(function(p, i) { return !parts.some(function(q, j) { return j !== i && q.toLowerCase().indexOf(p.toLowerCase()) >= 0 && (q.length > p.length || j > i); }); }).join(' · ');
}

function uploadFingerprint_(row) { return sha256Hex_([row.person, row.provider, row.details].join('|')).slice(0, 16); }

/** Pure: new vault row values for a label with no match. */
function newVaultRowFromLabel_(label, person, req) {
const typeWords = [];
(req && req.types || []).forEach(function(d) { typeWords.push(d.k); });
const personWord = docNorm_(person || '');
const words = String(label || '').split(/\s+/).filter(function(w) { return w && !(personWord && isPersonWord_(docNorm_(w), personWord)); });
const title = function(w) { return w.charAt(0).toUpperCase() + w.slice(1).toLowerCase(); };
const content = (req && req.content || []).map(title);
const details = (words.join(' ') || String(label || 'Document')).toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 60) || 'DOCUMENT';
return {person: person || 'Family', provider: content.join(' '), details: details};
}

const UPLOAD_MAX_FILES_ = 6;
const UPLOAD_SIDE_RE_ = /\b(front|back|rear|side|first|second|third|page\s*\d+)\b/i;

function uploadSide_(caption) { const m = String(caption || '').match(UPLOAD_SIDE_RE_); return m ? m[1].toLowerCase().replace(/\s+/g, ' ') : ''; }
function uploadIsAppend_(caption) { return /^\s*(?:add|append|also|another)\b/i.test(String(caption || '')); }

/** Pure: a DocumentLink cell may hold several links (one per line): -> array of links. */
function splitDocLinks_(cell) {
return String(cell || '').split(/[\s,;]+/).filter(function(x) { return x && extractDriveFileId_(x).id; });
}

/** Keeps files that arrived while the upload was being prepared. */
function mergeUploadMedias_(sender, state) {
try {
const cur = JSON.parse(CacheService.getScriptCache().get(uploadStateKey_(sender)) || 'null');
if (!cur || !Array.isArray(cur.medias)) return;
const have = {};
(state.medias || []).forEach(function(m) { have[m.id] = true; });
state.medias = state.medias || [];
cur.medias.forEach(function(m) { if (!have[m.id] && state.medias.length < UPLOAD_MAX_FILES_) { state.medias.push(m); have[m.id] = true; } });
} catch (caught_) { logCatch_('mergeUploadMedias_', caught_);}
}


function uploadMimeOk_(mime) { return UPLOAD_MIMES_.indexOf(String(mime || '').toLowerCase()) >= 0; }

/** Entry: a media message arrived. Several files (front / back / pages) can be sent together. Returns true when handled. */
function handleMediaUpload_(sender, caption, media, ss) {
const cache = CacheService.getScriptCache();
if (!media || !media.id) return false;
if (!uploadMimeOk_(media.mime)) {
sendWhatsAppMessage_(sender, 'I can store JPEG or PNG pictures, PDF, Word and Excel files. This file type (' + String(media.mime || 'unknown').slice(0, 40) + ') is not supported.');
return true;
}
if (!isAuthenticatedSender_(sender, cache)) {
sendWhatsAppMessage_(sender, '🔒 Uploads are locked. Send PIN followed by your PIN, then send the file again.');
return true;
}
const key = uploadStateKey_(sender);
const batchKey = 'UPLOAD_BATCH_' + sha256Hex_(cleanPhone_(sender)).slice(0, 32);
const parsed = parseUploadLabel_(caption);
const m = {id: media.id, mime: media.mime, filename: media.filename || '', side: uploadSide_(caption)};
let st = null, batch = null, appended = '', tooMany = false, directBatch = false, pendingText = null;
const lock = LockService.getScriptLock();
lock.waitLock(8000);
try {
try { st = JSON.parse(cache.get(key) || 'null'); } catch (caught_) { logCatch_('handleMediaUpload_', caught_); st = null; }
try { batch = JSON.parse(cache.get(batchKey) || 'null'); } catch (caught_) { logCatch_('handleMediaUpload_', caught_); batch = null; }
const fresh = !!st && Date.now() - Number(st.at || 0) <= 600000;
let fresh2 = fresh;
if (fresh && st.needMedia) { pendingText = {label: st.label, target: st.target}; st = null; fresh2 = false; }
const sameLabel = fresh2 && !!st.label && !!parsed.label && docNorm_(st.label) === docNorm_(parsed.label);
const inFlight = fresh2 && !st.needMedia && (st.needLabel || st.choices || st.rowNumber !== undefined || st.newRow || st.pendingStart);
if (inFlight && (!parsed.label || sameLabel) && !uploadIsAppend_(caption)) {
st.medias = st.medias || [];
if (!st.medias.some(function(x) { return x.id === m.id; })) {
if (st.medias.length >= UPLOAD_MAX_FILES_) tooMany = true; else st.medias.push(m);
}
st.at = Date.now();
cache.put(key, JSON.stringify(st), 600);
appended = st.needLabel ? 'label' : st.choices ? 'choice' : 'pin';
} else if (!fresh2 && !pendingText && batch && Date.now() - Number(batch.at || 0) <= 600000 && !uploadIsAppend_(caption) && (!parsed.label || docNorm_(parsed.label) === docNorm_(batch.label))) {
directBatch = true;
} else {
cache.put(key, JSON.stringify({pendingStart: true, label: parsed.label || (pendingText ? pendingText.label : ''), medias: [m], at: Date.now()}), 600);
}
} finally { lock.releaseLock(); }
if (tooMany) { sendWhatsAppMessage_(sender, 'I can take up to ' + UPLOAD_MAX_FILES_ + ' files at a time. The extra file was ignored.'); return true; }
if (appended) {
const n = (JSON.parse(cache.get(key) || '{}').medias || []).length;
sendWhatsAppMessage_(sender, '📎 Added (' + n + ' files so far). ' + (appended === 'pin' ? 'Send your PIN once and I will save them together.' : appended === 'label' ? 'Tell me what they are, e.g. “Asha car RC”.' : 'Please pick a number from the list above.'));
return true;
}
if (directBatch) {
return performUploadFromState_(sender, {rowNumber: batch.rowNumber, fp: batch.fp, display: batch.display, label: batch.label, medias: [m], append: true, noPin: true}, ss);
}
let label = parsed.label, target = parsed.target;
if (pendingText) { label = label || pendingText.label; target = parsed.target ? target : pendingText.target; }
if (!label) {
const s2 = {needLabel: true, medias: [m], at: Date.now()};
mergeUploadMedias_(sender, s2);
cache.put(key, JSON.stringify(s2), 600);
sendWhatsAppMessage_(sender, '📎 Got the file. What is it? Reply with a short name, e.g. “ICICI debit card” or “Asha passport” (or CANCEL). You can send front and back together.');
return true;
}
return resolveUploadTarget_(sender, label, target, [m], ss, {append: uploadIsAppend_(caption)});
}

/** Finds the vault row for a label (or asks / creates), then asks for the fresh PIN. */
function resolveUploadTarget_(sender, label, targetText, medias, ss, opts) {
const cache = CacheService.getScriptCache();
const key = uploadStateKey_(sender);
let rows;
try { rows = vaultRowsForUpload_(ss); }
catch (err) { appendWebhookLog_('UPLOAD_VAULT_READ_ERROR', 'Could not read PASSWORD_VAULT for upload', '', sender, '', err); sendWhatsAppMessage_(sender, 'I could not read the PASSWORD_VAULT sheet, so nothing was uploaded.'); return true; }
const persons = rows.map(function(r) { return r.person; }).filter(Boolean);
let person = inferVaultPersonFromAliases_(ss, targetText) || '';
if (!person) { const norm = docNorm_(targetText); const f = persons.filter(function(p, i) { return persons.indexOf(p) === i && docHasWord_(norm, docNorm_(p)); }); if (f.length === 1) person = f[0]; }
if (!person) person = inferVaultCriteriaFromText_(targetText).person || '';
const req = documentRequestFromText_(targetText, person, persons);
let matches = req.types.length || req.content.length ? matchDocumentRows_(rows, req) : [];
// A specific descriptor ("cheque book", "microwave warranty") must really be in the record; otherwise this is a new document, never a replacement of another one.
if (req.content.length) matches = matches.filter(function(r) { return req.content.every(function(w) { return docHasWord_(r.hay, w); }); });
const state = {label: label, medias: medias.slice(0, UPLOAD_MAX_FILES_), at: Date.now(), append: !!(opts && opts.append)};
if (matches.length > 1) {
const shown = matches.slice(0, 8);
state.choices = shown.map(function(r) { return {rowNumber: r.rowNumber, fp: uploadFingerprint_(r)}; });
state.newRow = newVaultRowFromLabel_(label, person, req);
mergeUploadMedias_(sender, state);
cache.put(key, JSON.stringify(state), 600);
sendWhatsAppMessage_(sender, ('That could be ' + matches.length + ' records:\n' + shown.map(function(r, i) { return (i + 1) + '. ' + documentLabel_(r) + (r.link ? ' (has a file)' : ''); }).join('\n') + '\n\nReply with a number, NEW to create a new record, or CANCEL.').slice(0, 3500));
return true;
}
if (matches.length === 1) {
state.rowNumber = matches[0].rowNumber;
state.fp = uploadFingerprint_(matches[0]);
state.replace = !!matches[0].link;
state.display = documentLabel_(matches[0]);
} else {
state.newRow = newVaultRowFromLabel_(label, person, req);
state.display = uploadDisplayName_(state.newRow);
}
return requestUploadPin_(sender, state);
}

function requestUploadPin_(sender, state) {
const cache = CacheService.getScriptCache();
const key = uploadStateKey_(sender);
state.at = Date.now();
delete state.choices;
delete state.pendingStart;
mergeUploadMedias_(sender, state);
cache.put(key, JSON.stringify(state), 600);
if (consumeFreshVaultPin_(sender)) return performUploadFromState_(sender, state, spreadsheet_());
cache.put('VAULT_PIN_PENDING_' + sha256Hex_(cleanPhone_(sender)).slice(0, 32), JSON.stringify({upload: true, at: Date.now()}), 600);
const n = (state.medias || []).length;
const action = state.rowNumber ? (state.append ? 'add the file' + (n > 1 ? 's' : '') + ' to' : state.replace ? 'replace the file' + (n > 1 ? 's' : '') + ' on' : 'attach the file' + (n > 1 ? 's' : '') + ' to') : 'create a new record for';
sendWhatsAppMessage_(sender, '🔒 To ' + action + ' “' + String(state.display || state.label).slice(0, 100) + '”' + (n > 1 ? ' (' + n + ' files)' : '') + ', send PIN followed by your PIN. I will save ' + (n > 1 ? 'them' : 'it') + ' right after verification (valid for 10 minutes). ' + (n > 1 ? 'Send more files now if you have them.' : 'Is there a back side or another page? Send it now, before the PIN.'));
securityEvent_('VAULT_FRESH_PIN_REQUIRED', 'Document upload paused pending fresh PIN verification', sender, false);
return true;
}

/** Called after PIN verification. */
function resumeUploadAfterPin_(sender, ss) {
const cache = CacheService.getScriptCache();
const key = uploadStateKey_(sender);
let st = null;
try { st = JSON.parse(cache.get(key) || 'null'); } catch (caught_) { logCatch_('resumeUploadAfterPin_', caught_);}
if (!st || !(st.medias && st.medias.length) || Date.now() - Number(st.at || 0) > 600000) { sendWhatsAppMessage_(sender, 'Your pending upload expired. Please send the file again.'); return; }
if (!consumeFreshVaultPin_(sender)) { sendWhatsAppMessage_(sender, 'The PIN approval was already used. Please send the file again.'); return; }
performUploadFromState_(sender, st, ss);
}

/** Pending-upload replies: a name for the file, a number from the list, NEW, or CANCEL. Returns true when consumed. */
function handleUploadReply_(sender, text, ss) {
const cache = CacheService.getScriptCache();
const key = uploadStateKey_(sender);
let st = null;
try { st = JSON.parse(cache.get(key) || 'null'); } catch (caught_) { logCatch_('handleUploadReply_', caught_); st = null; }
if (!st || Date.now() - Number(st.at || 0) > 600000) return false;
const t = String(text || '').trim();
if (/^(PIN\s|LOGOUT\s*$)/i.test(t)) return false;
if (/^(cancel|stop|never mind)\W*$/i.test(t)) { cache.remove(key); cache.remove('VAULT_PIN_PENDING_' + sha256Hex_(cleanPhone_(sender)).slice(0, 32)); sendWhatsAppMessage_(sender, 'Cancelled. Nothing was uploaded.'); return true; }
if (st.needLabel && !/^(PIN|LOGOUT|HELP|EDIT|DELETE)\b/i.test(t) && t.length <= 80 && !/\d{4,}/.test(t)) {
const p = parseUploadLabel_(t);
if (!p.label) { sendWhatsAppMessage_(sender, 'Please reply with a short name such as “ICICI debit card”, or CANCEL.'); return true; }
cache.remove(key);
return resolveUploadTarget_(sender, p.label, p.target, st.medias || [], ss, {append: uploadIsAppend_(t)});
}
if (st.choices && st.choices.length) {
let pick = null;
if (/^new$/i.test(t)) pick = 'NEW';
else if (/^\d{1,2}$/.test(t) && Number(t) >= 1 && Number(t) <= st.choices.length) pick = st.choices[Number(t) - 1];
if (!pick) { sendWhatsAppMessage_(sender, 'Please reply with a number from the list, NEW, or CANCEL.'); return true; }
if (pick === 'NEW') { delete st.choices; st.display = uploadDisplayName_(st.newRow); }
else { st.rowNumber = pick.rowNumber; st.fp = pick.fp; delete st.newRow; delete st.choices; st.display = st.label; try { const r = vaultRowsForUpload_(ss).filter(function(x) { return x.rowNumber === pick.rowNumber; })[0]; if (r) { st.display = documentLabel_(r); st.replace = !!r.link; } } catch (caught_) { logCatch_('handleUploadReply_', caught_);} }
return requestUploadPin_(sender, st);
}
return false;
}

function handleUploadTextCommand_(sender, text, ss) {
if (!isUploadStart_(text)) return false;
const cache = CacheService.getScriptCache();
if (!isAuthenticatedSender_(sender, cache)) { sendWhatsAppMessage_(sender, '🔒 Uploads are locked. Send PIN followed by your PIN first.'); return true; }
const p = parseUploadLabel_(text);
if (!p.label) { sendWhatsAppMessage_(sender, 'Say what you are uploading, e.g. “Upload ICICI debit card”, then send the picture or PDF.'); return true; }
cache.put(uploadStateKey_(sender), JSON.stringify({needMedia: true, label: p.label, target: p.target, at: Date.now()}), 600);
sendWhatsAppMessage_(sender, '📤 Ready for “' + p.label.slice(0, 80) + '”.\nPlease send the FRONT and then the BACK (two pictures, one after the other), or one PDF with all the pages, within 10 minutes. If it has only one side, just send that side.\n⚠️ Pictures of cards show full numbers: keep the Drive folder private.');
return true;
}

function uploadFolder_(person) {
const fixed = String(prop_('DOC_UPLOAD_FOLDER_ID', false) || '').trim();
const child = function(parent, name) { const it = parent.getFoldersByName(name); return it.hasNext() ? it.next() : parent.createFolder(name); };
const root = fixed ? DriveApp.getFolderById(fixed) : child(DriveApp.getRootFolder(), 'Family Vault Documents');
const safe = String(person || 'Family').replace(/[^A-Za-z0-9 ._-]+/g, ' ').trim().slice(0, 40) || 'Family';
return child(root, safe);
}

/** Downloads a WhatsApp media item (two GETs). Returns {blob, mime, size}. */
function downloadWhatsAppMedia_(mediaId) {
const token = prop_('WHATSAPP_ACCESS_TOKEN', true);
const ver = prop_('META_GRAPH_VERSION', false) || 'v23.0';
const meta = UrlFetchApp.fetch('https://graph.facebook.com/' + ver + '/' + encodeURIComponent(mediaId), {method: 'get', headers: {Authorization: 'Bearer ' + token}, muteHttpExceptions: true});
if (meta.getResponseCode() < 200 || meta.getResponseCode() >= 300) throw new Error('Media lookup failed HTTP ' + meta.getResponseCode());
const info = JSON.parse(meta.getContentText() || '{}');
if (!info.url) throw new Error('Media lookup returned no URL');
const maxMb = Number(prop_('DOC_MAX_MB', false)) || 20;
if (Number(info.file_size) > maxMb * 1048576) throw new Error('FILE_TOO_LARGE');
const res = UrlFetchApp.fetch(info.url, {method: 'get', headers: {Authorization: 'Bearer ' + token}, muteHttpExceptions: true});
if (res.getResponseCode() < 200 || res.getResponseCode() >= 300) throw new Error('Media download failed HTTP ' + res.getResponseCode());
const blob = res.getBlob();
return {blob: blob, mime: String(info.mime_type || blob.getContentType() || ''), size: Number(info.file_size) || 0};
}

/** Does the Drive part for ALL files, links the sheet row, confirms. Never throws to the caller. */
function performUploadFromState_(sender, st, ss) {
const cache = CacheService.getScriptCache();
cache.remove(uploadStateKey_(sender));
cache.remove('VAULT_PIN_PENDING_' + sha256Hex_(cleanPhone_(sender)).slice(0, 32));
const medias = (st.medias || (st.media ? [st.media] : [])).slice(0, UPLOAD_MAX_FILES_);
const label = String(st.display || st.label || 'Document');
const n = medias.length;
if (isDebugToSheet_()) {
sendWhatsAppMessage_(sender, '📤 [debug] Would save ' + n + ' file(s) to Drive and ' + (st.rowNumber ? 'link them to “' + label + '”' : 'create the vault record “' + label + '”') + '. Drive was not touched.');
return true;
}
let lock = null;
let outcome = null;
try {
const downloads = [];
let skipped = 0;
medias.forEach(function(m) {
const dl = downloadWhatsAppMedia_(m.id);
if (!uploadMimeOk_(dl.mime)) { skipped++; return; }
downloads.push({dl: dl, side: m.side || ''});
});
if (!downloads.length) { sendWhatsAppMessage_(sender, 'That file type is not supported (JPEG, PNG, PDF, Word or Excel only). Nothing was saved.'); return true; }
const sh = getVaultSheet_(ss);
if (!sh) throw new Error('PASSWORD_VAULT not found');
let col = getVaultColumnMap_(sh);
if (col.DocumentLink === undefined) { sh.getRange(1, sh.getLastColumn() + 1).setValue('DocumentLink'); col = getVaultColumnMap_(sh); }
lock = LockService.getScriptLock();
lock.waitLock(10000);
let rowNumber = st.rowNumber || 0;
let person = '';
let oldLink = '';
if (rowNumber) {
const cur = vaultRowsForUpload_(ss).filter(function(r) { return r.rowNumber === rowNumber; })[0];
if (!cur || uploadFingerprint_(cur) !== st.fp) { sendWhatsAppMessage_(sender, 'The vault sheet changed while this was pending, so nothing was saved. Please send the file again.'); return true; }
person = cur.person; oldLink = cur.link;
} else person = st.newRow.person;
const oldLinks = splitDocLinks_(oldLink);
const dateText = Utilities.formatDate(now_(), IST_TZ_, 'yyyy-MM-dd');
const folder = uploadFolder_(person);
const names = [];
const links = [];
downloads.forEach(function(d, i) {
const suffix = d.side ? ' ' + d.side : (downloads.length > 1 || st.append ? ' ' + (st.append ? oldLinks.length + i + 1 : i + 1) : '');
const name = safeDocFilename_(label.replace(/ · /g, ' ') + suffix + ' ' + dateText, d.dl.mime);
const file = folder.createFile(d.dl.blob.setName(name));
names.push(name);
links.push(file.getUrl());
});
let oldNote = '';
if (oldLinks.length && !st.append) {
let renamed = 0;
oldLinks.forEach(function(l) {
try { const ref = extractDriveFileId_(l); if (ref.kind === 'file') { const of = DriveApp.getFileById(ref.id); of.setName(String(of.getName()).replace(/ \(old\)$/, '') + ' (old)'); renamed++; } }
catch (oldErr) { appendWebhookLog_('UPLOAD_OLD_FILE_RENAME_FAILED', 'Could not rename the previous file', '', sender, '', oldErr); }
});
oldNote = renamed ? '\nThe previous ' + (renamed > 1 ? 'files were' : 'file was') + ' kept in Drive marked “(old)”.' : '\nThe previous file was kept in Drive (could not mark it “(old)”).';
}
const cellValue = (st.append ? oldLinks.concat(links) : links).join('\n');
if (rowNumber) {
sh.getRange(rowNumber, col.DocumentLink + 1).setValue(cellValue);
} else {
const width = sh.getLastColumn();
const row = new Array(width).fill('');
const put = function(k, v) { if (col[k] !== undefined) row[col[k]] = v; };
put('RecordID', 'DOC-' + dateText.replace(/-/g, '') + '-' + Utilities.getUuid().slice(0, 4).toUpperCase());
put('RecordCategory', 'OTHER');
put('RecordDetails', st.newRow.details);
put('Person', st.newRow.person);
put('Provider', sanitizeSheetText_(st.newRow.provider));
put('RecordValue', 'See document');
put('Encrypted', 'No');
put('Status', 'Active');
put('DocumentLink', cellValue);
sh.appendRow(row);
rowNumber = sh.getLastRow();
st.fp = uploadFingerprint_({person: st.newRow.person, provider: st.newRow.provider, details: st.newRow.details});
}
outcome = {rowNumber: rowNumber, names: names, links: links, oldNote: oldNote, isNew: !st.rowNumber, skipped: skipped, total: (st.append ? oldLinks.length : 0) + links.length};
} catch (err) {
appendWebhookLog_('UPLOAD_FAILED', 'WhatsApp document upload failed', 'row=' + (st.rowNumber || 'new'), sender, '', err);
const msg = String(err && err.message || err);
sendWhatsAppMessage_(sender, msg === 'FILE_TOO_LARGE' ? 'A file is too large (limit ' + (Number(prop_('DOC_MAX_MB', false)) || 20) + ' MB). Nothing was linked.' : '⚠️ I could not save the file(s). ' + (/DriveApp|Drive|permission|authori/i.test(msg) ? 'Drive access is not authorised: run authorizeDriveAccess in the editor and deploy a new version. ' : '') + 'Nothing was linked; please try again.');
alertOwnerFailure_('UPLOAD_FAILED', msg.slice(0, 150));
return true;
} finally {
if (lock) { try { lock.releaseLock(); } catch (_) {} }
}
// Lock released: logging, batch window and the confirmation.
cache.put('UPLOAD_BATCH_' + sha256Hex_(cleanPhone_(sender)).slice(0, 32), JSON.stringify({rowNumber: outcome.rowNumber, fp: st.fp, display: label, label: st.label || label, at: Date.now()}), 600);
securityEvent_('VAULT_DOCUMENT_UPLOADED', 'Document upload to Drive for: ' + label.slice(0, 120) + ' (' + outcome.names.length + ' file(s), ' + (outcome.isNew ? 'new record' : 'row ' + outcome.rowNumber) + ')', sender, false);
sendWhatsAppMessage_(sender, '✅ Saved ' + (outcome.names.length > 1 ? outcome.names.length + ' files' : 'to Drive') + ' and linked: ' + label + (outcome.names.length > 1 || st.append ? '\n' + outcome.names.map(function(x) { return '• ' + x; }).join('\n') : '\nFile: ' + outcome.names[0]) + (outcome.isNew ? '\n🆕 A new record was added to PASSWORD_VAULT (check Person and Provider).' : '') + outcome.oldNote + (outcome.skipped ? '\n' + outcome.skipped + ' file(s) were skipped (type not supported).' : '') + '\n\nMore pages? Send them in the next 10 minutes and I will add them. Later, start with “Add …” (e.g. “Add Asha car RC back”).\n⚠️ Delete the pictures from your chat if the phone is shared.');
return true;
}


function testUploadAndAck_() {
assertEq_('label 1', parseUploadLabel_('upload icici debit card picture to icici debit card number').label, 'icici debit card');
assertEq_('label 2', parseUploadLabel_('ICICI debit card').label, 'ICICI debit card');
assertEq_('label 3', parseUploadLabel_('Asha passport').label, 'Asha passport');
assertEq_('label empty', parseUploadLabel_('upload photo').label, '');
assertEq_('start', isUploadStart_('Upload ICICI debit card') && isUploadStart_('save passport photo'), true);
assertEq_('start digits refused', isUploadStart_('upload card 4111111111111111'), false);
assertEq_('start not expense', isUploadStart_('Uploaded fee 200'), false);
assertEq_('mime', uploadMimeOk_('image/jpeg') && uploadMimeOk_('application/pdf') && !uploadMimeOk_('image/webp'), true);
const nr = newVaultRowFromLabel_('icici debit card', 'Asha', {types: [], content: ['icici']});
assertEq_('new row', JSON.stringify(nr), JSON.stringify({person: 'Asha', provider: 'Icici', details: 'ICICI_DEBIT_CARD'}));
return true;
}


function testDateRangePhrases_() {
const t = '2026-11-04';
const per = function(q) { const p = expenseQueryPeriod_(q, t); return p.start + '..' + p.end; };
assertEq_('r1', per('Expenses summary from 1 Nov 2025 to 31 Oct 2026 full 12 months'), '2025-11-01..2026-10-31');
assertEq_('r2', per("What's my recurring expenses in the period 1 Nov 2025 to 31 Oct 2026"), '2025-11-01..2026-10-31');
assertEq_('r3', per("What's my recurring expenses in 1  Nov 2025 to 31 Oct 2026"), '2025-11-01..2026-10-31');
assertEq_('r4', per('spend between nov 2025 and oct 2026'), '2025-11-01..2026-10-31');
assertEq_('r5', per('expenses from 01/11/2025 till 31/10/2026'), '2025-11-01..2026-10-31');
assertEq_('r6', per('expenses 1st November 2025 - 31st October 2026'), '2025-11-01..2026-10-31');
assertEq_('r7', per('expenses from 2025-11-01 to 2026-10-31'), '2025-11-01..2026-10-31');
assertEq_('r8', per('expenses nov 1, 2025 to oct 31, 2026'), '2025-11-01..2026-10-31');
assertEq_('single month unchanged', per('expenses in november'), '2026-11-01..2026-11-30');
assertEq_('backwards range ignored', parseDateRangeFromText_('31 oct 2026 to 1 nov 2025'), null);
return true;
}

/* ========================================================================== */
/* NOTES — "SAVE <text>" keeps a note as a PASSWORD_VAULT row (category NOTE).   */
/*   Saving needs no PIN. Reading needs a fresh PIN, like every vault lookup.    */
/*   SAVE 12345 locker key code     NOTE: wifi router reset code is 4421        */
/*   A message saying "... for backup" is saved automatically as a note.         */
/*   NOTES  |  NOTES locker  |  DELETE NOTE 7                                    */
/* ========================================================================== */

const NOTE_MAX_ = 500;

/** Pure: {body, auto} for a note to save, {empty:true} for a bare SAVE, or null. */
function parseNoteSave_(text) {
const t = String(text || '');
if (isUploadStart_(t)) return null;
if (/^\s*remember\s+to\b/i.test(t) && reminderFindDate_(t, todayIst_())) return null; // "Remember to pay tax on 15 Mar" is a reminder
let m = t.match(/^\s*(?:save|remember)\b[\s:,\-]*(?:(?:this|that|a note|note)\b[\s:,\-]*)?([\s\S]+)$/i);
if (!m) m = t.match(/^\s*note\s*(?::|\s+(?:this|that)\b)[\s:,\-]*([\s\S]+)$/i);
if (!m) m = t.match(/^\s*keep\s+(?:a\s+note|note|this)\b[\s:,\-]*([\s\S]+)$/i);
if (m && m[1].trim()) return {body: m[1].trim().slice(0, NOTE_MAX_), auto: false};
if (/^\s*(?:save|note|remember)\s*[:.!]*\s*$/i.test(t)) return {empty: true};
if (/\b(?:for|as)\s+(?:a\s+)?back-?up\b/i.test(t) && !/^\s*(?:what|how|why|where|can|should|is|do)\b/i.test(t) && !/^\s*(?:notes?|delete|edit|remind)\b/i.test(t) && t.length <= NOTE_MAX_) return {body: t.trim(), auto: true};
return null;
}

function notesRows_(ss) {
const sh = getVaultSheet_(ss);
if (!sh || sh.getLastRow() < 2) return [];
const col = getVaultColumnMap_(sh);
const rows = sh.getRange(2, 1, sh.getLastRow() - 1, sh.getLastColumn()).getDisplayValues();
const out = [];
rows.forEach(function(r, i) {
if (normalizeVaultText_(r[col.RecordCategory]) !== 'note') return;
if (normalizeVaultText_(r[col.Status]) !== 'active') return;
const idm = String(r[col.RecordID] || '').match(/(\d+)\s*$/);
const dm = String(r[col.AccountLabel] || '').match(/(\d{4}-\d{2}-\d{2})/);
out.push({rowNumber: i + 2, id: String(r[col.RecordID] || '').trim(), num: idm ? Number(idm[1]) : 0, person: String(r[col.Person] || '').trim(), date: dm ? dm[1] : '', value: String(r[col.RecordValue] || '')});
});
return out;
}

/** Saves a note without any PIN. Returns true when the message was a note command. */
function handleNoteSaveCommand_(sender, text, ss) {
const p = parseNoteSave_(text);
if (!p) return false;
if (p.body && /\botp\b|one[- ]time\s+(?:password|code)/i.test(p.body)) { sendWhatsAppMessage_(sender, 'I did not save that: one-time passwords expire in minutes, so there is nothing worth keeping. Nothing was stored.'); return true; }
const cache = CacheService.getScriptCache();
if (!isAuthenticatedSender_(sender, cache)) {
sendWhatsAppMessage_(sender, '🔒 Notes are locked for this phone. Send PIN followed by your PIN first.');
return true;
}
if (p.empty) {
sendWhatsAppMessage_(sender, 'Tell me what to remember, e.g. “Remember locker key is in the red box” or “Save 12345 for backup”. Read them back with NOTES (PIN needed).');
return true;
}
const lock = LockService.getScriptLock();
lock.waitLock(10000);
let num = 0;
try {
const sh = getVaultSheet_(ss);
if (!sh) throw new Error('PASSWORD_VAULT not found');
const col = getVaultColumnMap_(sh);
num = notesRows_(ss).reduce(function(m, r) { return Math.max(m, r.num); }, 0) + 1;
const members = familyMembers_(ss);
const person = memberNameForPhone_(members, sender) || 'Family';
const row = new Array(sh.getLastColumn()).fill('');
const put = function(k, v) { if (col[k] !== undefined) row[col[k]] = v; };
put('RecordID', 'NOTE-' + num);
put('RecordCategory', 'NOTE');
put('RecordDetails', 'NOTE');
put('Person', person);
put('Provider', 'Note');
put('AccountLabel', 'Saved ' + todayIst_());
put('RecordValue', sanitizeSheetText_(p.body));
put('Encrypted', 'No');
put('Unit', 'TEXT');
put('Relationship', 'STANDALONE');
put('Status', 'Active');
sh.appendRow(row);
try { sh.getRange(sh.getLastRow(), col.RecordValue + 1).setNumberFormat('@').setValue(sanitizeSheetText_(p.body)); } catch (caught_) { logCatch_('handleNoteSaveCommand_', caught_);}
} finally {
lock.releaseLock();
}
securityEvent_('NOTE_SAVED', 'Note N' + num + ' saved by ' + logPhone_(sender) + (p.auto ? ' (auto, backup wording)' : ''), sender, false);
const credWarn = /\b(password|passwd|pwd|passcode|pin|cvv|secret|api key|token|recovery code|backup code|security answer)\b/i.test(p.body) ? '\n⚠️ This looks like a password or PIN. Notes are stored as plain text. To keep it encrypted, ask me how to add it to the vault, or delete it with DELETE NOTE ' + num + '.' : '';
sendWhatsAppMessage_(sender, '📝 Saved as note N' + num + (p.auto ? ' (you said it was for backup)' : '') + '. It is stored in the vault and is not repeated here.\nRead notes with NOTES (PIN needed), remove with DELETE NOTE ' + num + '.' + credWarn);
return true;
}

/** NOTES, NOTES <words>, DELETE NOTE n. Reading needs a fresh PIN. Returns true when handled. */
function handleNotesCommand_(sender, text, ss) {
const t = String(text || '');
const del = t.match(/^\s*(?:delete|remove)\s+note\s+N?-?(\d+)\s*[.!]*\s*$/i);
const delBare = /^\s*(?:delete|remove)\s+(?:a\s+|the\s+|my\s+)?notes?\s*[.!]*\s*$/i.test(t);
const list = (/^\s*(?:(?:show|list|my|our|all)\s+)*notes?\s*[?.!]*\s*$/i.test(t) && !/^\s*note\s*$/i.test(t)) || /^\s*what\s+(?:did|do|have)\s+(?:i|we)\s+(?:save|saved|noted|remembered)\s*[?.!]*\s*$/i.test(t);
const searchTerm = notesSearchTerm_(t);
const search = searchTerm ? [t, searchTerm] : null;
if (!del && !delBare && !list && !search) return false;
const cache = CacheService.getScriptCache();
if (!isAuthenticatedSender_(sender, cache)) {
sendWhatsAppMessage_(sender, '🔒 Notes are locked. Send PIN followed by your PIN first.');
return true;
}
if (delBare) { sendWhatsAppMessage_(sender, 'Which note? Send NOTES to see their numbers (they start with N), then DELETE NOTE <number>, e.g. DELETE NOTE 7.'); return true; }
if (del) {
const id = 'NOTE-' + del[1];
const row = notesRows_(ss).filter(function(r) { return r.id.toUpperCase() === id; })[0];
if (!row) { sendWhatsAppMessage_(sender, 'I could not find note N' + del[1] + '. Send NOTES to see them.'); return true; }
const sh = getVaultSheet_(ss);
sh.getRange(row.rowNumber, getVaultColumnMap_(sh).Status + 1).setValue('Deleted');
securityEvent_('NOTE_DELETED', 'Note N' + del[1] + ' deleted by ' + logPhone_(sender), sender, false);
sendWhatsAppMessage_(sender, '🗑️ Note N' + del[1] + ' deleted (kept in the sheet with Status = Deleted).');
return true;
}
const senderHash = sha256Hex_(cleanPhone_(sender)).slice(0, 32);
if (!consumeFreshVaultPin_(sender)) {
cache.put('VAULT_PIN_PENDING_' + senderHash, JSON.stringify({notes: t.slice(0, 200), at: Date.now()}), 600);
sendWhatsAppMessage_(sender, '🔒 To read notes, send PIN followed by your PIN. I will show them right after verification.');
securityEvent_('VAULT_FRESH_PIN_REQUIRED', 'Notes request paused pending fresh PIN verification', sender, false);
return true;
}
cache.remove('VAULT_PIN_PENDING_' + senderHash);
let rows = notesRows_(ss);
const words = search ? docNorm_(search[1]).split(' ').filter(function(w) { return w.length >= 2 && DOC_STOP_.indexOf(w) < 0; }) : [];
if (words.length) rows = rows.filter(function(r) { const hay = docNorm_(r.value + ' ' + r.person); return words.every(function(w) { return docHasWord_(hay, w); }); });
rows.sort(function(a, b) { return b.num - a.num; });
if (!rows.length) { sendWhatsAppMessage_(sender, words.length ? 'No notes match “' + words.join(' ') + '”. Send NOTES to see all of them.' : 'No notes saved yet. Send SAVE followed by what you want to keep.'); return true; }
const shown = rows.slice(0, 10);
let out = '📝 Notes (' + rows.length + (rows.length > shown.length ? ', newest 10' : '') + '):\n' + shown.map(function(r) { return 'N' + r.num + ' · ' + (r.date ? formatExpenseDateForMessage_(r.date) : '') + ' · ' + r.person + '\n' + r.value.slice(0, 300); }).join('\n\n');
out += '\n\nDELETE NOTE <number> removes one.';
securityEvent_('NOTES_READ', 'Notes read by ' + logPhone_(sender) + ' (' + shown.length + ' shown)', sender, false);
sendWhatsAppMessage_(sender, out.slice(0, 3500));
return true;
}

/* ========================================================================== */
/* VAULT WORD-MATCH FALLBACK — any new vault row works without a code change.     */
/*   "Bank locker number" finds the row whose Provider / RecordDetails /         */
/*   AccountLabel contain those words. Runs only after the built-in rules.        */
/* ========================================================================== */

const VAULT_STANDARD_CATEGORIES_ = ['PASSWORD', 'RECOVERY_CODE', 'POLICY_NUMBER', 'COVERAGE_AMOUNT', 'RENEWAL_DATE'];
const VAULT_STANDARD_DETAILS_ = ['BANK_ACCOUNT', 'BANK', 'GMAIL', 'LOGIN', 'AADHAAR', 'PAN', 'HEALTH_INSURANCE', 'TERM_INSURANCE', 'CAR_INSURANCE', 'INSURANCE_HELPLINE', 'CARD_PIN', 'CARD_GRID', 'CARD_NUMBER', 'PHONE_PIN', 'PF_ACCOUNT', 'PF', 'GMAIL_ID'];
const VAULT_GENERIC_WORDS_ = ['number', 'numbers', 'details', 'detail', 'code', 'bank', 'account', 'card', 'policy', 'insurance', 'what', 'whats', 'tell', 'find', 'where', 'which', 'show', 'give', 'key', 'info', 'information', 'record', 'records', 'saved', 'stored', 'have', 'does', 'was', 'our', 'mine'];

/** Pure: rows [{person, provider, details, category, accountLabel, hay}] -> {rows, words} or null. */
function vaultWordMatch_(text, rows, relaxCue) {
const raw = String(text || '');
if (/\d/.test(raw) || raw.length > 90) return null;
const t = docNorm_(raw);
if (!t || t.split(' ').length > 9) return null;
if (!relaxCue && !/\b(number|no|details?|code|key|what|whats|show|give|tell|send|find|where|which|info|information)\b/.test(t) && !/\?\s*$/.test(raw)) return null;
if (/\b(spent|spend|expenses?|summary|total|how much|compare|budget|report|average|remind|reminders?|documents?|copy|photo|picture|upload|edit|delete|notes?|help|hello|hi|thanks|thank)\b/.test(t)) return null;
const people = {};
rows.forEach(function(r) { docNorm_(r.person).split(' ').forEach(function(w) { if (w) people[w] = true; }); });
const words = t.split(' ').filter(function(w) { return w.length >= 3 && DOC_STOP_.indexOf(w) < 0 && UPLOAD_NOISE_.indexOf(w) < 0 && ['send', 'show', 'give', 'tell', 'what', 'whats', 'where', 'which', 'find'].indexOf(w) < 0; });
const specific = words.filter(function(w) { return VAULT_GENERIC_WORDS_.indexOf(w) < 0 && !people[w]; });
if (!specific.length) return null;
const cand = rows.filter(function(r) {
if (normalizeVaultText_(r.category) === 'note') return false;
// Rows of the standard kinds keep their existing lookup path (rules, then AI); this fallback is only for new kinds of rows.
if (VAULT_STANDARD_CATEGORIES_.indexOf(String(r.category || '').trim().toUpperCase()) >= 0) return false;
if (VAULT_STANDARD_DETAILS_.indexOf(String(r.details || '').trim().toUpperCase().replace(/[\s-]+/g, '_')) >= 0) return false;
return specific.every(function(w) { return docHasWord_(r.hay, w); }) && words.filter(function(w) { return people[w]; }).every(function(w) { return docHasWord_(r.hay, w); });
});
return cand.length ? {rows: cand, words: specific} : null;
}

/** Runs the fallback. Returns true when it handled the message. */
function handleVaultWordFallback_(sender, text, ss, relaxCue) {
let rows;
try { rows = vaultRowsForUpload_(ss); } catch (caught_) { logCatch_('handleVaultWordFallback_', caught_); return false; }
const hit = vaultWordMatch_(text, rows, relaxCue);
if (!hit) return false;
const cache = CacheService.getScriptCache();
if (!isAuthenticatedSender_(sender, cache)) {
sendWhatsAppMessage_(sender, '🔒 Private family-record lookups are locked. Send PIN followed by your PIN.');
return true;
}
if (hit.rows.length > 1) { vaultPickFromRows_(sender, hit.rows, 'That matches ' + hit.rows.length + ' records.', false); return true; }
const r = hit.rows[0];
appendWebhookLog_('VAULT_WORD_MATCH_ROUTED', 'Vault lookup routed by matching words against row metadata', 'row=' + r.rowNumber, sender, '', null);
handleVaultLookup_(sender, {recordCategory: 'ANY', recordDetails: r.details || null, provider: r.provider || null, person: r.person || null, accountLabel: r.accountLabel || null, familyWide: false}, ss);
return true;
}

function testNotesAndWordMatch_() {
assertEq_('save', JSON.stringify(parseNoteSave_('SAVE 12345 locker key')), JSON.stringify({body: '12345 locker key', auto: false}));
assertEq_('save this', parseNoteSave_('save this: wifi 4421').body, 'wifi 4421');
assertEq_('note colon', parseNoteSave_('Note: router reset 99').body, 'router reset 99');
assertEq_('backup auto', parseNoteSave_('12345 sending you for backup').auto, true);
assertEq_('bare save', parseNoteSave_('save').empty, true);
assertEq_('upload not a note', parseNoteSave_('save passport photo'), null);
assertEq_('savings not a note', parseNoteSave_('Savings 500'), null);
assertEq_('question about backup not a note', parseNoteSave_('how do I take a backup'), null);
assertEq_('plain expense', parseNoteSave_('Groceries 450'), null);
const mk = function(person, provider, details, category, label) { return {person: person, provider: provider, details: details, category: category, accountLabel: label, hay: docNorm_([person, provider, details, category, label].join(' '))}; };
const rows = [mk('Family', 'Karnataka Bank', 'BANK_LOCKER', 'OTHER', 'Locker Number'), mk('Asha', 'ICICI', 'BANK_ACCOUNT', 'NUMBER', 'Savings'), mk('Asha', 'Govt', 'AADHAAR', 'NUMBER', ''), mk('Family', 'Note', 'NOTE', 'NOTE', 'Saved 2026-11-04')];
assertEq_('locker', vaultWordMatch_('Bank locker number', rows).rows.length, 1);
assertEq_('locker 2', vaultWordMatch_('what is my locker number?', rows).rows[0].provider, 'Karnataka Bank');
assertEq_('with provider', vaultWordMatch_('Karnataka Bank locker number', rows).rows.length, 1);
assertEq_('unknown provider not matched', vaultWordMatch_('SBI locker number', rows), null);
assertEq_('expense words excluded', vaultWordMatch_('locker expenses summary', rows), null);
assertEq_('digits excluded', vaultWordMatch_('locker 500', rows), null);
assertEq_('no cue', vaultWordMatch_('locker', rows), null);
assertEq_('standard rows keep the existing path', vaultWordMatch_('ICICI savings details', rows), null);
assertEq_('notes never matched', vaultWordMatch_('what is the note', rows), null);
return true;
}

