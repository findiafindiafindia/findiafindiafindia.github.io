/** Public GET: Meta webhook verification OR ESP32 LED endpoint. */
/* ===================== ESP32 FOTA (over-the-air code update) =====================
 * The device asks ?key=...&fota=manifest  -> "<sha256hex>|<bytes>"
 *                 ?key=...&fota=code      -> the exact Python source that was hashed
 *                 ?key=...&fota=chunk&off=N&len=N&sha=H -> base64 of one piece of it (v19.87, see FOTA_CHUNK_MAX_)
 * Source = a Drive file whose ID is in Script Property FOTA_FILE_ID (run setupFotaFile once).
 * To push an update: Drive -> right-click the file -> Manage versions -> Upload new version.
 * The device checks the hash itself, so a damaged download is never installed. */
const FOTA_MAX_BYTES_ = 120000;
const FOTA_MARKER_ = 'def check_for_update';
const FOTA_FOLDER_NAME_ = 'retirementwhatsapp'; // Drive folder for the device code (change the spelling here if you like)

function fotaFolder_() {
const it = DriveApp.getFoldersByName(FOTA_FOLDER_NAME_);
return it.hasNext() ? it.next() : DriveApp.createFolder(FOTA_FOLDER_NAME_);
}

/**
* v19.85 PRECOMPILED UPDATES (.mpy). The ESP32 is short of RAM, so the board can now run a precompiled app.mpy (about half the
* memory of app.py). The Drive update file may therefore hold either kind; it is detected by CONTENT, not name:
*   text app.py  -> manifest "sha|bytes"        code = the text (as before; old devices keep working)
*   binary .mpy  -> manifest "sha|bytes|mpy"    code = BASE64 text of the file (Apps Script serves text); sha/bytes are of the RAW file
* An old text-only firmware ignores a 3-part manifest ("no update info"), so it can never install a file it cannot run.
* The .mpy must contain the name check_for_update (so a device cannot be updated into one that can no longer update).
*/
function fotaIsMpy_(bytes) {
return !!bytes && bytes.length > 4 && (bytes[0] & 0xff) === 77 && (bytes[1] & 0xff) >= 5 && (bytes[1] & 0xff) <= 7;
}

function fotaBytesContain_(bytes, ascii) {
const n = ascii.length;
outer: for (let i = 0; i + n <= bytes.length; i++) {
for (let j = 0; j < n; j++) { if ((bytes[i + j] & 0xff) !== ascii.charCodeAt(j)) continue outer; }
return true;
}
return false;
}

function fotaManifestLine_(sha, size, kind) {
return sha + '|' + size + (kind === 'mpy' ? '|mpy' : '');
}

/** v19.92: each chunk request is its own execution, so the .mpy (checked and hashed once) is kept in the script cache keyed by the Drive file's modified time and size; a changed file is never served from it. Only files that fit one cache entry (about 64 KB) are cached. */
const FOTA_CACHE_MAX_BYTES_ = 64000;
function fotaCacheKey_(id, stamp, size) { return 'FOTA_C_' + sha256Hex_(String(id) + '|' + String(stamp) + '|' + String(size)).slice(0, 40); }
function fotaLoad_() {
const id = String(prop_('FOTA_FILE_ID', false) || '').trim();
if (!id) throw new Error('FOTA_FILE_ID not set (run setupFotaFile)');
let ckey = '';
try {
const meta = DriveApp.getFileById(id);
const size0 = Number(meta.getSize()), stamp = meta.getLastUpdated().getTime();
if (size0 > 0 && size0 <= FOTA_CACHE_MAX_BYTES_) {
ckey = fotaCacheKey_(id, stamp, size0);
const hit = CacheService.getScriptCache().get(ckey);
if (hit) { const o = JSON.parse(hit); const bytes = Utilities.base64Decode(o.b64); if (bytes.length === o.size && bytes.length === size0) return {kind: 'mpy', b64: o.b64, size: o.size, sha: o.sha, bytes: bytes}; }
}
} catch (caught_) { logCatch_('fotaCacheRead', caught_); } // v19.93: a damaged entry falls through to the full read below, which then overwrites it (ckey stays set)
const f = fotaLoadUncached_(id);
if (ckey && f.kind === 'mpy') { try { CacheService.getScriptCache().put(ckey, JSON.stringify({b64: f.b64, size: f.size, sha: f.sha}), 21600); } catch (caught_) { logCatch_('fotaCacheWrite', caught_); } }
return f;
}

/**
* v19.93: RUN ONCE FROM THE EDITOR after pasting this version. Checks the FOTA cache against the REAL Drive file and the REAL script cache
* (the local tests cannot). It changes nothing except the cache entry for the current update file, which it leaves filled and valid.
* Prints PASS/FAIL per case. A failure here costs speed only, not correctness: the code falls back to the full read.
*/
function debugTestFotaCache() {
const out = [];
function t(label, ok, extra) { out.push((ok ? 'PASS ' : 'FAIL ') + label + (extra ? ' | ' + extra : '')); }
try {
const id = String(prop_('FOTA_FILE_ID', false) || '').trim();
if (!id) return 'FOTA_FILE_ID not set (run setupFotaFile first)';
const meta = DriveApp.getFileById(id), size0 = Number(meta.getSize()), stamp = meta.getLastUpdated().getTime();
const cache = CacheService.getScriptCache();
if (!(size0 > 0 && size0 <= FOTA_CACHE_MAX_BYTES_)) return 'The update file is ' + size0 + ' bytes; files over ' + FOTA_CACHE_MAX_BYTES_ + ' bytes are not cached by design (nothing to test).';
const key = fotaCacheKey_(id, stamp, size0);
cache.remove(key);
let t0 = Date.now();
const f1 = fotaLoad_(); const ms1 = Date.now() - t0;
t('1 first load fills the cache', !!cache.get(key), 'first load ' + ms1 + ' ms');
t('1b first load is a valid .mpy of the right size', f1.kind === 'mpy' && f1.size === size0 && f1.sha.length === 64, 'kind=' + f1.kind + ' size=' + f1.size);
t0 = Date.now();
const f2 = fotaLoad_(); const ms2 = Date.now() - t0;
t('2 second load gives identical bytes and sha', f2.sha === f1.sha && f2.size === f1.size && Utilities.base64Encode(f2.bytes) === Utilities.base64Encode(f1.bytes), 'second load ' + ms2 + ' ms (shorter is expected, not required)');
t('3 a re-saved Drive file (new modified time) would use a different key and miss', cache.get(fotaCacheKey_(id, stamp + 1, size0)) === null);
t('3b a different size would also miss', cache.get(fotaCacheKey_(id, stamp, size0 + 1)) === null);
const good12 = f1.sha.slice(0, 12);
const r1 = fotaChunkReply_(f2, {off: '0', len: '4096', sha: good12});
t('4 correct version is served', !!r1.plan && r1.text.length > 100);
t('4b stale version is refused', fotaChunkReply_(f2, {off: '0', len: '4096', sha: '0'.repeat(12)}).text === 'ERR:STALE');
t('4c malformed version is refused', fotaChunkReply_(f2, {off: '0', len: '4096', sha: 'zz'}).text === 'ERR:STALE');
t('4d out-of-range piece is refused', fotaChunkReply_(f2, {off: String(size0), len: '10', sha: good12}).text === 'ERR:RANGE');
cache.put(key, '{not json', 60);
const f3 = fotaLoad_();
t('5 garbage in the cache entry: still a correct answer', f3.sha === f1.sha && f3.size === f1.size);
t('5b ... and the bad entry is replaced by a good one', (function() { try { const o = JSON.parse(cache.get(key)); return o.sha === f1.sha; } catch (e) { return false; } })());
cache.put(key, JSON.stringify({b64: Utilities.base64Encode(f1.bytes.slice(0, 100)), size: size0, sha: f1.sha}), 60);
const f4 = fotaLoad_();
t('6 truncated bytes in the cache entry: still a correct answer', f4.sha === f1.sha && f4.bytes.length === size0);
cache.remove(key);
const f5 = fotaLoad_();
t('7 expired or missing entry: rebuilt, correct, and cached again', f5.sha === f1.sha && !!cache.get(key));
} catch (err) { out.push('FAIL unexpected error: ' + String(err && err.message || err)); }
const bad = out.filter(function(x) { return x.indexOf('FAIL') === 0; }).length;
const msg = (bad ? bad + ' FAILED' : 'ALL PASSED') + ' (' + out.length + ' lines)\n' + out.join('\n');
console.log(msg);
return msg;
}

/** The original full read of the update file: Drive read, .mpy / text checks (must contain the update routine), size limit and SHA-256. fotaLoad_ calls this on a cache miss. */
function fotaLoadUncached_(id) {
const blobAll = DriveApp.getFileById(id).getBlob();
const rawBytes = blobAll.getBytes();
if (fotaIsMpy_(rawBytes)) {
if (rawBytes.length > FOTA_MAX_BYTES_) throw new Error('FOTA file size out of range: ' + rawBytes.length);
if (!fotaBytesContain_(rawBytes, 'check_for_update')) throw new Error('FOTA file refused: the .mpy does not contain the update routine (would strand the device)');
const hexB = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, rawBytes).map(function(b) { return ('0' + (b & 0xff).toString(16)).slice(-2); }).join('');
return {kind: 'mpy', b64: Utilities.base64Encode(rawBytes), size: rawBytes.length, sha: hexB, bytes: rawBytes};
}
let str = blobAll.getDataAsString('UTF-8');
str = str.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
const bytes = Utilities.newBlob(str).getBytes();
if (!bytes.length || bytes.length > FOTA_MAX_BYTES_) throw new Error('FOTA file size out of range: ' + bytes.length);
if (str.indexOf(FOTA_MARKER_) < 0) throw new Error('FOTA file refused: it does not contain the update routine (would strand the device)');
const hex = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, bytes).map(function(b) { return ('0' + (b & 0xff).toString(16)).slice(-2); }).join('');
return {kind: 'py', str: str, size: bytes.length, sha: hex, bytes: bytes};
}

/**
* v19.98 REPORT IDS. The repeated up-to-date rows (16:57, 20:29, 22:44, 23:44) were resends: the report reached the bot and was logged, but the board did not read our OK (the reply stalls on a weak link), so it kept the report and sent it again an hour later. Each report now carries an id (boot-number, from the firmware of this release) and the board resends the SAME id; the bot ignores a resend of an id it saw in the last 6 hours, remembered only after the row is written. Old firmware (no id) keeps the 10 minute same-text filter. Firmware (same release): the redirected request keeps its timeout (the library drops it), GOOGLE_FAIL says what went wrong on each try (err E116/H500), a failed report send says why on the next one.
*
* v19.97 WATCHDOG RESETS COUNTED SEPARATELY (owner: got the paid summary alert at 18:04 although the board had repaired itself every time). A watchdog reset on a weak link recovers by itself, so WATCHDOG_RESET events are now counted on their own and alert only at DEVICE_WATCHDOG_THRESHOLD (default 12 in 24 hours); the other error events keep DEVICE_ALERT_THRESHOLD (default 5). Two of the five events that fired the 18:04 alert were one reset reported twice (before the v19.94 duplicate filter). Firmware (same release): finer last-step markers, uptime and cycle count on the up-to-date report.
*
* v19.96 DUPLICATE WINDOW 10 MINUTES. A stalled network call made the board resend a BOOT report 4 minutes later (14:51 and 14:55), which the 2 minute window did not catch; the window is now 10 minutes. Firmware (same release): a network call that takes 20 s or more is noted and attached to the next report as |slow=rep 247s; GOOGLE_FAIL now says how long each of its 3 tries took.
*
* v19.95 COMMENTS ONLY (owner: every check and function must be commented). One-line comments added to the device-alert helpers, the FOTA uncached read and the three new test groups; a doc comment that had landed above the wrong test function was put back. No logic change.
*
* v19.94 DUPLICATE DEVICE REPORTS. The board resends a report when the bot's OK is lost on a weak signal, so the same WATCHDOG_RESET or BOOT row appeared twice and counted twice towards the 5-in-24-hours alert. An identical report (same event, detail and app version) within 2 minutes is now answered OK and ignored. Firmware (same release): the update download now marks its own step (fota) so a hang there is no longer labelled reports, and each failed piece prints how long it took.
*
* v19.93 FOTA CACHE CHECK. New debugTestFotaCache(): run it once in the editor; it tests the FOTA cache against the real Drive file and real script cache (first load fills it, second load matches, stale/malformed/out-of-range requests are refused, a garbage or truncated entry still gives a correct answer and is replaced, an expired entry is rebuilt). A damaged cache entry is now overwritten at once instead of staying for 6 hours. KNOWN RISK, kept on purpose: if the 3 second claim lock in doPost cannot be taken, the message is still processed, so a lock timeout can in rare cases let one message be processed twice (a duplicate expense). A durable message-ID ledger would remove it and is a separate, deliberate change.
*
* v19.92 REVIEW FIXES (from an outside code review, each claim checked against the code first). (1) sanitizeSheetText_ now also neutralises = + - @ that follow spaces or a zero-width character. (2) FOTA chunk requests must carry at least 12 hex characters of the version (the board sends 12). (3) The .mpy update file is cached per Drive modified time + size, so a chunk request no longer re-reads and re-hashes the whole file. (4) The intent log's message text and the vault upload Provider field are now passed through the same formula guard. (5) The weekly money review never sends a free-form text when its template is missing: it is logged and alerted as NOT DELIVERED. Not changed on purpose: the firmware marks an update good after any cycle that does not crash (a weak signal must not roll back a good update).
*
* v19.91 QUIET DEVICE ALERTS (owner: paid WhatsApp messages for device errors are not wanted every time). Device errors are always logged; WhatsApp only for a bad update that was rolled back, or when 5 errors pile up in 24 h (one summary), or when the board goes silent. See DEVICE_ALERT_MODE / DEVICE_ALERT_THRESHOLD. Firmware: Google request timeout and watchdog changed (see the esp32 notes).
*
* v19.90 VERSION LABELS (owner: "you forget to update the version number"). The header said v19.87 although the code was v19.89. Header, the "now vX" note and a new BOT_VERSION_ constant are now v19.90; debugDeviceStatus() prints "Bot v19.90" first. No logic change.
*
* v19.89 WATCHDOG_RESET device event (error level, WhatsApp): the board reports a watchdog reset with the last step it reached before it.
*
* v19.88 WIFI_SWITCH device event (the board moves to the next best "315" network after 2 failed Google cycles). Firmware needed for it: app 'strongest Wi-Fi first'.
*
* v19.87 CHUNKED UPDATE DOWNLOAD (owner: the new .mpy reached the board but the download timed out, ETIMEDOUT). The board fetches the update in
* 4 KB pieces (?fota=chunk&off=&len=&sha=), retries each piece and checks the whole-file sha256 at the end. Old fota=code still works.
* Tests: group exhFotaChunks (66 checks).
*
* v19.86 UPDATE-CHECK RETRY (owner: two FOTA alerts in one day, CONN_EOF then ETIMEDOUT). The board now retries the update check 3 times and logs FOTA_CHECK_RETRY (warn, no WhatsApp); it sends FOTA_ERROR (WhatsApp) only after 3 hours in a row, then once a day. Needs firmware from this release; older firmware keeps sending FOTA_ERROR per failure.
*
* v19.85 DEVICE VISIBILITY (owner request: "how will I know if the ESP32 update failed / the device is dead?").
* The device cannot report its own failures to the bot (the old firmware has no such call), so the bot records what it CAN see:
*  - FOTA_MANIFEST_SERVED  the device asked "what is the latest version?" (logged when the version changed or once a day)
*  - FOTA_CODE_SERVED      the device downloaded the new code (so it passed the size/hash checks up to that point)
*  - DEVICE_LAST_SEEN      Script Property, refreshed on every authenticated LED poll
*  - DEVICE_OFFLINE alert  dailyWatchdog tells the owner if no poll for DEVICE_OFFLINE_HOURS (default 6)
* Update proof: after a FOTA_CODE_SERVED the device should poll again within minutes with a new manifest sha equal to the old
* one ("up to date" is silent on the bot side). If FOTA_MANIFEST_SERVED shows a new sha but there is NO FOTA_CODE_SERVED after it,
* the device refused the update (size > 120000, no `def check_for_update`, or it marked that version bad). Run debugDeviceStatus().
*/
function fotaShouldLogManifest_(lastSha, lastMs, sha, nowMs) {
return String(lastSha || '') !== String(sha || '') || !(Number(lastMs) > 0) || (nowMs - Number(lastMs)) >= 24 * 3600000;
}

function deviceOfflineHours_(lastSeenMs, nowMs) {
const last = Number(lastSeenMs);
if (!(last > 0)) return 0; // never seen = nothing to compare against (avoids an alert right after deploy)
return Math.max(0, (nowMs - last) / 3600000);
}

function deviceOfflineLimitHours_() {
const n = Number(String(prop_('DEVICE_OFFLINE_HOURS', false) || '').trim());
return Number.isFinite(n) && n >= 1 ? Math.min(168, n) : 6;
}

/**
* v19.85 DEVICE REPORTS (owner request: "the device must send errors/status back so the Activity Log is comprehensive").
* The ESP32 firmware (app v3+) calls  ?key=...&report=EVENT&d=detail&v=appVersion  and the bot writes one Activity Log row
* "DEVICE_<EVENT>" (Context "ESP32 device report"). ERROR-severity events also WhatsApp the owner (6-hour dedupe per event).
* Known events and severity are the table below; anything else is logged as DEVICE_UNKNOWN with the text kept in Details.
* Protections: the key is checked before this runs; detail is cut to 200 chars, control characters removed, secrets scrubbed,
* spreadsheet-formula text neutralised by appendWebhookLog_; at most DEVICE_REPORT_MAX_PER_HOUR reports are accepted per hour.
*/
const DEVICE_EVENTS_ = Object.freeze({
BOOT: 'info', WIFI_FAIL: 'warn', WIFI_RECOVERED: 'info', GOOGLE_FAIL: 'warn', DATA_RECOVERED: 'info',
FOTA_UPDATE_FOUND: 'info', FOTA_STAGED: 'info', FOTA_REFUSED: 'error', FOTA_ERROR: 'error', FOTA_CONFIRMED: 'info',
FOTA_SKIPPED_BAD: 'warn', ROLLBACK_DETECTED: 'error', CRASH: 'error', TOO_MANY_FAILURES: 'error',
FOTA_UP_TO_DATE: 'info', DATA_CHANGED: 'info', RENDER_ERROR: 'warn',
WATCHDOG_RESET: 'error',   // v19.89: the board was reset by its watchdog (detail says the last step it reached); WhatsApps the owner (6 h dedupe)
WIFI_SWITCH: 'info',   // v19.88: the board moved to another Wi-Fi network because the one it was on gave no data
FOTA_CHECK_RETRY: 'warn'   // v19.86: update check dropped after 3 tries; logged only. FOTA_ERROR (WhatsApp) comes only after 3 hours in a row
});
const DEVICE_REPORT_MAX_PER_HOUR_ = 120;

function deviceReportParse_(event, detail) {
const ev = String(event === undefined || event === null ? '' : event).toUpperCase().replace(/[^A-Z_]/g, '').slice(0, 30);
const clean = String(detail === undefined || detail === null ? '' : detail).replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/ {2,}/g, ' ').trim().slice(0, 200);
if (ev && Object.prototype.hasOwnProperty.call(DEVICE_EVENTS_, ev)) return {event: ev, severity: DEVICE_EVENTS_[ev], detail: clean, known: true};
return {event: 'UNKNOWN', severity: 'warn', detail: (ev ? ev + ': ' : '') + clean, known: false};
}

function deviceReportAllowed_(countThisHour) {
return Number(countThisHour) < DEVICE_REPORT_MAX_PER_HOUR_;
}

/**
* v19.91 QUIET DEVICE ALERTS (owner: "every now and then getting a utility paid message for device health or device error may not be desired").
* Each WhatsApp alert is a paid template message, and a board on a weak Wi-Fi signal throws a few error events a day that fix themselves.
* So device error events are now ALWAYS written to the Activity Log (the row says whether it paged you) but WhatsApp is used only when it needs you:
*   - ROLLBACK_DETECTED (a bad update was installed and rolled back) alerts at once;
*   - any other error event is counted over a rolling 24 hours, and ONE alert "DEVICE_TROUBLE" (with the counts) goes out when the count reaches
*     DEVICE_ALERT_THRESHOLD (default 5), then nothing more until the 24 hours are over;
*   - a board that is silent for DEVICE_OFFLINE_HOURS (default 6) still alerts (DEVICE_OFFLINE, unchanged), because that one needs a human.
* Script Properties: DEVICE_ALERT_MODE = quiet (default) | always (the old behaviour, every error pages you) | off (log only);
*                    DEVICE_ALERT_THRESHOLD = a number from 1 to 1000 (default 5).
*/
const DEVICE_ALERT_THRESHOLD_DEFAULT_ = 5;
const DEVICE_ALERT_WINDOW_MS_ = 24 * 3600000;
const DEVICE_ALERT_ALWAYS_ = Object.freeze({ROLLBACK_DETECTED: true});

/** PURE. Reads DEVICE_ALERT_MODE: 'always' or 'off', anything else (or nothing) means the default 'quiet'. */
function deviceAlertMode_(raw) {
const m = String(raw === undefined || raw === null ? '' : raw).trim().toLowerCase();
return (m === 'always' || m === 'off') ? m : 'quiet';
}

/** v19.97: a watchdog reset on a weak Wi-Fi link repairs itself and is not worth a paid message on its own, so WATCHDOG_RESET events are counted separately and only alert when there are this many in 24 hours (property DEVICE_WATCHDOG_THRESHOLD). The other error events keep the DEVICE_ALERT_THRESHOLD count. */
const DEVICE_WATCHDOG_THRESHOLD_DEFAULT_ = 12;
const DEVICE_ALERT_SELF_HEALING_ = Object.freeze({WATCHDOG_RESET: true});

/** PURE. Reads DEVICE_ALERT_THRESHOLD (or DEVICE_WATCHDOG_THRESHOLD, with its own default as the second argument): a whole number from 1 to 1000, anything else means the default (5). */
function deviceAlertThreshold_(raw, dflt) {
const n = Math.floor(Number(raw));
return (n >= 1 && n <= 1000) ? n : (dflt || DEVICE_ALERT_THRESHOLD_DEFAULT_);
}

/** PURE. How many of the counted events are self-healing watchdog resets, and how many are everything else. */
function deviceTroubleSplit_(state) {
const by = state.by || {};
let selfHealing = 0;
Object.keys(DEVICE_ALERT_SELF_HEALING_).forEach(function(k) { selfHealing += Number(by[k]) || 0; });
return {selfHealing: selfHealing, other: Math.max(0, (Number(state.n) || 0) - selfHealing)};
}

/** PURE. Adds one error event to the rolling 24 h state {s: start ms, n: count, by: {EVENT: count}, sent: bool}. */
function deviceTroubleAdd_(state, event, nowMs) {
const st = (state && typeof state === 'object') ? state : {};
let start = Number(st.s) || 0, n = Math.max(0, Math.floor(Number(st.n) || 0)), sent = !!st.sent;
let by = {};
if (st.by && typeof st.by === 'object') Object.keys(st.by).slice(0, 30).forEach(function(k) { by[String(k).slice(0, 30)] = Math.max(0, Math.floor(Number(st.by[k]) || 0)); });
if (!start || nowMs < start || nowMs - start > DEVICE_ALERT_WINDOW_MS_) { start = nowMs; n = 0; sent = false; by = {}; }
const ev = String(event || 'UNKNOWN').slice(0, 30);
n += 1; by[ev] = (by[ev] || 0) + 1;
return {s: start, n: n, by: by, sent: sent};
}

/** PURE. Should this error event send a WhatsApp? state is AFTER deviceTroubleAdd_. */
function deviceAlertDecision_(mode, event, state, threshold, wdThreshold) {
if (mode === 'off') return {alert: false, why: 'off'};
if (mode === 'always') return {alert: true, why: 'always'};
if (DEVICE_ALERT_ALWAYS_[event]) return {alert: true, why: 'urgent'};
const sp = deviceTroubleSplit_(state);
if (!state.sent && (sp.other >= threshold || sp.selfHealing >= (wdThreshold || DEVICE_WATCHDOG_THRESHOLD_DEFAULT_))) return {alert: true, why: 'threshold'};
return {alert: false, why: 'quiet'};
}

/** PURE. "6 device problems in 24 h: WATCHDOG_RESET x4, FOTA_ERROR x2" (the most frequent first). */
function deviceTroubleSummary_(state) {
const by = state.by || {};
const parts = Object.keys(by).sort(function(a, b) { return by[b] - by[a] || (a < b ? -1 : 1); }).slice(0, 5).map(function(k) { return k + ' x' + by[k]; });
return (state.n + ' device problem' + (state.n === 1 ? '' : 's') + ' in 24 h: ' + parts.join(', ') + '. The board recovers by itself; see the Activity Log (rows starting DEVICE_).').slice(0, 215);
}

/** PURE. Everything deviceReportResponse_ needs for one error event: the new state, whether and what to send, and the note for the log row. */
function deviceErrorPlan_(mode, threshold, state, event, detail, nowMs, wdThreshold) {
const st = deviceTroubleAdd_(state, event, nowMs);
const wdT = wdThreshold || DEVICE_WATCHDOG_THRESHOLD_DEFAULT_;
const d = deviceAlertDecision_(mode, event, st, threshold, wdT);
const useSummary = d.why === 'threshold';
if (useSummary) st.sent = true;
const sp = deviceTroubleSplit_(st);
const counted = DEVICE_ALERT_SELF_HEALING_[event] ? 'watchdog resets ' + sp.selfHealing + ' of ' + wdT : 'other errors ' + sp.other + ' of ' + threshold;
const note = d.alert ? 'WhatsApp alert (' + d.why + ')' : 'log only: ' + counted + ' in 24 h' + (mode === 'off' ? ' (alerts off)' : '');
return {state: st, alert: d.alert, kind: useSummary ? 'DEVICE_TROUBLE' : 'DEVICE_' + event, text: useSummary ? deviceTroubleSummary_(st) : 'ESP32: ' + detail, note: note};
}

/** Reads the rolling 24 hour error count (Script Property DEVICE_TROUBLE). Never throws; an unreadable value means an empty count. */
function deviceTroubleLoad_() {
try { return JSON.parse(String(props_().getProperty('DEVICE_TROUBLE') || '{}')) || {}; } catch (caught_) { logCatch_('deviceTroubleLoad_', caught_); return {}; }
}

/** Stores the rolling error count (kept small, under 1500 characters). Never throws. */
function deviceTroubleSave_(state) {
try { props_().setProperty('DEVICE_TROUBLE', JSON.stringify(state).slice(0, 1500)); PROPS_MEMO_ = null; } catch (caught_) { logCatch_('deviceTroubleSave_', caught_); }
}

/** v19.94: the board resends a report when the bot's "OK" is lost on a weak signal, so the same report can arrive twice within seconds (seen at 13:21 as two WATCHDOG_RESET and two BOOT rows). An identical report (same event, detail and app version) inside this window is answered OK and ignored: not logged again, not counted towards the alert threshold. v19.96: window widened from 2 to 10 minutes, because a stalled call can make the board resend a report about 4 minutes later (seen at 14:51 and 14:55). */
const DEVICE_REPORT_DUP_SECONDS_ = 600;
function deviceReportDupKey_(event, detail, version) { return 'DEV_RPT_D_' + sha256Hex_(String(event) + '|' + String(detail) + '|' + String(version)).slice(0, 32); }

/** v19.98: the board gives every report an id (boot-number, e.g. 3fa2-7) and resends the SAME id when it did not read our OK. The first copy was already logged, so a resend of an id seen in the last 6 hours (the longest the script cache keeps a value) is answered OK and ignored, even when the resend's text differs (it carries a |slow= note) or comes an hour later (seen at 16:57, 20:29, 22:44 and 23:44 as repeated up-to-date rows). The id is remembered only AFTER the row is written, so a report that failed half way is not lost. Old firmware sends no id and keeps the 10 minute same-text filter above. */
const DEVICE_REPORT_ID_SECONDS_ = 21600;
function deviceReportIdClean_(raw) { return String(raw === undefined || raw === null ? '' : raw).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 24); }
function deviceReportIdKey_(event, rid) { return 'DEV_RPT_R_' + sha256Hex_(String(event) + '|' + String(rid)).slice(0, 32); }

function deviceReportResponse_(event, detail, version, rid) {
try {
const cache = CacheService.getScriptCache();
const key = 'DEV_REPORT_N_' + Utilities.formatDate(now_(), IST_TZ_, 'yyyyMMddHH');
let n = 0;
try { n = Number(cache.get(key)) || 0; cache.put(key, String(n + 1), 3700); } catch (caught_) { logCatch_('deviceReportCount', caught_); }
if (!deviceReportAllowed_(n)) return text_('ERROR');
const r = deviceReportParse_(event, detail);
const v = String(version || '').replace(/[^0-9a-fA-F]/g, '').slice(0, 12);
const ridClean = deviceReportIdClean_(rid);
const ridKey = ridClean ? deviceReportIdKey_(r.event, ridClean) : '';
try {
if (ridKey) {
if (cache.get(ridKey)) { deviceMarkSeen_(); return text_('OK'); }
} else {
const dupKey = deviceReportDupKey_(r.event, r.detail, v);
if (cache.get(dupKey)) { deviceMarkSeen_(); return text_('OK'); }
cache.put(dupKey, '1', DEVICE_REPORT_DUP_SECONDS_);
}
} catch (caught_) { logCatch_('deviceReportDup', caught_); }
let plan = null;
if (r.severity === 'error') {
try {
plan = deviceErrorPlan_(deviceAlertMode_(prop_('DEVICE_ALERT_MODE', false)), deviceAlertThreshold_(prop_('DEVICE_ALERT_THRESHOLD', false)), deviceTroubleLoad_(), r.event, r.detail, now_().getTime(), deviceAlertThreshold_(prop_('DEVICE_WATCHDOG_THRESHOLD', false), DEVICE_WATCHDOG_THRESHOLD_DEFAULT_));
deviceTroubleSave_(plan.state);
} catch (caught_) { logCatch_('deviceErrorPlan_', caught_); plan = {alert: true, kind: 'DEVICE_' + r.event, text: 'ESP32: ' + r.detail, note: 'WhatsApp alert (fallback)'}; }
}
appendWebhookLog_('DEVICE_' + r.event, 'ESP32 device report (' + r.severity + ')', r.detail + (v ? ' | app=' + v : '') + (plan ? ' | ' + plan.note : ''), '', '', null);
if (ridKey) { try { cache.put(ridKey, '1', DEVICE_REPORT_ID_SECONDS_); } catch (caught_) { logCatch_('deviceReportId', caught_); } }
deviceMarkSeen_();
if (plan && plan.alert) alertOwnerFailure_(plan.kind, plan.text);
return text_('OK');
} catch (err) {
try { appendWebhookLog_('DEVICE_REPORT_ERROR', 'Could not record an ESP32 report', '', '', '', err); } catch (_) {}
return text_('ERROR');
}
}

function deviceMarkSeen_() {
try { props_().setProperty('DEVICE_LAST_SEEN', String(now_().getTime())); PROPS_MEMO_ = null; } catch (caught_) { logCatch_('deviceMarkSeen_', caught_); }
}

function deviceOfflineCheck_() {
try {
const hrs = deviceOfflineHours_(props_().getProperty('DEVICE_LAST_SEEN'), now_().getTime());
if (hrs >= deviceOfflineLimitHours_()) alertOwnerFailure_('DEVICE_OFFLINE', 'The LED device has not contacted the bot for ' + Math.round(hrs) + ' hours (limit ' + deviceOfflineLimitHours_() + '). Check power and Wi-Fi.');
} catch (caught_) { logCatch_('deviceOfflineCheck_', caught_); }
}

/** Editor check: when the device last called, what version it was last told, and what it would be told now. */
function debugDeviceStatus() {
const p = props_(), seen = Number(p.getProperty('DEVICE_LAST_SEEN')) || 0;
let exp = 'not ready';
try { const f = fotaLoad_(); exp = f.sha.slice(0, 12) + ' (' + f.size + ' bytes)'; } catch (err) { exp = 'NOT READY: ' + String(err && err.message || err); }
const msg = 'Bot ' + BOT_VERSION_ + ' | Device last seen: ' + (seen ? Utilities.formatDate(new Date(seen), IST_TZ_, 'd MMM yyyy HH:mm') + ' IST (' + Math.round(deviceOfflineHours_(seen, now_().getTime()) * 10) / 10 + ' h ago)' : 'never')
+ ' | last manifest told: ' + String(p.getProperty('FOTA_LAST_SHA') || 'none').slice(0, 12) + ' | code downloads logged: see WebhookLogs FOTA_CODE_SERVED | expected now: ' + exp;
console.log(msg); // the editor only shows console output, not return values
return msg;
}

/**
* v19.87 CHUNKED DOWNLOAD (owner: the .mpy update downloaded fine from the bot but the board timed out mid-download, ETIMEDOUT).
* The device now asks for the file in small pieces:  ?key=..&fota=chunk&off=0&len=4096&sha=<first 12+ hex of the manifest sha>
* The reply is the base64 of bytes [off, off+len) (shorter for the last piece). Each piece is a small request like the manifest
* check, and the device retries a failed piece, then checks the whole-file sha256 at the end, so a lost or wrong piece is never installed.
* "sha" makes sure every piece comes from the version the manifest announced: if the Drive file changed meanwhile the bot answers
* ERR:STALE and the device starts over at its next check. Bad numbers get ERR:RANGE. Old firmware (fota=code, whole file) still works.
* Log: the first piece writes FOTA_CODE_SERVED (so the older "was it served?" reading still works) and the last piece writes
* FOTA_LAST_CHUNK_SERVED; the middle pieces are not logged (they would flood the Activity Log).
*/
const FOTA_CHUNK_MAX_ = 8192;

/** PURE. Validates a piece request against the file size. Returns {ok, off, len, last} or {ok:false, why}. */
function fotaChunkPlan_(size, off, len) {
if (!/^\d{1,9}$/.test(String(off).trim()) || !/^\d{1,9}$/.test(String(len).trim())) return {ok: false, why: 'RANGE'};
const o = Number(off), l = Number(len), total = Number(size);
if (!(total > 0) || o >= total || l < 1 || l > FOTA_CHUNK_MAX_) return {ok: false, why: 'RANGE'};
const n = Math.min(l, total - o);
return {ok: true, off: o, len: n, last: o + n >= total};
}

/** PURE apart from base64. f = {sha, size, bytes}; q = the request parameters. Returns {text, plan} (text is the reply body). */
function fotaChunkReply_(f, q) {
const want = String((q && q.sha) || '').trim().toLowerCase();
if (want.length < 12 || want.length > 64 || !/^[0-9a-f]+$/.test(want) || String(f.sha).indexOf(want) !== 0) return {text: 'ERR:STALE', plan: null};
const plan = fotaChunkPlan_(f.size, q.off, q.len);
if (!plan.ok) return {text: 'ERR:RANGE', plan: null};
return {text: Utilities.base64Encode(f.bytes.slice(plan.off, plan.off + plan.len)), plan: plan};
}

function fotaResponse_(kind, q) {
try {
const f = fotaLoad_();
if (kind === 'manifest') {
try {
const p = props_(), nowMs = now_().getTime();
if (fotaShouldLogManifest_(p.getProperty('FOTA_LAST_SHA'), p.getProperty('FOTA_LAST_LOG'), f.sha, nowMs)) {
appendWebhookLog_('FOTA_MANIFEST_SERVED', 'Device asked for the update manifest', 'sha=' + f.sha.slice(0, 12) + ' bytes=' + f.size, 'system', '', null);
p.setProperty('FOTA_LAST_SHA', f.sha); p.setProperty('FOTA_LAST_LOG', String(nowMs)); PROPS_MEMO_ = null;
}
} catch (caught_) { logCatch_('fotaManifestLog', caught_); }
deviceMarkSeen_();
return text_(fotaManifestLine_(f.sha, f.size, f.kind));
}
if (kind === 'chunk') {
const r = fotaChunkReply_(f, q || {});
if (r.plan) {
if (r.plan.off === 0) appendWebhookLog_('FOTA_CODE_SERVED', 'Device downloaded the update code (chunked)', 'sha=' + f.sha.slice(0, 12) + ' bytes=' + f.size + ' chunk=' + r.plan.len, 'system', '', null);
if (r.plan.last) appendWebhookLog_('FOTA_LAST_CHUNK_SERVED', 'Device fetched the last piece of the update', 'sha=' + f.sha.slice(0, 12) + ' bytes=' + f.size + ' from=' + r.plan.off, 'system', '', null);
} else appendWebhookLog_('FOTA_ERROR', 'doGet fota=chunk', 'chunk request refused: ' + r.text + ' off=' + String((q && q.off) || '').slice(0, 12) + ' len=' + String((q && q.len) || '').slice(0, 12), 'system', '', null);
deviceMarkSeen_();
return text_(r.text);
}
if (kind === 'code') {
appendWebhookLog_('FOTA_CODE_SERVED', 'Device downloaded the update code', 'sha=' + f.sha.slice(0, 12) + ' bytes=' + f.size, 'system', '', null);
deviceMarkSeen_();
return text_(f.kind === 'mpy' ? f.b64 : f.str);
}
return text_('ERROR');
} catch (err) {
appendWebhookLog_('FOTA_ERROR', 'doGet fota=' + String(kind).slice(0, 20), 'FOTA endpoint returned ERROR', 'system', '', err);
return text_('ERROR');
}
}

/** Run once: creates the Drive file the device updates from and stores its ID. Safe to re-run (keeps the existing file). */
function setupFotaFile() {
const msg = setupFotaFile_();
console.log(msg); // the editor only shows console output, not return values
return msg;
}

function setupFotaFile_() {
const existing = String(prop_('FOTA_FILE_ID', false) || '').trim();
const folder = fotaFolder_();
if (existing) {
try {
const f = DriveApp.getFileById(existing);
f.moveTo(folder); // same file ID, just moved into the folder
return 'FOTA file is in Drive folder "' + FOTA_FOLDER_NAME_ + '" (FOTA_FILE_ID=' + existing + ')';
} catch (ignored_) { /* recreate below */ }
}
const file = folder.createFile('retirement_monitor_app.py', '# placeholder - upload the real app.py as a new version of this file\n', 'text/plain');
props_().setProperty('FOTA_FILE_ID', file.getId());
return 'Created retirement_monitor_app.py in Drive folder "' + FOTA_FOLDER_NAME_ + '", FOTA_FILE_ID=' + file.getId() + ' . Now upload app.py as a NEW VERSION of it (Manage versions).';
}

/** Editor check: shows what the device would be told right now. */
function debugCheckFota() {
let msg;
try { const f = fotaLoad_(); msg = 'OK  kind=' + f.kind + '  sha256=' + f.sha + '  bytes=' + f.size; }
catch (err) { msg = 'NOT READY: ' + String(err && err.message || err); }
console.log(msg); // the editor only shows console output, not return values
return msg;
}

function doGet(e) {
const p = (e && e.parameter) || {};

if (p['hub.mode'] || p['hub.verify_token'] || p['hub.challenge']) {
const modeOk = p['hub.mode'] === 'subscribe';
const tokenOk = safeEq_(
p['hub.verify_token'],
prop_('META_VERIFY_TOKEN', true)
);

if (modeOk && tokenOk && p['hub.challenge']) {
return text_(p['hub.challenge']);
}

securityEvent_(
'META_WEBHOOK_VERIFY_FAILED',
'GET verification failed',
'unknown',
true
);
return text_('Verification failed');
}

const supplied = String(p.key || '');
const expected = prop_('ESP32_API_KEY', true);

if (!safeEq_(supplied, expected)) {
securityEvent_(
'ESP32_INVALID_KEY',
'Invalid ESP32 endpoint credential',
'unknown',
true
);
return text_('ERROR');
}

if (p.fota) return fotaResponse_(String(p.fota), {off: p.off, len: p.len, sha: p.sha});
if (p.report) return deviceReportResponse_(String(p.report), String(p.d || ''), String(p.v || ''), String(p.r || ''));

// Authenticated ESP32 poll: refresh the timestamp cell (other file) before reading LED values.
deviceMarkSeen_();
runUpdateTimestamp_();
ensureDeadmanTrigger_();

try {
const sh = spreadsheet_().getSheetByName(CFG.LED_SHEET);
if (!sh) throw new Error('LED sheet missing');
const ledLine = ledReadLine_(sh);
ledRedAlerts_(ledLine);
return text_(ledLine);
} catch (err) {
appendWebhookLog_('LED_ENDPOINT_ERROR', 'doGet LED endpoint failed', 'LED endpoint returned ERROR', 'system', '', err);
securityEvent_(
'LED_ENDPOINT_ERROR',
'LED status unavailable; internal error suppressed',
'system',
false
);
return text_('ERROR');
}
}

/**
* Public POST: WhatsApp webhook.
* Existing deduplication and logging behavior retained.
*/
function doPost(e) {
const p = (e && e.parameter) || {};
const suppliedHook = String(p.hook || '');

try {
const expectedHook = prop_('WHATSAPP_WEBHOOK_SECRET', true);
if (!safeEq_(suppliedHook, expectedHook)) {
appendWebhookLog_('WEBHOOK_REJECTED', 'Invalid/missing webhook hook parameter', 'Request rejected before message processing', '', '', null);
securityEvent_(
'WHATSAPP_BAD_HOOK_SECRET',
'POST rejected: invalid webhook secret',
'unknown',
true
);
return json_({status: 'error'});
}

ensureDeadmanTrigger_();

if (!e || !e.postData || !e.postData.contents) {
appendWebhookLog_('WEBHOOK_EMPTY_BODY', 'doPost received no postData.contents', 'Webhook rejected before parsing', '', '', new Error('Empty webhook body'));
securityEvent_('EMPTY_WEBHOOK', 'Empty webhook body', 'unknown', false);
return json_({status: 'error'});
}

if (Number(e.postData.length || e.postData.contents.length) >
CFG.MAX_POST_BYTES) {
appendWebhookLog_('WEBHOOK_OVERSIZE_BODY', 'Webhook body exceeded configured size limit', 'Body length=' + Number(e.postData.length || e.postData.contents.length) + '; limit=' + CFG.MAX_POST_BYTES, '', '', new Error('Webhook body too large'));
securityEvent_(
'OVERSIZE_WEBHOOK',
'Webhook body exceeded size limit',
'unknown',
true
);
return json_({status: 'error'});
}

let data;
try {
data = JSON.parse(e.postData.contents);
} catch (parseErr) {
appendWebhookLog_('MALFORMED_WEBHOOK', 'JSON.parse failed for inbound webhook', 'Body omitted from logs for privacy', '', '', parseErr);
securityEvent_(
'MALFORMED_WEBHOOK',
'Invalid JSON webhook body',
'unknown',
true
);
return json_({status: 'error'});
}

// v19.83: Meta can batch several entries or changes in one POST. Each (entry, change) pair is handled as its own payload so none is dropped.
try {
const pairs = [];
(Array.isArray(data && data.entry) ? data.entry : []).forEach(function(en) { (Array.isArray(en && en.changes) ? en.changes : []).forEach(function(ch) { pairs.push({id: en && en.id, change: ch}); }); });
if (pairs.length > 1 && !e.__split) {
let firstResult = null;
pairs.slice(0, 25).forEach(function(pr) {
const body = JSON.stringify({object: data.object, entry: [{id: pr.id, changes: [pr.change]}]});
const r = doPost({parameter: e.parameter, postData: {contents: body, length: body.length}, __split: true});
if (!firstResult) firstResult = r;
});
if (pairs.length > 25) appendWebhookLog_('WEBHOOK_BATCH_TRUNCATED', 'Webhook had more than 25 changes; the rest were not processed', 'changes=' + pairs.length, '', '', null);
return firstResult || json_({status: 'success'});
}
} catch (splitErr) { logCatch_('doPostSplit', splitErr); }

const entry = data && data.entry && data.entry[0];
const change = entry && entry.changes && entry.changes[0];
const value = change && change.value;

// Meta also posts account-level events (template approved/rejected/quality, phone quality, account updates).
// They carry a known "field" name and no messaging_product. Log quietly; no security alert.
const fieldName = String(change && change.field || '');
if (value && value.messaging_product !== 'whatsapp' && fieldName && fieldName !== 'messages') {
const info = [value.event, value.message_template_name, value.reason, value.new_quality_score, value.current_limit].filter(function(v) { return v; }).map(function(v) { return String(v).slice(0, 80); }).join('; ');
appendWebhookLog_('WEBHOOK_ACCOUNT_EVENT', 'Meta account event: ' + fieldName.slice(0, 60), info || 'No details', '', '', null);
return json_({status: 'ok'});
}
if (!value || value.messaging_product !== 'whatsapp') {
let shape = '';
try {
const keysOf = function(o) { return o && typeof o === 'object' ? Object.keys(o).slice(0, 12).join(',') : String(typeof o); };
shape = 'object=' + String(data && data.object || '').slice(0, 40) + '; top=' + keysOf(data) + '; entry0=' + keysOf(entry) + '; change0=' + keysOf(change) + '; field=' + fieldName.slice(0, 60) + '; value=' + keysOf(value) + '; mp=' + String(value && value.messaging_product || '').slice(0, 20) + '; len=' + Number(e.postData.length || e.postData.contents.length) + '; type=' + String(e.postData.type || '').slice(0, 40);
} catch (_) { shape = 'shape unavailable'; }
appendWebhookLog_('WEBHOOK_INVALID_STRUCTURE', 'Missing value object or unexpected messaging_product', 'Shape only (no content): ' + shape, '', '', new Error('Unexpected WhatsApp webhook structure'));
const nwKey = 'NON_WA_ALERT_' + Utilities.formatDate(now_(), IST_TZ_, 'yyyyMMdd');
let nwSeen = false;
try { nwSeen = !!CacheService.getScriptCache().get(nwKey); if (!nwSeen) CacheService.getScriptCache().put(nwKey, '1', 21600); } catch (_) {}
securityEvent_(
'NON_WHATSAPP_PAYLOAD',
'Rejected payload with unexpected structure (details in WebhookLogs)',
'unknown',
!nwSeen
);
return json_({status: 'error'});
}

// Meta sends delivery/read/failure callbacks in value.statuses, not value.messages.
// Record the actual status and correlate it using the outbound WhatsApp message ID.
const statuses = Array.isArray(value.statuses) ? value.statuses : [];
if (statuses.length) {
statuses.forEach(function(st) {
const statusName = String(st && st.status || 'unknown').toLowerCase();
const recipient = cleanPhone_(String(st && st.recipient_id || ''));
const outboundId = String(st && st.id || '');
const errs = Array.isArray(st && st.errors) ? st.errors : [];
const errorSummary = errs.map(function(er) {
return 'code=' + String(er && er.code || '') +
'; title=' + String(er && er.title || '') +
'; message=' + String(er && er.message || '') +
'; error_data=' + String(er && er.error_data && er.error_data.details || '');
}).join(' | ').slice(0, 1500);
const eventName = statusName === 'failed' ? 'WHATSAPP_STATUS_FAILED' :
statusName === 'delivered' ? 'WHATSAPP_STATUS_DELIVERED' :
statusName === 'read' ? 'WHATSAPP_STATUS_READ' :
statusName === 'sent' ? 'WHATSAPP_STATUS_SENT' : 'WHATSAPP_STATUS_OTHER';
const timestampText = st && st.timestamp ?
Utilities.formatDate(new Date(Number(st.timestamp) * 1000), 'Asia/Kolkata', 'yyyy-MM-dd HH:mm:ss') : 'unknown';
appendWebhookLog_(eventName, 'Meta WhatsApp outbound status callback',
'status=' + statusName + '; recipient=' + logPhone_(recipient) +
'; providerTimestamp=' + timestampText +
'; conversationOrigin=' + String(st && st.conversation && st.conversation.origin && st.conversation.origin.type || '') +
'; pricingCategory=' + String(st && st.pricing && st.pricing.category || '') +
'; errors=' + (errorSummary || 'none reported'), recipient, outboundId,
statusName === 'failed' ? new Error(errorSummary || 'WhatsApp reported outbound message failure') : null);
});
}

const messages = value.messages || [];
if (!messages.length) {
appendWebhookLog_('WEBHOOK_STATUS_ONLY', 'Webhook contained no inbound messages',
'statuses=' + statuses.length + '; status notifications above were parsed and logged; acknowledged without message processing', '', '', null);
return json_({status: 'success'});
}

// Process every inbound message in the webhook payload. Mark each ID as
// processed only after its handler completes, so transient failures are not
// permanently deduplicated. Apps Script cannot control the HTTP status code;
// this endpoint returns a structured result and logs per-message outcomes.
const results = [];
const cache = CacheService.getScriptCache();
const ss = spreadsheet_();
messages.forEach(function(msg) {
let sender = '';
let msgId = '';
let ownsInflight = false;
try {
sender = cleanPhone_(String(msg && msg.from || '').trim());
msgId = String(msg && msg.id || '').trim();
if (!sender || !msgId || msgId.length > 500) {
appendWebhookLog_('INVALID_MESSAGE_METADATA', 'Inbound message missing sender or valid ID', 'type=' + String(msg && msg.type || 'unknown'), sender, msgId, new Error('Invalid message metadata'));
results.push({idHash: msgId ? sha256Hex_(msgId).slice(0, 12) : '', status:'invalid'});
return;
}
const dedupeKey = 'WA_MSG_' + sha256Hex_(msgId).slice(0, 40);
if (cache.get(dedupeKey)) {
appendWebhookLog_('WEBHOOK_DUPLICATE_SKIPPED', 'Duplicate WhatsApp message ID ignored', 'Dedupe cache hit', sender, msgId, null);
results.push({idHash:sha256Hex_(msgId).slice(0,12), status:'duplicate'});
return;
}
const inflightKey = 'WA_INFLIGHT_' + sha256Hex_(msgId).slice(0, 40);
// v19.63: check-and-claim under a very short script lock so two simultaneous deliveries of the same message cannot both pass.
let claimLock = null;
try { claimLock = LockService.getScriptLock(); claimLock.waitLock(3000); } catch (caught_) { claimLock = null; logCatch_('doPost could not get the claim lock (continuing without it)', caught_); }
const alreadyInflight = !!cache.get(inflightKey);
if (!alreadyInflight) cache.put(inflightKey, '1', CFG.INFLIGHT_SECONDS);
if (claimLock) { try { claimLock.releaseLock(); } catch (_) {} }
if (alreadyInflight) {
appendWebhookLog_('WEBHOOK_INFLIGHT_SKIPPED', 'Same message ID is already being processed by another execution', 'In-flight marker present', sender, msgId, null);
results.push({idHash:sha256Hex_(msgId).slice(0,12), status:'in-progress'});
return;
}
ownsInflight = true;
INBOUND_MEDIA_ = null;
REPLY_TO_ID_ = '';
AI_USED_THIS_REQUEST_ = false; // v19.62: a new message starts with no AI use
LOG_MSG_ = null;
let message = extractMessage_(msg);
const mediaIn = extractInboundMedia_(msg);
if (mediaIn) { INBOUND_MEDIA_ = mediaIn; message = String(mediaIn.caption || '').trim() || '[file]'; }
const replyToId = String(msg && msg.context && msg.context.id || '').slice(0, 200);
LOG_MSG_ = {id: msgId, type: String(msg && msg.type || 'unknown').slice(0, 30), text: logSafeInbound_(message)};
deadmanMarkAlive_(sender, message);
if (!message) {
// v19.83: unlisted senders' non-text messages share the 300-per-hour log cap; a listed family member who sends a voice note, video, location or contact is told once that only text can be read.
const uType = String(msg && msg.type || 'unknown').toLowerCase();
const uListed = isAllowedPhone_(sender);
const uHash = sha256Hex_(sender).slice(0, 32);
const uCount = Number(cache.get('UNSUP_LOGCOUNT_' + uHash) || 0) + 1;
try { cache.put('UNSUP_LOGCOUNT_' + uHash, String(uCount), 3600); } catch (caught_) { logCatch_('unsupportedCount', caught_); }
if (uListed || uCount <= 300) appendWebhookLog_('WEBHOOK_UNSUPPORTED_MESSAGE', 'Message had no supported text content', 'type=' + String(msg.type || 'unknown'), sender, msgId, null);
else if (uCount === 301) appendWebhookLog_('GATE_LOG_CAP_REACHED', 'More than 300 non-text messages from this number in one hour; later ones are not itemised', 'Count continues in cache only', sender, msgId, null);
if (uListed && /^(audio|voice|video|location|contacts)$/.test(uType) && !cache.get('UNSUP_REPLIED_' + uHash)) {
try { cache.put('UNSUP_REPLIED_' + uHash, '1', 600); } catch (caught_) { logCatch_('unsupportedReplied', caught_); }
try { sendWhatsAppMessage_(sender, 'I can only read typed text (and pictures or PDFs to store). Please type it, for example: Groceries 450.'); } catch (caught_) { logCatch_('unsupportedReply', caught_); }
}
cache.put(dedupeKey, '1', 21600);
results.push({idHash:sha256Hex_(msgId).slice(0,12), status:'unsupported'});
return;
}


// SILENT GATE: non-whitelisted senders must supply the correct PIN
// before any response, audit-message logging, or AI processing.
// Failed PIN attempts are counted and lock the sender (shared with handleFamilyMessage_).
const senderHash = sha256Hex_(sender).slice(0, 32);
const sessionKey = 'AUTH_' + senderHash;
const gateFailKey = 'PIN_FAIL_' + senderHash;
const gateLockKey = 'PIN_LOCK_' + senderHash;

if (!isAllowedPhone_(sender) && !cache.get(sessionKey)) {
const ignoreSilently = function(reason) {
cache.put(dedupeKey, '1', CFG.DEDUPE_SECONDS);
results.push({idHash: sha256Hex_(msgId).slice(0, 12), status: 'ignored-unauthorized'});
// v19.75: EVERY ping from an unlisted number is recorded (number, time, message text; a PIN is hidden). Up to 300 lines per number per hour, then one line says the rest were not itemised.
const logKey = 'GATE_LOGCOUNT_' + senderHash;
const logged = Number(cache.get(logKey) || 0) + 1;
cache.put(logKey, String(logged), 3600);
if (logged <= 300) appendWebhookLog_('GATE_IGNORED_UNAUTHORIZED', 'Non-whitelisted sender ignored silently (' + reason + ')', 'No reply sent; no AI call; ping ' + logged + ' this hour', sender, msgId, null);
else if (logged === 301) appendWebhookLog_('GATE_LOG_CAP_REACHED', 'More than 300 messages from this number in one hour; later ones are still ignored but not itemised', 'Count continues in cache only', sender, msgId, null);
const noteKey = 'GATE_NOTE_' + senderHash + '_' + reason;
if (!cache.get(noteKey)) {
cache.put(noteKey, '1', 3600);
securityEvent_('UNLISTED_SENDER_IGNORED', 'Unlisted number ' + logPhone_(sender) + ' messaged the bot and was ignored (' + reason + ')', sender, false);
}
};

if (cache.get(gateLockKey)) {
ignoreSilently('locked');
return; // No WhatsApp reply and no AI call.
}

// v19.70: only a plain TEXT message can open a session (a PIN in a photo/file caption never does), and when unlisted numbers
// have failed too often in total (many numbers guessing), every unlisted sender is ignored for the rest of the hour.
const globalGateFails = Number(cache.get('GATE_FAIL_GLOBAL') || 0);
const pinMatch = (String(msg && msg.type || '') === 'text' && !INBOUND_MEDIA_ && globalGateFails < 30) ? message.match(/^PIN\s+(\S{12,})$/i) : null;
let validPin = false;
if (pinMatch) {
const storedHash = prop_('FINANCIAL_PIN_HASH', true).toLowerCase();
validPin = safeEq_(sha256Hex_(pinMatch[1]).toLowerCase(), storedHash);
}

if (!validPin) {
let reason = 'no-session';
if (/^PIN\b/i.test(message)) {
reason = 'bad-pin';
const failures = Number(cache.get(gateFailKey) || 0) + 1;
cache.put(gateFailKey, String(failures), CFG.PIN_LOCK_SECONDS);
cache.put('GATE_FAIL_GLOBAL', String(globalGateFails + 1), 3600);
securityEvent_('GATE_PIN_FAILURE', 'Failed PIN attempt ' + failures + ' from unlisted ' + logPhone_(sender), sender, failures >= 3);
if (failures >= CFG.MAX_PIN_FAILURES) cache.put(gateLockKey, '1', CFG.PIN_LOCK_SECONDS);
}
ignoreSilently(reason);
return; // No WhatsApp reply and no AI call.
}
}

if (message.length > CFG.MAX_MESSAGE_CHARS) {
securityEvent_('WHATSAPP_MESSAGE_TOO_LONG', 'Oversized message from ' + logPhone_(sender), sender, true);
sendWhatsAppMessage_(sender, 'Message too long. Please send a shorter message.');
cache.put(dedupeKey, '1', 21600);
results.push({idHash:sha256Hex_(msgId).slice(0,12), status:'rejected-too-long'});
return;
}

// Never write the actual PIN into the message audit log.
if (!/^PIN\s+\S+$/i.test(message)) {
appendWebhookAudit_(sender, msg.type || 'unknown', msgId, parseNoteSave_(message) ? '[note: content not logged]' : message);
}

appendWebhookLog_('MESSAGE_PROCESSING_STARTED', 'Starting handleFamilyMessage_', 'type=' + String(msg.type || 'unknown') + '; textLength=' + message.length, sender, msgId, null);
handleFamilyMessage_(sender, message, ss, msgId, replyToId);
cache.put(dedupeKey, '1', 21600);
appendWebhookLog_('MESSAGE_PROCESSING_RETURNED', 'handleFamilyMessage_ returned without throwing', 'Handler completed; outbound delivery status is logged separately', sender, msgId, null);
results.push({idHash:sha256Hex_(msgId).slice(0,12), status:'processed'});
} catch (messageErr) {
logWebhookError_(messageErr, 'Per-message processing failed; message ID intentionally left eligible for retry', sender, msgId);
alertOwnerFailure_('WEBHOOK_MESSAGE_FAILED', 'A WhatsApp message could not be processed: ' + String(messageErr && messageErr.message || messageErr).slice(0, 150));
// v19.71: Meta does not retry a 200 response, so a listed sender is told to resend. Unlisted numbers still get nothing.
try { if (sender && isAllowedPhone_(sender)) sendWhatsAppMessage_(sender, '⚠️ Sorry, I could not process that message. Please send it again in a moment.'); } catch (caught_) { logCatch_('messageFailedNotice', caught_); }
results.push({idHash:msgId ? sha256Hex_(msgId).slice(0,12) : '', status:'failed'});
} finally {
if (ownsInflight && msgId) {
try { cache.remove('WA_INFLIGHT_' + sha256Hex_(msgId).slice(0, 40)); } catch (_) {}
}
}
});
appendWebhookLog_('WEBHOOK_BATCH_COMPLETE', 'Finished processing inbound messages array', 'count=' + messages.length + '; results=' + JSON.stringify(results), '', '', null);
return json_({status: results.some(function(r){return r.status === 'failed';}) ? 'partial' : 'success', results: results});
} catch (err) {
logWebhookError_(err, 'doPost(e) — webhook processing failed', typeof sender !== 'undefined' ? sender : '', typeof msgId !== 'undefined' ? msgId : '');

console.error(
'Webhook error: ' +
(err && err.stack ? err.stack : String(err))
);

return ContentService
.createTextOutput(JSON.stringify({
status: 'error',
message: 'Webhook processing failed'
}))
.setMimeType(ContentService.MimeType.JSON);
}
}

/** image / document messages: {id, mime, filename, caption} or null. */
function extractInboundMedia_(msg) {
const t = msg && msg.type;
const m = t === 'image' ? msg.image : t === 'document' ? msg.document : null;
if (!m || !m.id) return null;
return {id: String(m.id).slice(0, 200), mime: String(m.mime_type || '').toLowerCase().split(';')[0].trim(), filename: String(m.filename || '').slice(0, 120), caption: String(m.caption || '').trim().slice(0, 300)};
}

function extractMessage_(msg) {
if (msg.type === 'text' && msg.text &&
typeof msg.text.body === 'string') {
return msg.text.body.trim();
}

// Other media ingestion remains disabled.
return '';
}

