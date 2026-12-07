import sys, time, json
sc = json.load(open('/scenario.json'))
class _M: pass
calls = [0]
LIMIT = sc.get('sleep_limit', 3000)
def _tick():
    calls[0] += 1
    if calls[0] > LIMIT: raise KeyboardInterrupt()
def sleep_ms(n): _tick()
def sleep(s): _tick()
time.sleep_ms = sleep_ms; time.sleep = sleep
_fake_ms = [0]
_real_ticks_ms = time.ticks_ms
def ticks_ms():
    _fake_ms[0] += sc.get('tick_step', 50)
    return _fake_ms[0]
time.ticks_ms = ticks_ms
if sc.get('year'):
    _lt = time.localtime
    time.localtime = lambda *a: (sc['year'], 6, 1, sc.get('hour', 12), 0, 0, 0, 0)
frames = []
class Pin:
    OUT = 1
    def __init__(self, *a, **k): pass
class WDT:
    def __init__(self, **k): pass
    def feed(self): pass
resets = []
def reset():
    resets.append(1); raise KeyboardInterrupt()
machine = _M(); machine.Pin = Pin; machine.WDT = WDT; machine.reset = reset
machine.reset_cause = lambda: sc.get('reset_cause', 1)
class RTC:
    mem = [sc.get('rtc_memory', '').encode()]
    log = []
    full = []
    def memory(self, d=None):
        if sc.get('rtc_raises'): raise OSError('rtc')
        if d is None: return RTC.mem[0]
        RTC.mem[0] = bytes(d); RTC.log.append(RTC.mem[0].decode('utf-8', 'ignore').split('@')[0]); RTC.full.append(RTC.mem[0].decode('utf-8', 'ignore'))
machine.RTC = RTC
sys.modules['machine'] = machine
class NP:
    instances = []
    def __init__(self, pin, n):
        self.a = [(0, 0, 0)] * n; self.name = len(NP.instances); NP.instances.append(self)
    def __setitem__(self, i, v):
        assert isinstance(v, tuple) and len(v) == 3 and all(isinstance(x, int) and 0 <= x <= 255 for x in v), v
        self.a[i] = v
    def __getitem__(self, i): return self.a[i]
    def write(self):
        if sc.get('np_fail_after') is not None and len(frames) >= sc['np_fail_after']:
            raise RuntimeError('simulated hardware fault')
        if sc.get('np_fail_once_at') is not None:
            NP.writes_seen = getattr(NP, 'writes_seen', 0) + 1
            if NP.writes_seen == sc['np_fail_once_at']: raise RuntimeError('simulated one-off fault')
        t = tuple(self.a)
        if frames:
            last = [f for f in frames if f[0] == self.name]
            if last and last[-1][2] == t: return
        frames.append((self.name, _fake_ms[0], t))
neo = _M(); neo.NeoPixel = NP; sys.modules['neopixel'] = neo
connects = []
scans = [0]
class WL:
    STA_IF = 0; PM_NONE = 0
    up = [sc.get('wifi_up', True)]
    cur = [None]
    def __init__(self, i): pass
    def active(self, *a): pass
    def config(self, **k): pass
    def isconnected(self):
        if 'wifi_ok_ssids' in sc: return WL.cur[0] is not None
        return WL.up[0]
    def disconnect(self):
        if 'wifi_ok_ssids' in sc: WL.cur[0] = None
    def connect(self, ssid=None, pw=None):
        connects.append([ssid, pw])
        if 'wifi_ok_ssids' in sc and ssid in sc['wifi_ok_ssids'] and pw == sc.get('wifi_pw', pw):
            WL.cur[0] = ssid
    def scan(self):
        scans[0] += 1
        if sc.get('scan_raises'): raise OSError('scan failed')
        out = []
        for i, (ssid, rssi) in enumerate(sc.get('scan', [])):
            out.append((ssid.encode() if sc.get('scan_bytes') else ssid, b'\x00' * 6, 1 + i, rssi, 3, 0))
        return out
    def ifconfig(self): return ('1.2.3.4',)
    def status(self, *a): return -60 if a else 3
net = _M(); net.WLAN = WL; net.STA_IF = 0; sys.modules['network'] = net
urls = []
class RAW:
    def __init__(self, b): self.b = b; self.i = 0
    def read(self, n):
        c = self.b[self.i:self.i + n]; self.i += n; return c
class R:
    status_code = 200; text = ''; content = b''; raw = None
    def close(self): pass
data_i = [0]; counts = {}
def _get(url, timeout=0):
    r = R()
    if WL.cur[0] is not None and WL.cur[0] in sc.get('no_internet_ssids', []): raise OSError('[Errno 116] ETIMEDOUT')
    if '&report=' in url:
        rep_attempts.append(url.split('&report=')[1])
        if sc.get('report_fail_first', 0) > counts.get('rep', 0):
            counts['rep'] = counts.get('rep', 0) + 1
            raise OSError('report down')
        urls.append(url)
        r.text = 'OK'; r.content = b'OK'; return r
    urls.append(url)
    if 'fota=manifest' in url:
        k = counts.get('man', 0); counts['man'] = k + 1
        fw = sc.get('manifest_fail_window')
        if fw and fw[0] <= k < fw[1]: raise OSError('[Errno 116] ETIMEDOUT')
        m = sc.get('manifest', 'x').encode(); r.text = m.decode(); r.content = m
        if sc.get('manifest_fail'): raise OSError('manifest down')
        return r
    if 'fota=chunk' in url:
        import binascii
        q = {}
        for kv in url.split('exec?')[1].split('&'):
            if '=' in kv: k, v = kv.split('=', 1); q[k] = v
        k = counts.get('chunk_req', 0); counts['chunk_req'] = k + 1
        counts.setdefault('chunk_log', []).append((q.get('off'), q.get('len'), q.get('sha')))
        if sc.get('chunk_unsupported'): m = b'ERROR'; r.text = m.decode(); r.content = m; return r
        if sc.get('chunk_stale'): m = b'ERR:STALE'; r.text = m.decode(); r.content = m; return r
        if sc.get('chunk_range_err'): m = b'ERR:RANGE'; r.text = m.decode(); r.content = m; return r
        off = int(q['off']); ln = int(q['len'])
        body = open('/served_bin.bin', 'rb').read()
        # fail the Nth piece request(s): chunk_fail_reqs = [request numbers that raise a network error]
        if k in sc.get('chunk_fail_reqs', []): raise OSError(sc.get('chunk_fail_msg', '[Errno 116] ETIMEDOUT'))
        if sc.get('chunk_fail_from') is not None and k >= sc['chunk_fail_from']: raise OSError('[Errno 116] ETIMEDOUT')
        if sc.get('chunk_http_reqs') and k in sc['chunk_http_reqs']: r.status_code = 503; return r
        piece = body[off:off + ln]
        if sc.get('chunk_corrupt_at') is not None and off <= sc['chunk_corrupt_at'] < off + len(piece):
            j = sc['chunk_corrupt_at'] - off; piece = piece[:j] + bytes([piece[j] ^ 0xFF]) + piece[j + 1:]
        if k in sc.get('chunk_short_reqs', []): piece = piece[:-1]
        enc = binascii.b2a_base64(piece).replace(b'\n', b'')
        if k in sc.get('chunk_wrapped_reqs', []): enc = b'\r\n'.join(enc[i:i + 76] for i in range(0, len(enc), 76)) + b'\r\n'
        if k in sc.get('chunk_garbage_reqs', []): enc = b'<html>Sign in</html>'
        r.raw = RAW(enc); return r
    if 'fota=code' in url:
        if sc.get('code_fail'): raise OSError('code down')
        body = open('/served.txt', 'rb').read() if sc.get('served_b64') else open('/served_text.txt', 'rb').read()
        r.raw = RAW(body); return r
    # data poll
    seq = sc.get('data', ['96|0|0|0|0|0|0|0|0'])
    k = data_i[0]; data_i[0] += 1
    item = seq[min(k, len(seq) - 1)]
    if item == 'FAIL': raise OSError('google down')
    if item == 'HTTP500': r.status_code = 500; return r
    r.text = item; r.content = item.encode(); return r
redir = []
rep_attempts = []
def _request(method, url, data=None, json=None, headers=None, stream=None, auth=None, timeout=None, parse_headers=True):
    # Like micropython-lib: with redirect_hang the first call "redirects" and the library calls itself
    # again WITHOUT the timeout; a redirected call with no timeout would block forever (recorded as a hang).
    if sc.get('redirect_hang') and not url.startswith('REDIR:'):
        return req.request("GET", 'REDIR:' + url, None, None, headers, stream)
    if url.startswith('REDIR:'):
        redir.append(timeout)
        if timeout is None: raise OSError('HANG: redirected call had no timeout')
        url = url[6:]
    return _get(url, timeout)
req = _M(); req.request = _request; req.get = lambda url, **kw: req.request("GET", url, **kw); sys.modules['requests'] = req
nt = _M(); nt.settime = lambda: None; sys.modules['ntptime'] = nt
def dump():
    rep = [u.split('&report=')[1] for u in urls if '&report=' in u]
    print('@@URLS ' + json.dumps([u.split('exec?')[1] for u in urls if '&report=' not in u]))
    print('@@REPORTS ' + json.dumps(rep))
    print('@@CHUNKS ' + json.dumps(counts.get('chunk_log', [])))
    print('@@RTC ' + json.dumps(RTC.mem[0].decode('utf-8', 'ignore')))
    print('@@RTCLOG ' + json.dumps(RTC.log))
    print('@@RTCFULL ' + json.dumps(RTC.full))
    print('@@REDIR ' + json.dumps(redir))
    print('@@REPATT ' + json.dumps(rep_attempts))
    print('@@RESETS ' + str(len(resets)))
    print('@@CONNECTS ' + json.dumps(connects))
    print('@@SCANS ' + str(scans[0]))
    print('@@FRAMES ' + json.dumps([[f[0], f[1], f[2]] for f in frames[-int(sc.get('last_frames', 400)):]]))
