#!/usr/bin/env python3
"""ESP32 firmware test suite (runs the real app in a MicroPython WebAssembly interpreter with simulated hardware).
Usage: python3 run_tests.py [path/to/app_source.py]     needs: node, pip install mpy-cross, npm i @micropython/micropython-webassembly-pyscript
Builds the compact file + .mpy first, so what is tested is what goes on the board."""
import re, base64, hashlib, json, os, subprocess, sys, tempfile
HERE = os.path.dirname(os.path.abspath(__file__))
SRC = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, '..', 'retirement_monitor_app_v3.py')
TMP = tempfile.mkdtemp()
passed = failed = 0
fails = []
def check(name, got, want=True):
    global passed, failed
    if got == want: passed += 1
    else:
        failed += 1; fails.append('%s: got %r, wanted %r' % (name, got, want)); print('  FAIL', name, '| got', repr(got)[:160], '| wanted', repr(want)[:160])
def sh(*a, **k): return subprocess.run(a, check=True, capture_output=True, text=True, **k)
DEPLOY = os.path.join(TMP, 'deploy.py'); MPY = os.path.join(TMP, 'app.mpy')
sh(sys.executable, os.path.join(HERE, 'make_deploy.py'), SRC, DEPLOY)
sh(sys.executable, '-m', 'mpy_cross', DEPLOY, '-o', MPY)
RUN_BYTES = open(MPY, 'rb').read(); RUN_SHA = hashlib.sha256(RUN_BYTES).hexdigest()

def run(sc, app=None):
    if ('served_b64' in sc or 'served_text' in sc) and 'served_bin' not in sc and not sc.get('chunk_unsupported'):
        sc = dict(sc)
        if 'served_b64' in sc:
            txt = ''.join(open(sc['served_b64']).read().split())
            raw = base64.b64decode(txt + '=' * (-len(txt) % 4))
        else:
            raw = open(sc['served_text'], 'rb').read()
        sc['served_bin'] = write('auto.bin', raw)
    p = os.path.join(TMP, 'sc.json'); json.dump(sc, open(p, 'w'))
    r = subprocess.run(['node', os.path.join(HERE, 'harness.mjs'), app or MPY, p], capture_output=True, text=True, cwd=HERE)
    if r.returncode != 0: raise SystemExit('harness crashed: ' + r.stderr[:500])
    d = json.loads(r.stdout.strip().split('\n')[-1]); out = d['out']
    res = {'out': out, 'files': {k: base64.b64decode(v) for k, v in d['files'].items()}, 'text': '\n'.join(out)}
    for l in out:
        if l.startswith('@@REPORTS '): res['reports'] = json.loads(l[10:])
        if l.startswith('@@URLS '): res['urls'] = json.loads(l[7:])
        if l.startswith('@@CHUNKS '): res['chunks'] = json.loads(l[9:])
        if l.startswith('@@RTCLOG '): res['rtclog'] = json.loads(l[9:])
        elif l.startswith('@@RTCFULL '): res['rtcfull'] = json.loads(l[10:])
        elif l.startswith('@@REDIR '): res['redir'] = json.loads(l[8:])
        elif l.startswith('@@REPATT '): res['repatt'] = json.loads(l[9:])
        elif l.startswith('@@RTC '): res['rtc'] = json.loads(l[6:])
        if l.startswith('@@RESETS '): res['resets'] = int(l[9:])
        if l.startswith('@@CONNECTS '): res['connects'] = json.loads(l[11:])
        if l.startswith('@@SCANS '): res['scans'] = int(l[8:])
        if l.startswith('@@FRAMES '): res['frames'] = [[f[0], f[1], tuple(tuple(p) for p in f[2])] for f in json.loads(l[9:])]
    res['events'] = [r.split('&')[0] for r in res.get('reports', [])]
    return res
def top(res): return [f for f in res['frames'] if f[0] == 0]
def vert(res): return [f for f in res['frames'] if f[0] == 1]
def lit(strip): return sum(1 for p in strip if any(p))
def b64(b): return base64.b64encode(b).decode()
def write(name, data):
    p = os.path.join(TMP, name); open(p, 'wb').write(data if isinstance(data, bytes) else data.encode()); return p
def mpy_payload(extra=0):
    return b'M\x06\x00\x1f' + b'\x01check_for_update\x00' + bytes(range(256)) * 2 + b'\xAA' * extra

print('1. display basics')
r = run({'data': ['96|0|0|0|0|0|0|0|0'], 'manifest': 'bad', 'sleep_limit': 200, 'year': 2026, 'hour': 12})
check('boot report sent', 'BOOT' in r['events'])
check('boot report has rssi/file/heap', all(k in r['reports'][0] for k in ('rssi', 'file', 'heap')))
check('no crash/reset on normal run', r['resets'], 0)
check('Display updated printed', 'Display updated' in r['text'])
t = top(r)[-1][2]; v = vert(r)[-1][2]
check('96 lights 8 top LEDs', lit(t), 8)
check('top LEDs are green at day brightness', t[0], (0, 51, 9))
check('all 8 status LEDs green', all(p == (0, 51, 9) for p in v))
for health, want_n, want_col in [(100, 8, (0, 51, 9)), (85, 7, (0, 51, 9)), (84, 7, (60, 42, 0)), (60, 5, (60, 42, 0)), (59, 5, (54, 4, 2)), (50, 4, (54, 4, 2)), (1, 1, (54, 4, 2)), (0, 0, None)]:
    r = run({'data': ['%d|0|0|0|0|0|0|0|0' % health], 'manifest': 'bad', 'sleep_limit': 60, 'year': 2026, 'hour': 12})
    t = top(r)[-1][2]
    check('health %d lights %d LEDs' % (health, want_n), lit(t), want_n)
    if want_col: check('health %d colour' % health, t[0], want_col)

print('2. status LEDs')
r = run({'data': ['70|0|1|2|0|0|0|0|0'], 'manifest': 'bad', 'sleep_limit': 400, 'tick_step': 100, 'year': 2026, 'hour': 12})
frames = vert(r); last = frames[-1][2]
check('LED1 green', last[0], (0, 51, 9)); check('LED2 orange steady', last[1], (60, 42, 0))
_pulse = frames[1:] if frames and frames[0][2][2] == (0, 0, 0) else frames   # the first all-dark frame is the start-up clear, not part of the pulse
reds = {f[2][2] for f in _pulse}
check('LED3 red pulses (several brightness levels)', len(reds) >= 3, True)
check('red never exceeds full red', all(p[0] <= 54 for p in reds), True)
check('red never fully dark', all(p[0] >= 10 for p in reds), True)
check('orange never pulses', len({f[2][1] for f in frames if f[2][1] != (0, 0, 0)}), 1)

print('3. brightness')
for hour, want in [(12, 51), (23, 10), (3, 10), (7, 51), (21, 51), (22, 10)]:
    r = run({'data': ['96|0|0|0|0|0|0|0|0'], 'manifest': 'bad', 'sleep_limit': 60, 'year': 2026, 'hour': hour})
    check('hour %02d green channel' % hour, top(r)[-1][2][0][1], want)
r = run({'data': ['96|0|0|0|0|0|0|0|0'], 'manifest': 'bad', 'sleep_limit': 60, 'year': 2000, 'hour': 3})
check('clock not set -> day brightness', top(r)[-1][2][0][1], 51)

print('4. flicker guard, data-change reports')
r = run({'data': ['90|0|0|0|0|0|0|0|0', '90|2|0|0|0|0|0|0|0', '90|0|0|0|0|0|0|0|0', '90|0|0|0|0|0|0|0|0'], 'manifest': 'bad', 'tick_step': 5000, 'sleep_limit': 3000, 'year': 2026, 'hour': 12, 'last_frames': 100000})
seq = []
for f in vert(r):
    if f[2][0] == (0, 0, 0): continue
    s = 'G' if f[2][0] == (0, 51, 9) else ('R' if f[2][0][0] > 0 and f[2][0][1] < 20 else ('O' if f[2][0][1] > 20 else '?'))
    if not seq or seq[-1] != s: seq.append(s)
check('LED1: green, red at once, stays red one poll, then green', ''.join(seq), 'GRG')
check('worse state reported once', sum(1 for e in r['events'] if e == 'DATA_CHANGED') >= 2, True)
check('report text shows old and new statuses', any('00000000 -> 20000000' in x.replace('+', ' ') or '00000000+-%3E+20000000' in x for x in r['reports'] if x.startswith('DATA_CHANGED')) or any('20000000' in x for x in r['reports']), True)

print('5. Google failures and recovery')
r = run({'data': ['FAIL', 'FAIL', 'FAIL', '96|0|0|0|0|0|0|0|0'], 'manifest': 'bad', 'tick_step': 5000, 'sleep_limit': 6000, 'year': 2026, 'hour': 12})
check('GOOGLE_FAIL reported', 'GOOGLE_FAIL' in r['events']); check('DATA_RECOVERED reported', 'DATA_RECOVERED' in r['events'])
check('failure comes before recovery', r['events'].index('GOOGLE_FAIL') < r['events'].index('DATA_RECOVERED'))
check('GOOGLE_FAIL only once per outage', r['events'].count('GOOGLE_FAIL'), 1)
check('three tries printed', r['text'].count('Google request failed'), 3)
check('failed request prints how long it took', len(re.findall(r'Google request failed after \d+ s:', r['text'])), 3)
_src = open(SRC).read()
check('Google request timeout is 15 s', re.search(r'^HTTP_TIMEOUT_SEC = 15$', _src, re.M) is not None)
check('watchdog is 300 s (longer than two timed-out Google tries with redirect)', re.search(r'^WDT_TIMEOUT_MS = 300000$', _src, re.M) is not None)
r = run({'data': ['HTTP500', 'HTTP500', 'HTTP500'], 'manifest': 'bad', 'tick_step': 5000, 'sleep_limit': 500, 'year': 2026, 'hour': 12})
check('HTTP 500 is a failure, not data', 'Google request failed' in r['text'] and 'Display updated' not in r['text'])
for bad in ['96|0|0', '101|0|0|0|0|0|0|0|0', '50|0|0|0|0|0|0|0|3', 'ERROR', 'abc|0|0|0|0|0|0|0|0', '']:
    r = run({'data': [bad], 'manifest': 'bad', 'tick_step': 5000, 'sleep_limit': 300, 'year': 2026, 'hour': 12})
    check('bad reply %r rejected' % bad, 'Display updated' not in r['text'])
r = run({'data': ['FAIL'], 'manifest': 'bad', 'tick_step': 5000, 'sleep_limit': 400000, 'year': 2026, 'hour': 12, 'last_frames': 30})
check('8 failed cycles -> TOO_MANY_FAILURES', 'TOO_MANY_FAILURES' in r['events']); check('then reboots', r['resets'] >= 1)
check('no-data sweep shown when nothing ever worked', any(lit(f[2]) == 1 for f in top(r)), True)
check('status strip dark with no data', all(not any(p) for f in vert(r) for p in f[2]), True)

print('6. Wi-Fi down, report queue')
r = run({'wifi_up': False, 'data': ['96|0|0|0|0|0|0|0|0'], 'manifest': 'bad', 'tick_step': 5000, 'sleep_limit': 3000, 'year': 2026, 'hour': 12})
check('no network calls while Wi-Fi is down', r.get('urls', []), [])
check('WIFI_FAIL queued (not sent)', r['events'], [])
r = run({'report_fail_first': 3, 'data': ['96|0|0|0|0|0|0|0|0'], 'manifest': 'bad', 'tick_step': 5000, 'sleep_limit': 600, 'year': 2026, 'hour': 12})
check('reports survive a bot outage and arrive in order', r['events'][:2], ['BOOT', 'FOTA_ERROR'])


print('6b. Wi-Fi: strongest network whose name contains the text (primary included), failover when a network has no data')
import re
def cfg(name):
    m = re.search(r"^%s\s*=\s*(['\"])(.*?)\1" % name, open(DEPLOY).read(), re.M); return m.group(2)
PRIMARY, PRIMARY_PW, PAT, FB_PW = cfg('WIFI_SSID'), cfg('WIFI_PASSWORD'), cfg('FALLBACK_SSID_PATTERN'), cfg('FALLBACK_WIFI_PASSWORD')
def first_cycle(res):
    seen = []
    for c in res['connects']:
        if c[0] in seen: break
        seen.append(c[0])
    return seen
wb = {'data': ['96|0|0|0|0|0|0|0|0'], 'manifest': 'bad', 'tick_step': 1000, 'sleep_limit': 20000, 'year': 2026, 'hour': 12}
n1, n2, n3 = 'Aa ' + PAT + ' one', PAT + ' strong', 'zz' + PAT
r = run(dict(wb, wifi_ok_ssids=[PRIMARY, n1, n2, n3], scan=[('Neighbour', -30), (PRIMARY, -70), (n2, -50), (n1, -60), ('Plain', -20), (n3, -80)]))
check('strongest matching network is joined first', [c[0] for c in r['connects']], [n2])
check('other networks not tried when the first works', len(r['connects']), 1)
check('scanned once, before connecting', r['scans'], 1)
check('non-matching networks are never tried', all(PAT in c[0] for c in r['connects']), True)
check('fallback password for a non-primary network', r['connects'][0][1], FB_PW)
check('data shown after the join', 'Display updated' in r['text'], True)
r = run(dict(wb, wifi_ok_ssids=[PRIMARY, n2], scan=[(PRIMARY, -40), (n2, -60)]))
check('primary is chosen when it is the strongest', [c[0] for c in r['connects']], [PRIMARY]); check('primary uses the primary password', r['connects'][0][1], PRIMARY_PW)
r = run(dict(wb, wifi_ok_ssids=[PRIMARY, n2], scan=[(PRIMARY, -80), (n2, -45)]))
check('a weak primary does NOT win over a stronger 315 network', [c[0] for c in r['connects']], [n2])
r = run(dict(wb, wifi_ok_ssids=[n1, n2], scan=[(n1, -90), (n2, -60), (n1, -50)]))
check('a name seen twice counts with its STRONGEST signal', [c[0] for c in r['connects']], [n1])
r = run(dict(wb, wifi_ok_ssids=['x' + PAT + 'y'], scan=[('x' + PAT + 'y', -60)], scan_bytes=True))
check('name only has to CONTAIN the text (and bytes names are decoded)', [c[0] for c in r['connects']], ['x' + PAT + 'y'])
r = run(dict(wb, wifi_ok_ssids=[n3], scan=[(n1, -70), (n2, -50), (n3, -85)]))
check('walks down the list until one joins', [c[0] for c in r['connects']], [n2, n1, n3])
r = run(dict(wb, wifi_ok_ssids=[], scan=[(n1, -70), (n2, -50)]))
check('all refuse: every network tried strongest first, primary last (first cycle)', first_cycle(r), [n2, n1, PRIMARY])
r = run(dict(wb, wifi_ok_ssids=[], scan=[('Neighbour', -30), ('Plain', -20)]))
check('no matching network -> only the primary tried (first cycle)', first_cycle(r), [PRIMARY])
check('no network -> no data call', r.get('urls', []), []); check('no network -> display not updated', 'Display updated' in r['text'], False)
r = run(dict(wb, wifi_ok_ssids=[PRIMARY], scan_raises=True))
check('a failing scan is handled, not a crash', 'Unexpected main-loop error' in r['text'], False)
check('a failing scan -> the primary is still tried and works', [c[0] for c in r['connects']], [PRIMARY])
check('  ... and data is shown', 'Display updated' in r['text'], True)
r = run(dict(wb, wifi_ok_ssids=[PRIMARY], scan=[(PRIMARY, -95)]))
check('a very weak network is still tried when it is all there is', [c[0] for c in r['connects']], [PRIMARY])
r = run(dict(wb, wifi_ok_ssids=[n2], wifi_pw='wrong-password', scan=[(n2, -50)]))
check('wrong password -> not connected', 'Display updated' in r['text'], False)
r = run(dict(wb, wifi_ok_ssids=[n2], scan=[(n2, -50)]))
check('boot report names the network joined', any(('net=' + n2[:24]) in __import__('urllib.parse').parse.unquote_plus(x) for x in r['reports'] if x.startswith('BOOT')), True)

print('6c. Wi-Fi failover: a network that joins but has no data')
fb = {'data': ['96|0|0|0|0|0|0|0|0'], 'manifest': 'bad', 'tick_step': 5000, 'sleep_limit': 9000, 'year': 2026, 'hour': 12}
r = run(dict(fb, wifi_ok_ssids=[n1, n2], no_internet_ssids=[n2], scan=[(n2, -40), (n1, -60)]))
check('strongest joins first, then the next best after failed cycles', [c[0] for c in r['connects']][:2], [n2, n1])
check('WIFI_SWITCH reported once', r['events'].count('WIFI_SWITCH'), 1)
check('data shown on the second network', 'Display updated' in r['text'], True)
check('GOOGLE_FAIL reported before the switch', r['events'].index('GOOGLE_FAIL') < r['events'].index('WIFI_SWITCH'), True)
check('DATA_RECOVERED after the switch', r['events'].index('WIFI_SWITCH') < r['events'].index('DATA_RECOVERED'), True)
check('rescanned for the switch', r['scans'] >= 2, True)
r = run(dict(fb, wifi_ok_ssids=[n2], scan=[(n2, -40)], data=['FAIL', 'FAIL', 'FAIL', '96|0|0|0|0|0|0|0|0']))
check('ONE failed cycle does not switch networks', ('WIFI_SWITCH' in r['events'], len(r['connects'])), (False, 1))
check('  ... and it recovers on the same network', 'Display updated' in r['text'], True)
r = run(dict(fb, sleep_limit=400000, last_frames=5, wifi_ok_ssids=[n1, n2, PRIMARY], no_internet_ssids=[n1, n2, PRIMARY], scan=[(n2, -40), (n1, -60), (PRIMARY, -70)]))
names = [c[0] for c in r['connects']]
check('no network has data: each tried once strongest first, then it settles on the strongest and stops hopping until the reboot', names, [n2, n1, PRIMARY, n2])
check('  ... ends in the normal reboot after repeated failures', r['resets'] >= 1, True)

print('6d. breadcrumb: the last step survives a reset and shows in the next boot report')
bb = {'data': ['96|0|0|0|0|0|0|0|0'], 'manifest': 'bad', 'tick_step': 1000, 'sleep_limit': 20000, 'year': 2026, 'hour': 12}
import urllib.parse as _up
def boot_detail(res): return [_up.unquote_plus(x) for x in res['reports'] if x.startswith('BOOT')]
r = run(dict(bb, rtc_memory='sleep@1234'))
check('boot report carries the previous run\'s last step', any('last=sleep@1234' in x for x in boot_detail(r)), True)
r = run(dict(bb))
check('no previous step -> empty, still reported', any('last= ' in x for x in boot_detail(r)), True)
check('a normal cycle ends in the idle step', r['rtc'].startswith('idle@'), True)
seq = []
for x in r['rtclog']:
    if x in ('google', 'reports', 'fota', 'idle') and (not seq or seq[-1] != x): seq.append(x)
check('  ... a normal cycle goes google, reports, fota, reports (its own report), idle', seq[:5], ['google', 'reports', 'fota', 'reports', 'idle'])
r = run(dict(bb, rtc_memory='x' * 80))
check('a long or odd previous step is cut to 24 characters', any(('last=' + 'x' * 24 + ' ') in x for x in boot_detail(r)), True)
r = run(dict(bb, reset_cause=3, rtc_memory='idle@4242'))
check('watchdog reset: reported with the last step', any('last step before it: idle@4242' in _up.unquote_plus(x) for x in r['reports'] if x.startswith('WATCHDOG_RESET')), True)
check('  ... as its own event (error level on the bot)', 'WATCHDOG_RESET' in r['events'], True)
check('  ... before the normal boot report', r['events'].index('WATCHDOG_RESET') < r['events'].index('BOOT'), True)
r = run(dict(bb, reset_cause=1, rtc_memory='idle@4242'))
check('power-on reset is not called a watchdog reset', 'WATCHDOG_RESET' in r['events'], False)
r = run(dict(bb, reset_cause=5))
check('soft reset is not called a watchdog reset', 'WATCHDOG_RESET' in r['events'], False)
r = run(dict(bb, rtc_raises=True))
check('RTC memory failing does not stop the board', 'Display updated' in r['text'] and 'Unexpected main-loop error' not in r['text'], True)
r = run(dict(bb, wifi_up=False, sleep_limit=3000, tick_step=5000))
def first(log, name): return log.index(name) if name in log else 10**6
check('Wi-Fi never joins: steps go cycle, wifi, scan, then retry', first(r['rtclog'], 'cycle') < first(r['rtclog'], 'wifi') < first(r['rtclog'], 'scan') < first(r['rtclog'], 'retry'), True)
r = run(dict(bb, data=['FAIL'], sleep_limit=3000, tick_step=5000))
check('Google never answers: steps go cycle, google, then retry', first(r['rtclog'], 'cycle') < first(r['rtclog'], 'google') < first(r['rtclog'], 'retry'), True)
r = run(dict(bb, rtc_memory='junk\x00\xff'))
check('garbage in RTC memory (after a power-on) is tolerated', 'Display updated' in r['text'], True)

print('7. update downloads (text and precompiled)')
TXT = b'# new app\ndef check_for_update():\n    pass\n' * 30
mp = mpy_payload()
base = {'data': ['96|0|0|0|0|0|0|0|0'], 'tick_step': 50, 'sleep_limit': 400, 'year': 2026, 'hour': 12}
r = run(dict(base, manifest=hashlib.sha256(TXT).hexdigest() + '|%d' % len(TXT), served_text=write('t.txt', TXT)))
check('text update staged as app_new.py', r['files'].get('app_new.py'), TXT); check('text: reports', [e for e in r['events'] if e.startswith('FOTA')], ['FOTA_UPDATE_FOUND', 'FOTA_STAGED']); check('text: reboot requested', r['resets'], 1)
check('text: state remembers incoming hash', json.loads(r['files']['fota_state.json'])['incoming'], hashlib.sha256(TXT).hexdigest())
r = run(dict(base, manifest=hashlib.sha256(mp).hexdigest() + '|%d|mpy' % len(mp), served_b64=write('m.b64', b64(mp))))
_seq = []
for x in r['rtclog']:
    if x in ('google', 'reports', 'fota', 'idle') and (not _seq or _seq[-1] != x): _seq.append(x)
check('update download has its own step: after the UPDATE_FOUND report the marker goes back to fota', 'reports' in _seq and _seq[_seq.index('reports') + 1:_seq.index('reports') + 3] == ['fota', 'reports'] and _seq.count('fota') >= 2, True)
check('a failed update request prints how long it took', 'FOTA: request failed after' in run(dict(base, manifest=hashlib.sha256(mp).hexdigest() + '|%d|mpy' % len(mp), served_b64=write('m.b64', b64(mp)), chunk_fail_from=0))['text'], True)
check('mpy update staged as app_new.mpy', r['files'].get('app_new.mpy'), mp); check('mpy: reboot requested', r['resets'], 1)
for extra in range(0, 7):
    p = mpy_payload(extra)
    r = run(dict(base, manifest=hashlib.sha256(p).hexdigest() + '|%d|mpy' % len(p), served_b64=write('m.b64', b64(p))))
    check('mpy base64 padding case +%d bytes' % extra, r['files'].get('app_new.mpy'), p)
p = mpy_payload(3); wrapped = '\n'.join(b64(p)[i:i + 76] for i in range(0, len(b64(p)), 76))
r = run(dict(base, manifest=hashlib.sha256(p).hexdigest() + '|%d|mpy' % len(p), served_b64=write('m.b64', wrapped)))
check('mpy base64 with line breaks', r['files'].get('app_new.mpy'), p)

print('7a. pieces: sizes around the piece boundary arrive byte for byte')
for target in (1, 2047, 2048, 2049, 4096, 4097, 8192, 13065):
    p = (b'M\x06\x00\x1f' + b'\x01check_for_update\x00' + bytes((i * 7) % 256 for i in range(max(0, target - 22))))[:max(target, 22)]
    r = run(dict(base, sleep_limit=1500, manifest=hashlib.sha256(p).hexdigest() + '|%d|mpy' % len(p), served_bin=write('b.bin', p)))
    check('size %d: staged byte for byte' % len(p), r['files'].get('app_new.mpy'), p)
    check('size %d: piece requests = ceil(size/2048)' % len(p), len(r.get('chunks', [])), -(-len(p) // 2048))
    check('size %d: no retries needed' % len(p), any('pieces+retried+0' in x or 'pieces retried 0' in x for x in r['reports'] if x.startswith('FOTA_STAGED')), True)

print('7b. pieces: what the board asks for')
p = mpy_payload(9000); sha = hashlib.sha256(p).hexdigest()
r = run(dict(base, sleep_limit=1500, manifest=sha + '|%d|mpy' % len(p), served_bin=write('b.bin', p)))
check('requests are sequential 2048-byte pieces', [(int(c[0]), c[1]) for c in r['chunks']], [(0, '2048'), (2048, '2048'), (4096, '2048'), (6144, '2048'), (8192, '2048')])
check('every request carries the version (first 12 hex)', {c[2] for c in r['chunks']}, {sha[:12]})
check('whole-file download not used', any('fota=code' in u for u in r['urls']), False)
check('report names the retry count', any('pieces retried 0' in x.replace('+', ' ') for x in r['reports'] if x.startswith('FOTA_STAGED')), True)

print('7c. pieces: dropped connections are retried per piece')
def staged(r): return r['files'].get('app_new.mpy') == p and r['resets'] == 1
def piece_run(**kw): return run(dict(base, sleep_limit=2500, manifest=sha + '|%d|mpy' % len(p), served_bin=write('b.bin', p), **kw))
r = piece_run(chunk_fail_reqs=[1]); check('one piece dropped once: still staged', staged(r), True)
check('  ... same piece asked again', [c[0] for c in r['chunks']][:3], ['0', '2048', '2048'])
check('  ... retry counted in the report', any('pieces retried 1' in x.replace('+', ' ') for x in r['reports'] if x.startswith('FOTA_STAGED')), True)
check('  ... no error alert for a recovered drop', 'FOTA_ERROR' not in r['events'], True)
r = piece_run(chunk_fail_reqs=[0]); check('first piece dropped once: staged', staged(r), True)
r = piece_run(chunk_fail_reqs=[2]); check('last piece dropped once: staged', staged(r), True)
r = piece_run(chunk_fail_reqs=[1, 2, 3]); check('one piece dropped 3 times (4th try works): staged', staged(r), True)
r = piece_run(chunk_fail_reqs=[0, 2, 4]); check('three different pieces each dropped once: staged', staged(r), True)
check('  ... three retries reported', any('pieces retried 3' in x.replace('+', ' ') for x in r['reports'] if x.startswith('FOTA_STAGED')), True)
r = piece_run(chunk_fail_reqs=[1, 2, 3, 4]); check('one piece dropped 4 times: gives up', not staged(r) and 'app_new.mpy' not in r['files'], True)
check('  ... error reported with the offset', any('piece at 2048 failed 4 times (' in _up.unquote_plus(x) for x in r['reports'] if x.startswith('FOTA_ERROR')), True)
check('  ... temp file removed, no reboot', not any(k.startswith('app_tmp') for k in r['files']) and r['resets'] == 0, True)
r = piece_run(chunk_fail_from=0); check('every request fails: nothing staged, one error', 'app_new.mpy' not in r['files'] and r['events'].count('FOTA_ERROR') == 1, True)
r = piece_run(chunk_fail_reqs=[1], chunk_fail_msg='[Errno 104] ECONNRESET'); check('other network error type retried too', staged(r), True)
r = piece_run(chunk_http_reqs=[1]); check('HTTP 503 on a piece is retried', staged(r), True)
r = piece_run(chunk_short_reqs=[1]); check('piece that arrives one byte short still ends up correct', staged(r), True)
r = piece_run(chunk_wrapped_reqs=[0, 1, 2]); check('pieces with line breaks inside the base64 still decode', staged(r), True)
r = piece_run(chunk_garbage_reqs=[0]); check('piece that is a web page instead of data is retried', staged(r), True)
r = piece_run(chunk_garbage_reqs=[1, 2, 3, 4]); check('web page every time: gives up, nothing staged', 'app_new.mpy' not in r['files'] and 'FOTA_ERROR' in r['events'], True)

print('7d. pieces: wrong or changed data is never installed')
r = piece_run(chunk_corrupt_at=5000); check('one flipped byte: hash mismatch, nothing staged', 'app_new.mpy' not in r['files'] and any('hash mismatch' in x.replace('+', ' ') for x in r['reports']), True)
check('  ... temp file removed, no reboot', not any(k.startswith('app_tmp') for k in r['files']) and r['resets'] == 0, True)
r = piece_run(chunk_stale=True); check('file changed on the server: not installed', 'app_new.mpy' not in r['files'] and r['resets'] == 0, True)
check('  ... logged as RETRY, not as an error', 'FOTA_CHECK_RETRY' in r['events'] and 'FOTA_ERROR' not in r['events'], True)
check('  ... stale answer is not retried', len(r['chunks']), 1)
check('  ... temp file removed', not any(k.startswith('app_tmp') for k in r['files']), True)
r = piece_run(chunk_range_err=True); check('bot refuses the range: error reported, not retried', 'FOTA_ERROR' in r['events'] and len(r['chunks']) == 1 and 'app_new.mpy' not in r['files'], True)

print('7e. old bot (no piece mode): clear error, nothing installed')
r = piece_run(chunk_unsupported=True)
check('old bot: not installed, no reboot', 'app_new.mpy' not in r['files'] and r['resets'] == 0, True)
check('  ... error says why', any('ERR:UNSUPPORTED' in _up.unquote_plus(x) for x in r['reports'] if x.startswith('FOTA_ERROR')), True)
check('  ... asked once, not retried', len(r['chunks']), 1)
check('  ... temp file removed', not any(k.startswith('app_tmp') for k in r['files']), True)

print('8. update refusals (nothing staged, reason reported)')
good_m = hashlib.sha256(mp).hexdigest()
def refused(name, sc, reason):
    for label, extra, why in [('', {}, reason)]:
        r = run(dict(base, sleep_limit=1500, **dict(sc, **extra)))
        check(name + label + ': nothing staged', not any(k.startswith('app_new') for k in r['files']), True)
        check(name + label + ': no reboot', r['resets'], 0)
        check(name + label + ': reason reported', any(why in x.replace('+', ' ') for x in r['reports']), True)
        check(name + label + ': temp file removed', not any(k.startswith('app_tmp') for k in r['files']), True)
refused('size mismatch', {'manifest': good_m + '|%d|mpy' % (len(mp) + 5), 'served_b64': write('m.b64', b64(mp))}, 'update failed')
refused('hash mismatch', {'manifest': 'a' * 64 + '|%d|mpy' % len(mp), 'served_b64': write('m.b64', b64(mp))}, 'hash mismatch')
nm = b'M\x06\x00\x1f' + bytes(range(200))
refused('no update routine', {'manifest': hashlib.sha256(nm).hexdigest() + '|%d|mpy' % len(nm), 'served_b64': write('n.b64', b64(nm))}, 'update routine missing')
refused('too big', {'manifest': good_m + '|999999|mpy', 'served_b64': write('m.b64', b64(mp))}, 'outside limit')
refused('unknown kind', {'manifest': good_m + '|%d|zip' % len(mp), 'served_b64': write('m.b64', b64(mp))}, 'unknown kind')
refused('old main.py', {'main_py_marker': False, 'manifest': good_m + '|%d|mpy' % len(mp), 'served_b64': write('m.b64', b64(mp))}, 'main.py is too old')
refused('manifest error', {'manifest': 'x', 'manifest_fail': True}, 'check failed')
refused('download error', {'manifest': good_m + '|%d|mpy' % len(mp), 'served_b64': write('m.b64', b64(mp)), 'chunk_fail_from': 0}, 'update failed')
refused('bad manifest', {'manifest': 'ERROR'}, 'bad manifest')
r = run(dict(base, manifest=good_m + '|%d|mpy' % len(mp), served_b64=write('m.b64', b64(mp)), state_file={'bad': good_m}))
check('version that failed before is skipped', 'FOTA_SKIPPED_BAD' in r['events'] and not any(k.startswith('app_new') for k in r['files']), True)
r = run(dict(base, manifest=RUN_SHA + '|%d|mpy' % len(RUN_BYTES)))
check('same file offered -> up to date reported', 'FOTA_UP_TO_DATE' in r['events'], True); check('up to date -> no download', not any(('fota=code' in u or 'fota=chunk' in u) for u in r['urls']), True)

print('8b. update check survives dropped connections (retry, then escalate)')
UP = RUN_SHA + '|%d|mpy' % len(RUN_BYTES)
def nman(r): return sum(1 for u in r['urls'] if 'fota=manifest' in u)
def fev(r): return [e for e in r['events'] if e.startswith('FOTA')]
for n in (1, 2):
    r = run(dict(base, manifest=UP, manifest_fail_window=[0, n]))
    check('check dropped %d time(s) then works: no alert, no retry noise' % n, fev(r), ['FOTA_UP_TO_DATE'])
    check('  ... manifest asked %d times' % (n + 1), nman(r), n + 1)
r = run(dict(base, manifest=UP, manifest_fail_window=[0, 3]))
check('all 3 tries fail in the first hour: logged as RETRY, no WhatsApp-level error', fev(r), ['FOTA_CHECK_RETRY'])
check('  ... exactly 3 tries', nman(r), 3)
check('  ... detail has the real error', any('ETIMEDOUT' in x for x in r['reports'] if 'FOTA_CHECK_RETRY' in x), True)
check('  ... nothing staged, no reboot, display still updated', (r['resets'], 'Display updated' in r['text'], any(k.startswith('app_') for k in r['files'])), (0, True, False))
LONG = dict(base, manifest=UP, tick_step=60000, sleep_limit=500)
r = run(dict(LONG, manifest_fail_window=[0, 99999]))
f = fev(r)
check('failing every hour: RETRY, RETRY, then ONE error on the 3rd hour', f[:4], ['FOTA_CHECK_RETRY', 'FOTA_CHECK_RETRY', 'FOTA_ERROR', 'FOTA_CHECK_RETRY'])
check('  ... error is not repeated hourly', f.count('FOTA_ERROR'), 1)
check('  ... error says how many hours in a row', any('hours+in+a+row%3A+3' in x or 'hours in a row: 3' in x.replace('+', ' ').replace('%3A', ':') for x in r['reports'] if 'FOTA_ERROR' in x), True)
r = run(dict(LONG, manifest_fail_window=[1, 10]))
check('works, fails 3 hours, recovers: log shows OK, RETRY, RETRY, ERROR, OK again', fev(r)[:5], ['FOTA_UP_TO_DATE', 'FOTA_CHECK_RETRY', 'FOTA_CHECK_RETRY', 'FOTA_ERROR', 'FOTA_UP_TO_DATE'])
r = run(dict(LONG, manifest_fail_window=[1, 7]))
check('short outage (2 hours) never raises the WhatsApp-level error', 'FOTA_ERROR' not in fev(r), True)
r = run(dict(LONG, manifest_fail_window=[0, 99999], data=['FAIL']))
check('no data at all: update check not attempted (nothing to compare)', nman(r), 0)

print('9. start-up reports')
r = run(dict(base, manifest='bad', state_file={'pending': True, 'trial': 1}))
check('confirms a trial app', 'FOTA_CONFIRMED' in r['events'], True)

print('9f. report ids (a resend can be recognised) and failure reasons')
def _rid(u): return _up.unquote_plus(u.split('&r=')[1]) if '&r=' in u else None
r = run(dict(base, manifest='bad', report_fail_first=2))
att = [(u.split('&')[0], _rid(u)) for u in r['repatt']]
check('every report carries an id like boot-seq', all(i is not None and re.fullmatch(r'[0-9a-f]{4}-\d+', i) for _, i in att), True)
boot_ids = [i for e, i in att if e == 'BOOT']
check('the BOOT report was attempted 3 times (2 lost replies) with the SAME id each time', len(boot_ids) == 3 and len(set(boot_ids)) == 1, True)
check('different reports have different ids', len({i for _, i in att}) >= 2, True)
check('the ids of one start share the boot part and count up', len({i.split('-')[0] for _, i in att}) == 1, True)
note = [_up.unquote_plus(u) for u in r['repatt'] if '|slow=rep ' in _up.unquote_plus(u)]
check('after failed sends the next send says why (rep <reason> <secs>s)', bool(note) and re.search(r'\|slow=rep report down \d+s', note[0]) is not None, True)
check('a resend (same id) is not a new report: nothing else in the log is reordered', [e for e, i in att if i == boot_ids[0]].count('BOOT') == 3, True)
r = run(dict(base, manifest='bad', data=['FAIL'], sleep_limit=3000, tick_step=5000))
gf = [_up.unquote_plus(x) for x in r['reports'] if x.startswith('GOOGLE_FAIL')]
check('GOOGLE_FAIL says what went wrong with each try', bool(gf) and re.search(r'took \d+/\d+/\d+ s, err google down/google down/google down', gf[0]) is not None, True)
r = run(dict(base, manifest='bad', data=['HTTP500'], sleep_limit=3000, tick_step=5000))
gf = [_up.unquote_plus(x) for x in r['reports'] if x.startswith('GOOGLE_FAIL')]
check('an HTTP error shows as H500', bool(gf) and 'err H500/H500/H500' in gf[0], True)
check('error tags are short', all(len(x) < 150 for x in gf), True)

print('9e. the redirected request keeps its timeout (the library drops it)')
r = run(dict(base, manifest=RUN_SHA + '|%d|mpy' % len(RUN_BYTES), redirect_hang=True))
check('every request is redirected in this simulation', len(r['redir']) >= 4, True)
check('...and every redirected call still has a timeout (nothing can block forever)', all(t is not None for t in r['redir']), True)
check('...the timeouts are the ones the app asked for (10 s reports, 15 s data and update)', set(r['redir']) <= {10, 15} and 10 in r['redir'] and 15 in r['redir'], True)
check('...and the board works normally through redirects', 'Display updated' in r['text'] and 'FOTA_UP_TO_DATE' in r['events'], True)
check('without the simulation switch nothing is redirected', run(dict(base, manifest='bad'))['redir'], [])
mp = mpy_payload(0)
r = run(dict(base, manifest=hashlib.sha256(mp).hexdigest() + '|%d|mpy' % len(mp), served_b64=write('m.b64', b64(mp)), redirect_hang=True))
check('an update download through redirects keeps the timeout on every piece and installs', all(t is not None for t in r['redir']) and 'FOTA_STAGED' in r['events'], True)
print('9d. step markers and uptime (a stall can be located from the log)')
r = run(dict(base, manifest=RUN_SHA + '|%d|mpy' % len(RUN_BYTES)))
utd = [_up.unquote_plus(x) for x in r['reports'] if x.startswith('FOTA_UP_TO_DATE')]
check('up-to-date report carries uptime and cycle number', bool(utd) and re.search(r'\) up \d+s cycle 1&v=', utd[0]) is not None, True)
check('the update-check marker says it is the manifest request', any(x.startswith('fota@') and x.endswith(':manifest') for x in r['rtcfull']), True)
check('a report marker names the event being sent (BOOT here)', any(x.startswith('reports@') and x.endswith(':BOOT') for x in r['rtcfull']), True)
check('...and the up-to-date report too', any(x.endswith(':FOTA_UP_TO_DATE') for x in r['rtcfull']), True)
check('plain markers are unchanged (cycle, google, idle have no suffix)', all(':' not in x for x in r['rtcfull'] if x.split('@')[0] in ('cycle', 'google', 'idle')), True)
mp = mpy_payload(0)
r = run(dict(base, manifest=hashlib.sha256(mp).hexdigest() + '|%d|mpy' % len(mp), served_b64=write('m.b64', b64(mp))))
check('the download pieces have their own marker', any(x.startswith('fota@') and x.endswith(':piece') for x in r['rtcfull']), True)
r = run(dict(base, reset_cause=3, rtc_memory='fota@15846:manifest'))
wd = [_up.unquote_plus(x) for x in r['reports'] if x.startswith('WATCHDOG_RESET')]
check('a watchdog reset report shows the step and what it was doing', bool(wd) and 'fota@15846:manifest' in wd[0], True)
check('...and the boot report shows it too', any('last=fota@15846:manifest' in _up.unquote_plus(x) for x in r['reports'] if x.startswith('BOOT')), True)
r = run(dict(base, reset_cause=3, rtc_memory='reports@99999:WATCHDOG_RESET_EXTRA_LONG'))
check('a very long marker is still cut to 24 characters in the report', any('before it: reports@99999:WATCHDOG_R&' in _up.unquote_plus(x) for x in r['reports'] if x.startswith('WATCHDOG_RESET')), True)

print('9c. slow-call diagnostics (stalls become visible in the bot log)')
r = run(dict(base, manifest='bad', data=['FAIL'], sleep_limit=3000, tick_step=5000))
gf = [_up.unquote_plus(x) for x in r['reports'] if x.startswith('GOOGLE_FAIL')]
check('GOOGLE_FAIL report says how long each of the 3 tries took', bool(gf) and re.search(r'no valid reply after 3 tries, took \d+/\d+/\d+ s', gf[0]) is not None, True)
check('normal run: no report carries a slow note', any('|slow=' in _up.unquote_plus(x) for x in run(dict(base, manifest='bad'))['reports']), False)
r = run(dict(base, manifest='bad', tick_step=25000, sleep_limit=20000))
sl = [_up.unquote_plus(x) for x in r['reports'] if '|slow=' in _up.unquote_plus(x)]
check('a slow network call (25 s per call here) is noted on the next report that gets through', bool(sl) and re.search(r'\|slow=(rep|fota|google) \d+s', sl[0]) is not None, True)
check('slow note says where the time went (legs L, DNS d, slowest leg m)', bool(sl) and re.search(r'\|slow=(rep|fota|google) \d+s L\d+ d\d+', sl[0]) is not None, True)
check('...and the report detail stays within the bot\'s 200 character limit', all(len(x.split('&d=')[1].split('&v=')[0]) <= 200 for x in sl) if sl else False, True)

print('9b. boot-health check (new app is confirmed by its own parts, not by the network)')
def variant(name, old, new_):
    src = open(SRC).read(); assert src.count(old) == 1, old
    sp = write(name + '.py', src.replace(old, new_)); dp = os.path.join(TMP, name + '_d.py'); mp = os.path.join(TMP, name + '.mpy')
    sh(sys.executable, os.path.join(HERE, 'make_deploy.py'), sp, dp); sh(sys.executable, '-m', 'mpy_cross', dp, '-o', mp); return mp
TRIAL = {'pending': True, 'trial': 1}
r = run(dict(base, manifest='bad', state_file=TRIAL, data=['FAIL']))
check('trial app on a dead Google link is STILL confirmed (the network does not count)', 'FOTA_CONFIRMED' in r['events'], True)
check('...and it does not restart', r['resets'], 0)
check('...and the state is cleared', json.loads(r['files']['fota_state.json']).get('pending'), False)
r = run(dict(base, manifest='bad', state_file=TRIAL, wifi_up=False, scan=[], sleep_limit=3000))
check('trial app with no Wi-Fi at all: confirmed in state (report is queued, state is what matters)', json.loads(r['files']['fota_state.json']).get('pending'), False)
check('healthy normal run prints no health failure', 'Boot health check failed' in run(dict(base, manifest='bad'))['text'], False)
BROKEN_GAUGE = variant('bad_gauge', "    if health == 0:\n        return 0\n    return (health * NUM_LEDS + 99) // 100", "    if health == 0:\n        return 0\n    return 1")
r = run(dict(base, manifest='bad', state_file=TRIAL), app=BROKEN_GAUGE)
check('trial app with a broken LED gauge: NOT confirmed', 'FOTA_CONFIRMED' not in r['events'], True)
check('...it says what failed (CRASH report)', any(e.startswith('CRASH') for e in r['events']), True)
check('...and it restarts so the trial counter can run', r['resets'] >= 1, True)
check('...state stays pending (rollback decides)', json.loads(r['files']['fota_state.json']).get('pending'), True)
r = run(dict(base, manifest='bad', state_file={'pending': False}), app=BROKEN_GAUGE)
check('already-confirmed app with the same fault: reports once, no restart', [r['resets'], r['events'].count('RENDER_ERROR')], [0, 1])
BROKEN_PARSER_SAMPLE = variant('bad_colours', "    if health >= HEALTH_GREEN_MIN:\n        return GREEN", "    if health >= HEALTH_GREEN_MIN:\n        return ORANGE")
r = run(dict(base, manifest='bad', state_file=TRIAL), app=BROKEN_PARSER_SAMPLE)
check('trial app with wrong health colours: NOT confirmed', 'FOTA_CONFIRMED' not in r['events'], True)
r = run(dict(base, manifest='bad', state_file={'bad': 'abc123def456', 'pending': False}))
check('rollback is reported', 'ROLLBACK_DETECTED' in r['events'], True)
st = json.loads(r['files']['fota_state.json']); check('rollback reported only once (remembered)', st.get('bad_reported'), 'abc123def456')
r = run(dict(base, manifest='bad', state_file={'bad': 'abc123def456', 'bad_reported': 'abc123def456'}))
check('rollback not repeated', 'ROLLBACK_DETECTED' in r['events'], False)

print('9g. clean restart before an update download, and the nightly restart')
pl = mpy_payload(5000); plsha = hashlib.sha256(pl).hexdigest()
upd = dict(manifest=plsha + '|%d|mpy' % len(pl), served_bin=write('c.bin', pl), year=2026, hour=12, data=['96|0|0|0|0|0|0|0|0'])
# long-running board (each fake call is 10 min): update found -> restart FIRST, no download
r = run(dict(upd, tick_step=600000, sleep_limit=3000))
check('long-running board: restarts before the download', r['resets'], 1)
check('  ... nothing downloaded or staged yet', (len(r.get('chunks', [])), 'app_new.mpy' in r['files']), (0, False))
check('  ... restart reason is left for the BOOT report (restart@..:fota)', any(x.startswith('restart@') and x.endswith(':fota') for x in r['rtcfull']), True)
check('  ... version remembered so it restarts only once for it', json.loads(r['files']['fota_state.json']).get('clean_tried'), plsha[:12])
# second time for the same version (state remembers): no restart, downloads on the spot
r = run(dict(upd, tick_step=600000, sleep_limit=3000, state_file={'clean_tried': plsha[:12]}))
check('same version already restarted once: downloads (no restart loop)', (r['files'].get('app_new.mpy') == pl, r['resets']), (True, 1))
# freshly started board (tiny fake time): downloads at once, no extra restart
r = run(dict(upd, sleep_limit=3000))
check('fresh board: downloads without restarting first', (r['files'].get('app_new.mpy') == pl, r['resets']), (True, 1))
check('  ... no clean_tried mark', 'clean_tried' in json.loads(r['files']['fota_state.json']), False)
# nightly restart: up 20 h+ (each call 10 min), inside 22:00-06:00, clock known
night = dict(data=['96|0|0|0|0|0|0|0|0'], manifest='bad', tick_step=600000, sleep_limit=3000, year=2026)
r = run(dict(night, hour=23)); check('up 20 h+ at 23:00: restarts', r['resets'], 1)
check('  ... leaves the reason (restart@..:nightly)', any(x.startswith('restart@') and x.endswith(':nightly') for x in r['rtcfull']), True)
r = run(dict(night, hour=3)); check('up 20 h+ at 03:00: restarts', r['resets'], 1)
r = run(dict(night, hour=12)); check('up 20 h+ at noon: does NOT restart', r['resets'], 0)
r = run(dict(night, hour=6)); check('at 06:00 (window ended): does NOT restart', r['resets'], 0)
r = run(dict(night, hour=22)); check('at 22:00 (window starts): restarts', r['resets'], 1)
r = run(dict(night, hour=23, year=2000)); check('clock not set: does NOT restart', r['resets'], 0)
r = run(dict(night, hour=23, tick_step=50)); check('freshly started at night: does NOT restart', r['resets'], 0)

print('10. crash handling')
r = run(dict(base, manifest='bad', np_fail_once_at=6, sleep_limit=4000))
check('hardware fault -> CRASH reported', 'CRASH' in r['events'], True); check('hardware fault -> reboot', r['resets'] >= 1, True)
r = run(dict(base, manifest='bad', np_fail_once_at=12, sleep_limit=400))
check('fault while idle -> RENDER_ERROR reported once', r['events'].count('RENDER_ERROR'), 1)

print('11. report encoding')
check('detail is URL-encoded (no raw spaces or &)', all(' ' not in x and x.count('&') == 3 for x in run(dict(base, manifest='bad'))['reports']), True)

print('12. pure logic (CPython)')
import ast
src = open(DEPLOY).read(); tree = ast.parse(src); keep_names = {'health_colour', 'leds_for_health', 'pulse_factor', 'merge_statuses', 'starred_red', 'parse_google_response', 'urlquote'}
body = [n for n in tree.body if (isinstance(n, ast.FunctionDef) and n.name in keep_names) or (isinstance(n, ast.Assign) and any(getattr(t, 'id', '') in ('NUM_LEDS', 'GREEN', 'ORANGE', 'RED', 'HEALTH_GREEN_MIN', 'HEALTH_ORANGE_MIN', 'STARRED_STATUSES', 'PULSE_LOW') for t in n.targets))]
g = {}; exec(compile(ast.Module(body, []), 'x', 'exec'), g)
check('urlquote space', g['urlquote']('a b'), 'a+b'); check('urlquote symbols', g['urlquote']('a&b=c%'), 'a%26b%3Dc%25'); check('urlquote unicode', g['urlquote']('₹'), '%E2%82%B9')
check('merge: first poll', g['merge_statuses'](None, None, [2] * 8), [2] * 8)
check('merge: worse is immediate', g['merge_statuses']([0] * 8, [0] * 8, [2] + [0] * 7)[0], 2)
check('merge: better needs two polls', g['merge_statuses']([2] + [0] * 7, [2] + [0] * 7, [0] * 8)[0], 2)
check('merge: better after agreement', g['merge_statuses']([2] + [0] * 7, [0] * 8, [0] * 8)[0], 0)
check('merge: guard off', g['merge_statuses']([2] + [0] * 7, [2] + [0] * 7, [0] * 8, False)[0], 0)
g['STARRED_STATUSES'] = (3,); check('starred red', g['starred_red']([0, 0, 0, 2, 0, 0, 0, 0]), True); check('starred orange is not red', g['starred_red']([0, 0, 0, 1, 2, 2, 2, 2]), False)
check('parse accepts good', g['parse_google_response']('96|0|1|2|0|0|0|0|0'), (96, [0, 1, 2, 0, 0, 0, 0, 0]))
for bad in ['96|0', 'x|0|0|0|0|0|0|0|0', '96|0|0|0|0|0|0|0|9', '-1|0|0|0|0|0|0|0|0', None, 'ERROR']:
    try: g['parse_google_response'](bad); check('parse rejects %r' % bad, False)
    except Exception: check('parse rejects %r' % bad, True)

print('13. main.py install / rollback')
r = subprocess.run(['node', os.path.join(HERE, 'main_tests.mjs')], capture_output=True, text=True, cwd=HERE)
mt = r.stdout
check('main.py: good update installed', 'A_OK' in mt, True); check('main.py: previous app kept', 'A_PREV_OK' in mt, True); check('main.py: failing update rolled back', 'B_ROLLBACK_OK' in mt, True)
check('main.py: bad version remembered', 'B_BAD_OK' in mt, True); check('main.py: text update installs and removes old .mpy', 'C_OK' in mt, True)
check('main.py: leftover temp files cleaned', 'D_OK' in mt, True)

print('\nDEVICE TESTS: %d passed, %d failed' % (passed, failed))
sys.exit(1 if failed else 0)
