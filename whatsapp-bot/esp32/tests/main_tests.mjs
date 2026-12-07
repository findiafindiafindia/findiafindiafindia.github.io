const {loadMicroPython} = await import(process.env.MPY_MJS || (process.cwd() + '/node_modules/@micropython/micropython-webassembly-pyscript/micropython.mjs'));
import fs from 'fs';
const out = [];
const mp = await loadMicroPython({stdout: l => out.push(l), linebuffer: true});
const here = new URL('.', import.meta.url).pathname;
for (const f of ['x', 'y', 'z']) mp.FS.writeFile('/' + f + '.mpy', fs.readFileSync(here + 'mtmp/' + f + '.mpy'));
mp.FS.writeFile('/y.py', 'print("NEW TEXT APP RUNS")\n');
mp.FS.writeFile('/main.py', fs.readFileSync(here + '../main.py', 'utf8'));
try { mp.runPython(`
import os, sys, json, time
def reset(): raise SystemExit
sys.modules['machine'] = type('M', (), {'reset': staticmethod(reset)})
time.sleep = lambda s: None
def cp(a, b): open(b, 'wb').write(open(a, 'rb').read())
def clean():
    for f in os.listdir('/'):
        if f.startswith('app') or f.startswith('fota'): os.remove('/' + f)
def boot():
    sys.modules.pop('app', None)
    try: exec(open('/main.py').read(), {'__name__': '__main__'})
    except SystemExit: pass
def same(a, b): return open(a, 'rb').read() == open(b, 'rb').read()
def ex(p):
    try: os.stat(p); return True
    except OSError: return False
st = lambda: json.load(open('/fota_state.json'))
clean(); cp('/x.mpy', '/app.mpy'); cp('/y.mpy', '/app_new.mpy'); json.dump({'incoming': 'abc'}, open('/fota_state.json', 'w')); boot()
print('A_OK' if same('/app.mpy', '/y.mpy') and not ex('/app_new.mpy') and st()['pending'] and st()['new'] == 'abc' else 'A_FAIL')
print('A_PREV_OK' if same('/app_prev.mpy', '/x.mpy') else 'A_PREV_FAIL')
clean(); cp('/x.mpy', '/app.mpy'); cp('/z.mpy', '/app_new.mpy'); json.dump({'incoming': 'bad123'}, open('/fota_state.json', 'w'))
for i in range(6): boot()
print('B_ROLLBACK_OK' if same('/app.mpy', '/x.mpy') and not ex('/app_prev.mpy') and not st()['pending'] else 'B_ROLLBACK_FAIL')
print('B_BAD_OK' if st().get('bad') == 'bad123' else 'B_BAD_FAIL')
clean(); cp('/x.mpy', '/app.mpy'); cp('/y.py', '/app_new.py'); json.dump({'incoming': 'tx'}, open('/fota_state.json', 'w')); boot()
print('C_OK' if ex('/app.py') and not ex('/app.mpy') and ex('/app_prev.mpy') and not ex('/app_new.py') else 'C_FAIL')
clean(); cp('/x.mpy', '/app.mpy'); open('/app_tmp.mpy', 'wb').write(b'half'); open('/app_tmp.py', 'wb').write(b'half'); boot()
print('D_OK' if not ex('/app_tmp.mpy') and not ex('/app_tmp.py') and ex('/app.mpy') else 'D_FAIL')
`); } catch (e) { out.push('PYERR ' + String(e.message || e).slice(0, 300)); }
console.log(out.join('\n'));
