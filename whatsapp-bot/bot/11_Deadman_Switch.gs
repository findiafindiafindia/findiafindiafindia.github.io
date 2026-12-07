/* ========================================================================== */
/* DEAD-MAN'S SWITCH — silent; releases family information after N days of      */
/* no activity from the owner.                                                  */
/*                                                                              */
/* Behaviour: ANY message from the owner's number (expense, query, anything)    */
/* resets the timer. After DEADMAN_RELEASE_AFTER_DAYS (default 21) of total     */
/* silence, one approved template ("As requested by Asha - details are with     */
/* me. Query me anytime") is sent to each family member. No warnings or         */
/* check-ins are ever sent to the owner. When a family member then messages     */
/* the bot, they receive the sheet DEADMAN_RELEASE content (rows not marked NO).*/
/*                                                                              */
/* Property-driven (nothing to run in the editor):                             */
/*   DEADMAN_ENABLED=1, DEADMAN_OWNER_PHONE=<your number>,                      */
/*   WHATSAPP_TEMPLATE_DEADMAN_RELEASE=<approved template name, no variables>,  */
/*   DEADMAN_RECIPIENTS (optional; default = WHITELIST_PHONES minus the owner), */
/*   DEADMAN_RELEASE_AFTER_DAYS (21), DEADMAN_MAX_PAUSE_DAYS (90),              */
/*   WHATSAPP_TEMPLATE_DEADMAN_RELEASE_LANGUAGE (en),                           */
/*   WHATSAPP_TEMPLATE_DEADMAN_CANCEL (optional, no variables) + _LANGUAGE.     */
/* ========================================================================== */

const DAY_MS_ = 86400000;
const DEADMAN_SHEET_ = 'DEADMAN_RELEASE';

function deadmanConfig_() {
const num = function(name, def, min, max) {
const n = Number(prop_(name, false));
return Number.isFinite(n) && n >= min && n <= max ? n : def;
};
const owner = cleanPhone_(prop_('DEADMAN_OWNER_PHONE', false));
const explicit = String(prop_('DEADMAN_RECIPIENTS', false) || '').split(/[;,\s]+/).map(cleanPhone_).filter(Boolean);
const recipients = Array.from(new Set((explicit.length ? explicit : allowlist_()).filter(function(p) { return p && p !== owner; })));
const cfg = {
enabled: String(prop_('DEADMAN_ENABLED', false) || '').trim() === '1',
owner: owner,
recipients: recipients,
releaseAfterDays: num('DEADMAN_RELEASE_AFTER_DAYS', 21, 7, 365),
maxPauseDays: num('DEADMAN_MAX_PAUSE_DAYS', 90, 1, 365),
tplRelease: String(prop_('WHATSAPP_TEMPLATE_DEADMAN_RELEASE', false) || '').trim(),
tplCancel: String(prop_('WHATSAPP_TEMPLATE_DEADMAN_CANCEL', false) || '').trim(),
langRelease: String(prop_('WHATSAPP_TEMPLATE_DEADMAN_RELEASE_LANGUAGE', false) || 'en').trim() || 'en',
langCancel: String(prop_('WHATSAPP_TEMPLATE_DEADMAN_CANCEL_LANGUAGE', false) || 'en').trim() || 'en'
};
const problems = [];
if (!cfg.owner) problems.push('DEADMAN_OWNER_PHONE is not set');
if (!cfg.recipients.length) problems.push('No recipients (set DEADMAN_RECIPIENTS or add other numbers to WHITELIST_PHONES)');
if (!cfg.tplRelease) problems.push('WHATSAPP_TEMPLATE_DEADMAN_RELEASE is not set (the approved release template)');
cfg.problems = problems;
const warnings = [];
const allow = allowlist_();
cfg.recipients.forEach(function(p) { if (allow.indexOf(p) < 0) warnings.push(logPhone_(p) + ' is not in WHITELIST_PHONES: the bot ignores that number, so it cannot receive the details by replying'); });
if (cfg.owner && allow.indexOf(cfg.owner) < 0) warnings.push('Owner number is not in WHITELIST_PHONES (activity is still tracked, but the bot will not answer the owner)');
if (cfg.enabled && isDebugToSheet_()) warnings.push('WHATSAPP_DEBUG_TO_SHEET=1: the dead-man switch runs as a DRY RUN (nothing is really sent or saved, so nothing will be released). Set it to 0 for the real switch');
cfg.warnings = warnings;
return cfg;
}

function deadmanFreshState_(nowMs) {
return {lastAliveAt: nowMs, releasedAt: 0, releasedTo: [], servedTo: [], releaseTries: 0, pausedUntil: 0, createdAt: nowMs};
}

function deadmanStateExists_() {
return Boolean(props_().getProperty('DEADMAN_STATE'));
}

function deadmanLoadState_(nowMs) {
const raw = props_().getProperty('DEADMAN_STATE');
let st = null;
try { st = JSON.parse(raw || 'null'); } catch (caught_) { logCatch_('deadmanLoadState_', caught_); st = null; }
if (!st || !Number(st.lastAliveAt)) {
if (raw) {
// Corrupt (not merely missing) state: keep the evidence, alert, and restart the clock explicitly.
try {
props_().setProperty('DEADMAN_STATE_BACKUP', String(raw).slice(0, 8000));
securityEvent_('DEADMAN_STATE_CORRUPT', 'DEADMAN_STATE was unreadable; timer restarted, original saved in DEADMAN_STATE_BACKUP', 'system', false);
} catch (caught_) { logCatch_('deadmanLoadState_', caught_);}
st = deadmanFreshState_(nowMs);
try { props_().setProperty('DEADMAN_STATE', JSON.stringify(st)); PROPS_MEMO_ = null; } catch (caught_) { logCatch_('deadmanLoadState_', caught_);}
} else {
st = deadmanFreshState_(nowMs);
}
}
st.lastAliveAt = Number(st.lastAliveAt);
st.releasedTo = Array.isArray(st.releasedTo) ? st.releasedTo : [];
st.servedTo = Array.isArray(st.servedTo) ? st.servedTo : [];
st.pausedUntil = Number(st.pausedUntil) || 0;
st.releasedAt = Number(st.releasedAt) || 0;
st.releaseTries = Number(st.releaseTries) || 0;
return st;
}

function deadmanSaveState_(st) {
props_().setProperty('DEADMAN_STATE', JSON.stringify(st));
PROPS_MEMO_ = null;
}

/** When a pause ends, the silence clock restarts from the end of the pause. */
function deadmanNormalize_(st, nowMs) {
if (st.pausedUntil && nowMs >= st.pausedUntil) {
st.lastAliveAt = st.pausedUntil;
st.pausedUntil = 0;
}
return st;
}

/** Pure decision function (no I/O): RELEASE once silence reaches the limit, otherwise NONE. */
function deadmanDecide_(st, cfg, nowMs) {
if (st.releasedAt) return {action: 'NONE', reason: 'already released'};
if (st.pausedUntil && nowMs < st.pausedUntil) return {action: 'NONE', reason: 'paused'};
const silent = (nowMs - st.lastAliveAt) / DAY_MS_;
if (silent >= cfg.releaseAfterDays) return {action: 'RELEASE', silentDays: silent};
return {action: 'NONE', silentDays: silent};
}

/** Day-by-day dry run for the current configuration (no state, no sends). */
function deadmanSimulateSchedule_(cfg) {
const st = deadmanFreshState_(0);
const events = [];
for (let day = 1; day <= cfg.releaseAfterDays + 2; day++) {
const d = deadmanDecide_(st, cfg, day * DAY_MS_);
if (d.action === 'RELEASE') { events.push({day: day, action: 'RELEASE'}); break; }
}
return events;
}

/** Called from doPost for EVERY inbound message from the owner (any type counts as activity). */
function deadmanMarkAlive_(sender, messageText) {
try {
if (String(prop_('DEADMAN_ENABLED', false) || '').trim() !== '1') return;
const owner = cleanPhone_(prop_('DEADMAN_OWNER_PHONE', false));
if (!owner || cleanPhone_(sender) !== owner) return;
// DEADMAN STATUS is read-only with respect to pause and release; it only counts as activity otherwise.
const isStatus = /^\s*DEADMAN\s+STATUS\s*$/i.test(String(messageText || ''));
const lock = LockService.getScriptLock();
// Owner activity has priority: wait longer than any other dead-man operation (release never holds the lock while sending).
lock.waitLock(30000);
let rearmed = false;
try {
const now = now_().getTime();
const st = deadmanLoadState_(now);
const releasedBefore = st.releasedAt > 0;
if (isStatus && (releasedBefore || st.pausedUntil)) return;
// Skip the property write when nothing needs changing (at most one write per hour of activity).
const quiet = deadmanStateExists_() && !releasedBefore && !st.pausedUntil && (now - st.lastAliveAt) < 3600000;
if (!quiet) {
st.lastAliveAt = now;
st.pausedUntil = 0;
if (releasedBefore) { st.releasedAt = 0; st.releasedTo = []; st.servedTo = []; st.releaseTries = 0; rearmed = true; }
deadmanSaveState_(st);
}
} finally {
lock.releaseLock();
}
if (rearmed) {
securityEvent_('DEADMAN_CANCELLED', 'Owner became active after release; switch re-armed', sender, true);
deadmanSendCancelNotices_(deadmanConfig_(), null);
}
} catch (err) {
appendWebhookLog_('DEADMAN_MARK_ALIVE_ERROR', 'deadmanMarkAlive_ failed (non-fatal)', '', sender, '', err);
}
}

/** Optional "all fine" template to recipients who already received the release template. */
function deadmanSendCancelNotices_(cfg, only) {
if (!cfg.tplCancel) return;
(only || cfg.recipients).forEach(function(p) {
try { sendWhatsAppTemplate_(p, cfg.tplCancel, [], cfg.langCancel); }
catch (err) { appendWebhookLog_('DEADMAN_CANCEL_NOTICE_FAILED', 'Cancel notice failed', '', p, '', err); }
});
}

/**
* Sends the release template to every pending recipient. External calls are made WITHOUT holding the
* script lock, so owner activity is never blocked. Before each send the latest owner activity is
* re-read; if the owner has come back, the release stops. Each success is committed immediately.
* st: the state used for the decision. persist=false is a dry run (state is not saved).
*/
function deadmanReleaseLoop_(cfg, st, nowMs, persist) {
let accepted = 0, skippedClaimed = 0;
const decidedAliveAt = st.lastAliveAt;
const pending = cfg.recipients.filter(function(p) { return st.releasedTo.indexOf(p) < 0; });
for (let i = 0; i < pending.length; i++) {
const p = pending[i];
if (persist) {
const fresh = deadmanLoadState_(nowMs);
if (fresh.lastAliveAt > decidedAliveAt || (st.releasedAt > 0 && !fresh.releasedAt)) {
appendWebhookLog_('DEADMAN_RELEASE_ABORTED', 'Owner activity detected during release; remaining recipients not contacted', 'sent so far=' + accepted, '', '', null);
return accepted;
}
}
let ok = false;
// v19.63: per-recipient claim so two overlapping runs cannot both send to the same person.
const claimKey = 'DM_CLAIM_' + sha256Hex_(p).slice(0, 24);
if (persist) {
let claimed = true;
const cl = LockService.getScriptLock();
try { cl.waitLock(10000); if (CacheService.getScriptCache().get(claimKey)) claimed = false; else CacheService.getScriptCache().put(claimKey, '1', 300); } catch (caught_) { claimed = false; logCatch_('dead-man claim could not be verified, not sending now; next daily run retries', caught_); /* v19.66 */ } finally { try { cl.releaseLock(); } catch (_) {} }
if (!claimed) { skippedClaimed++; continue; }
}
try { ok = sendWhatsAppTemplate_(p, cfg.tplRelease, [], cfg.langRelease); }
catch (err) { appendWebhookLog_('DEADMAN_RELEASE_SEND_ERROR', 'Release template failed for one recipient', '', p, '', err); }
if (!ok && persist) { try { CacheService.getScriptCache().remove(claimKey); } catch (_) {} }
if (!ok) continue;
accepted++;
if (!persist) { st.releasedTo.push(p); if (!st.releasedAt) st.releasedAt = nowMs; continue; }
const lock = LockService.getScriptLock();
// v19.77: the template is already delivered. If the lock cannot be had, retry, and never throw out of the loop (that could lead to a second release next run).
let gotLock = false;
for (let attempt = 0; attempt < 3 && !gotLock; attempt++) { try { lock.waitLock(20000); gotLock = true; } catch (_) { Utilities.sleep(1500); } }
if (!gotLock) {
try { CacheService.getScriptCache().put(claimKey, '1', 21600); } catch (_) {} // hold the claim for 6 hours so this recipient is not sent to twice
securityEvent_('DEADMAN_STATE_SAVE_FAILED', 'Release was delivered to a recipient but the state could not be saved (busy lock). Delivery is not repeated for 6 hours; check DEADMAN STATUS.', 'system', true);
continue;
}
let ownerBack = false;
try {
const cur = deadmanLoadState_(nowMs);
if (cur.releasedTo.indexOf(p) < 0) cur.releasedTo.push(p);
if (!cur.releasedAt) cur.releasedAt = nowMs;
st.releasedTo = cur.releasedTo.slice();
st.releasedAt = cur.releasedAt;
if (cur.lastAliveAt > decidedAliveAt) {
// The owner became active while this send was in flight: the message cannot be recalled, so re-arm and tell recipients.
ownerBack = true;
cur.releasedAt = 0; cur.releasedTo = []; cur.servedTo = []; cur.releaseTries = 0;
}
deadmanSaveState_(cur);
} finally {
lock.releaseLock();
}
try { CacheService.getScriptCache().remove(claimKey); } catch (_) {} // committed to state: the state itself now prevents a resend
if (ownerBack) {
securityEvent_('DEADMAN_CANCELLED', 'Owner became active while the release was being sent; switch re-armed', 'system', true);
deadmanSendCancelNotices_(cfg, pending.slice(0, i + 1).filter(function(q) { return st.releasedTo.indexOf(q) >= 0 || q === p; }));
return accepted;
}
}
if (persist && accepted === 0 && skippedClaimed > 0 && skippedClaimed === pending.length) return accepted; // another run is delivering: not a failed attempt
if (persist) {
const lock2 = LockService.getScriptLock();
let gotLock2 = false;
for (let attempt = 0; attempt < 3 && !gotLock2; attempt++) { try { lock2.waitLock(20000); gotLock2 = true; } catch (_) { Utilities.sleep(1500); } }
if (gotLock2) {
try {
const cur2 = deadmanLoadState_(nowMs);
cur2.releaseTries = (cur2.releaseTries || 0) + 1;
deadmanSaveState_(cur2);
st.releaseTries = cur2.releaseTries;
} finally {
lock2.releaseLock();
}
} else {
st.releaseTries = (st.releaseTries || 0) + 1; // v19.77: could not save the counter (busy lock); the next daily check tries again
}
} else {
st.releaseTries = (st.releaseTries || 0) + 1;
}
if (accepted === 0 && pending.length > 0 && persist) {
// Nothing was accepted: keep retrying at every daily check (never stop silently) and alert the whitelisted contacts each time.
securityEvent_('DEADMAN_RELEASE_FAILED', 'Release template was accepted for 0 of ' + pending.length + ' recipients (attempt ' + st.releaseTries + '); it is retried at the next daily check', 'system', st.releaseTries <= 3 || st.releaseTries % 7 === 0);
} else {
securityEvent_((persist && !templatePreviewMode_()) ? 'DEADMAN_RELEASED' : 'DEADMAN_DRY_RUN_PREVIEW', 'Release template accepted for ' + accepted + '/' + pending.length + ' recipients (attempt ' + st.releaseTries + ')', 'system', false);
}
return accepted;
}

/** Core runner. persist=false is a dry run: sends/previews happen but state is not saved. */
function deadmanRunCheckAt_(nowMs, persist) {
const cfg = deadmanConfig_();
const report = {enabled: cfg.enabled, persist: persist, decision: null, problems: cfg.problems};
if (!cfg.enabled) return report;
if (cfg.problems.length) {
appendWebhookLog_('DEADMAN_CONFIG_INVALID', 'Dead-man switch is enabled but misconfigured; nothing will be sent', cfg.problems.join('; '), '', '', new Error('Invalid dead-man configuration'));
return report;
}
// Decide under the lock (fast, no external calls); send outside it.
let st, d, retryOnly = false, stillPendingAlert = '';
const lock = LockService.getScriptLock();
lock.waitLock(20000);
try {
st = deadmanNormalize_(deadmanLoadState_(nowMs), nowMs);
if (st.releasedAt) {
const pendingLeft = cfg.recipients.filter(function(p) { return st.releasedTo.indexOf(p) < 0; });
retryOnly = true;
d = {action: 'NONE', reason: 'released; retry pending=' + pendingLeft.length};
if (!pendingLeft.length) { report.decision = d; return report; }
// v19.63: never stop retrying; after every 30th failed attempt the owner is told again (sent after the lock is released).
if (st.releaseTries >= 30 && st.releaseTries % 30 === 0 && persist) stillPendingAlert = 'Dead-man release still not delivered to ' + pendingLeft.length + ' recipient(s) after ' + st.releaseTries + ' attempts. It keeps retrying daily. Check WhatsApp templates and numbers.';
} else {
d = deadmanDecide_(st, cfg, nowMs);
appendWebhookLog_('DEADMAN_CHECK', 'Daily dead-man evaluation', 'action=' + d.action + '; silentDays=' + (d.silentDays != null ? d.silentDays.toFixed(1) : 'n/a') + '; persist=' + persist + (d.reason ? '; reason=' + d.reason : ''), '', '', null);
if (persist) deadmanSaveState_(st);
}
} finally {
lock.releaseLock();
}
report.decision = d;
if (stillPendingAlert) alertOwnerFailure_('DEADMAN_RELEASE_STILL_PENDING', stillPendingAlert);
if (retryOnly || d.action === 'RELEASE') deadmanReleaseLoop_(cfg, st, nowMs, persist);
return report;
}

/** Daily trigger handler (installed automatically while DEADMAN_ENABLED=1). Debug mode = dry run. */
function deadmanDailyCheck() {
try {
const dmResult = deadmanRunCheckAt_(now_().getTime(), !isDebugToSheet_());
triggerOk_('deadmanDailyCheck');
return dmResult;
} catch (err) {
appendWebhookLog_('DEADMAN_CHECK_FATAL', 'deadmanDailyCheck failed', '', '', '', err);
alertOwnerFailure_('DEADMAN_CHECK_FAILED', 'The daily dead-man check failed: ' + String(err && err.message || err).slice(0, 150));
throw err;
}
}

/** Keeps the daily trigger in sync with DEADMAN_ENABLED (checked at most hourly from doGet/doPost). */
function ensureDeadmanTrigger_() {
try {
const cache = CacheService.getScriptCache();
if (cache.get('DM_TRIG_SYNC')) return;
const enabled = String(prop_('DEADMAN_ENABLED', false) || '').trim() === '1';
const existing = ScriptApp.getProjectTriggers().filter(function(t) { return t.getHandlerFunction() === 'deadmanDailyCheck'; });
if (enabled && !existing.length) ScriptApp.newTrigger('deadmanDailyCheck').timeBased().everyDays(1).atHour(10).inTimezone(IST_TZ_).create();
if (!enabled && existing.length) existing.forEach(function(t) { ScriptApp.deleteTrigger(t); });
if (enabled) {
ensureDeadmanReleaseSheet_(spreadsheet_());
// Start the silence clock when the switch is first enabled (not at the first daily check).
if (!deadmanStateExists_()) deadmanSaveState_(deadmanFreshState_(now_().getTime()));
}
cache.put('DM_TRIG_SYNC', '1', 3600);
} catch (err) {
console.warn('ensureDeadmanTrigger_ failed: ' + String(err && err.message || err));
try { appendWebhookLog_('DEADMAN_TRIGGER_INSTALL_FAILED', 'Could not create or verify the daily dead-man trigger', '', '', '', err); } catch (caught_) { logCatch_('ensureDeadmanTrigger_', caught_);}
}
}

function ensureDeadmanReleaseSheet_(ss) {
let sh = ss.getSheetByName(DEADMAN_SHEET_);
if (sh) return sh;
sh = ss.insertSheet(DEADMAN_SHEET_);
sh.appendRow(['Order', 'Title', 'Message', 'Active']);
sh.appendRow([1, 'Who to call first', 'Example: Call ... (replace this text, then set Active to YES)', 'NO']);
sh.appendRow([2, 'Where the documents are', 'Example: Original policies and property papers are in ... (replace this text, then set Active to YES)', 'NO']);
return sh;
}

/** Text the family receives. Every row with a Message is included unless Active is NO. */
function deadmanBuildDetails_(cfg) {
const sh = spreadsheet_().getSheetByName(DEADMAN_SHEET_);
const items = [];
if (sh && sh.getLastRow() >= 2) {
sh.getRange(2, 1, sh.getLastRow() - 1, 4).getDisplayValues().forEach(function(r, i) {
if (String(r[3] || '').trim().toUpperCase() === 'NO') return;
const msg = String(r[2] || '').trim();
if (!msg) return;
items.push({order: Number(r[0]) || (1000 + i), title: String(r[1] || '').trim(), msg: msg});
});
}
items.sort(function(a, b) { return a.order - b.order; });
const lines = ['🔔 Information left by ' + ownerDisplayName_() + ' for the family', ''];
if (!items.length) lines.push('No written details have been configured yet. Please contact the other family members.');
items.forEach(function(it, i) { lines.push((i + 1) + '. ' + (it.title ? it.title + '\n' : '') + it.msg, ''); });
const url = getFamilyDecryptorUrl_();
if (url) lines.push('🔐 Family password decrypter:\n' + url, '');
return lines.join('\n').trim();
}

function deadmanChunk_(text, size) {
const out = [];
let rest = String(text);
while (rest.length > size) {
let cut = rest.lastIndexOf('\n', size);
if (cut < size * 0.5) cut = size;
out.push(rest.slice(0, cut).trim());
rest = rest.slice(cut).trim();
}
if (rest) out.push(rest);
return out;
}

/**
* After a release, a family member's first message to the bot (the template says "Query me anytime")
* delivers the details. Sending DETAILS at any time repeats them. Returns true only when the message
* was the DETAILS keyword; any other message continues through normal processing afterwards.
*/
function deadmanHandleRecipientMessage_(sender, text) {
if (String(prop_('DEADMAN_ENABLED', false) || '').trim() !== '1') return false;
const phone = cleanPhone_(sender);
const owner = cleanPhone_(prop_('DEADMAN_OWNER_PHONE', false));
if (!phone || phone === owner) return false;
const isKeyword = /^DETAILS$/i.test(String(text || '').trim());
const st = deadmanLoadState_(now_().getTime());
if (!st.releasedAt) return false;
const cfg = deadmanConfig_();
if (cfg.recipients.indexOf(phone) < 0) return false;
if (!isKeyword && st.servedTo.indexOf(phone) >= 0) return false;
// Mark as served ONLY when every chunk was accepted by WhatsApp; otherwise stay pending so the next message retries.
let allSent = true;
deadmanChunk_(deadmanBuildDetails_(cfg), 3000).forEach(function(c) {
if (!allSent) return;
if (sendWhatsAppMessage_(sender, c) !== true) allSent = false;
});
if (!allSent) {
appendWebhookLog_('DEADMAN_DETAILS_SEND_FAILED', 'Release details were not fully accepted by WhatsApp; recipient stays pending', '', sender, '', new Error('Dead-man details delivery incomplete'));
return isKeyword;
}
const lock = LockService.getScriptLock();
lock.waitLock(10000);
try {
const cur = deadmanLoadState_(now_().getTime());
if (cur.servedTo.indexOf(phone) < 0) {
cur.servedTo.push(phone);
if (cur.releasedTo.indexOf(phone) < 0) cur.releasedTo.push(phone);
deadmanSaveState_(cur);
}
} finally {
lock.releaseLock();
}
securityEvent_('DEADMAN_DETAILS_ACCESSED', 'Release details sent to ' + logPhone_(sender), sender, true);
return isKeyword;
}

function deadmanActiveRowCount_() {
const sh = spreadsheet_().getSheetByName(DEADMAN_SHEET_);
if (!sh || sh.getLastRow() < 2) return 0;
return sh.getRange(2, 1, sh.getLastRow() - 1, 4).getDisplayValues().filter(function(r) {
return String(r[2] || '').trim() && String(r[3] || '').trim().toUpperCase() !== 'NO';
}).length;
}

function deadmanStatusText_() {
const cfg = deadmanConfig_();
const now = now_().getTime();
const st = deadmanLoadState_(now);
const fmtDate = function(ms) { return Utilities.formatDate(new Date(ms), IST_TZ_, 'd MMM yyyy'); };
const lines = ['🛡️ Dead-man switch: ' + (cfg.enabled ? 'ENABLED' : 'DISABLED')];
if (cfg.problems.length) lines.push('⚠️ Setup problems: ' + cfg.problems.join('; '));
if (cfg.warnings.length) lines.push('ℹ️ ' + cfg.warnings.join('; '));
if (cfg.enabled && deadmanActiveRowCount_() === 0) lines.push('⚠️ Sheet ' + DEADMAN_SHEET_ + ' has no active information (rows need a Message and Active not NO). The family would receive nothing useful.');
const silent = (now - st.lastAliveAt) / DAY_MS_;
lines.push('Last activity: ' + fmtDate(st.lastAliveAt) + ' (' + silent.toFixed(1) + ' days ago)');
if (st.releasedAt) lines.push('🚨 RELEASED on ' + fmtDate(st.releasedAt) + ': template accepted for ' + st.releasedTo.length + ' of ' + cfg.recipients.length + ' recipients; details delivered to ' + st.servedTo.length + '. Send any message other than DEADMAN STATUS to cancel and re-arm.');
else if (st.pausedUntil > now) lines.push('⏸️ Paused until ' + fmtDate(st.pausedUntil));
else lines.push('Release in about ' + Math.max(0, cfg.releaseAfterDays - silent).toFixed(1) + ' days if there is no activity (limit ' + cfg.releaseAfterDays + ' days). Any message from you resets it.');
lines.push('Recipients: ' + (cfg.recipients.map(maskPhone_).join(', ') || 'none'));
return lines.join('\n');
}

/** Owner-only commands: PAUSE <days> (e.g. long hospital stay or trip) and DEADMAN STATUS. */
function deadmanHandleOwnerMessage_(sender, text) {
const t = String(text || '').trim();
if (!/^(PAUSE\s+\d{1,3}|DEADMAN\s+STATUS)$/i.test(t)) return false;
if (String(prop_('DEADMAN_ENABLED', false) || '').trim() !== '1') return false;
const owner = cleanPhone_(prop_('DEADMAN_OWNER_PHONE', false));
if (!owner || cleanPhone_(sender) !== owner) return false;
const pause = t.match(/^PAUSE\s+(\d{1,3})$/i);
if (pause) {
const cfg = deadmanConfig_();
const days = Math.max(1, Math.min(cfg.maxPauseDays, Number(pause[1])));
const lock = LockService.getScriptLock();
lock.waitLock(5000);
try {
const now = now_().getTime();
const st = deadmanLoadState_(now);
st.pausedUntil = now + days * DAY_MS_;
deadmanSaveState_(st);
sendWhatsAppMessage_(sender, '⏸️ Dead-man timer paused for ' + days + ' day(s), until ' + Utilities.formatDate(new Date(st.pausedUntil), IST_TZ_, 'd MMM yyyy') + '. The silence clock restarts after that. Any other message from you cancels the pause.');
securityEvent_('DEADMAN_PAUSED', 'Owner paused dead-man timer for ' + days + ' days', sender, false);
} finally {
lock.releaseLock();
}
return true;
}
sendWhatsAppMessage_(sender, deadmanStatusText_());
return true;
}

function testDeadmanTimeline_() {
const cfg = {releaseAfterDays: 21};
assertEq_('default schedule', deadmanSimulateSchedule_(cfg).map(function(e) { return e.day + ':' + e.action; }).join(','), '21:RELEASE');
const st = deadmanFreshState_(0);
assertEq_('day 20 none', deadmanDecide_(st, cfg, 20.9 * DAY_MS_).action, 'NONE');
assertEq_('day 21 release', deadmanDecide_(st, cfg, 21 * DAY_MS_).action, 'RELEASE');
const p = deadmanFreshState_(0);
p.pausedUntil = 60 * DAY_MS_;
assertEq_('paused', deadmanDecide_(p, cfg, 50 * DAY_MS_).action, 'NONE');
deadmanNormalize_(p, 61 * DAY_MS_);
assertEq_('clock restarted', p.lastAliveAt, 60 * DAY_MS_);
assertEq_('no instant release after pause', deadmanDecide_(p, cfg, 61 * DAY_MS_).action, 'NONE');
const a = deadmanFreshState_(40 * DAY_MS_);
assertEq_('fresh after activity', deadmanDecide_(a, cfg, 60 * DAY_MS_).action, 'NONE');
assertEq_('release 21d after activity', deadmanDecide_(a, cfg, 61 * DAY_MS_).action, 'RELEASE');
return true;
}

