// MicroPython (WebAssembly) test harness for the ESP32 app. Usage: node harness.mjs <app.py|app.mpy> <scenario.json>
const {loadMicroPython} = await import(process.env.MPY_MJS || (process.cwd() + '/node_modules/@micropython/micropython-webassembly-pyscript/micropython.mjs'));
import fs from 'fs';
const appFile = process.argv[2], sc = JSON.parse(fs.readFileSync(process.argv[3], 'utf8'));
const out = [];
const mp = await loadMicroPython({stdout: l => out.push(l), stderr: l => out.push('ERR> ' + l), linebuffer: true});
const isMpy = appFile.endsWith('.mpy');
mp.FS.writeFile(isMpy ? '/app.mpy' : '/app.py', isMpy ? fs.readFileSync(appFile) : fs.readFileSync(appFile, 'utf8'));
mp.FS.writeFile('/main.py', sc.main_py_marker === false ? '# old main' : '# main FOTA_MPY_V2\n');
mp.FS.writeFile('/scenario.json', JSON.stringify(sc));
if (sc.state_file) mp.FS.writeFile('/fota_state.json', JSON.stringify(sc.state_file));
if (sc.served_b64) mp.FS.writeFile('/served.txt', fs.readFileSync(sc.served_b64));
if (sc.served_text) mp.FS.writeFile('/served_text.txt', fs.readFileSync(sc.served_text));
if (sc.served_bin) mp.FS.writeFile('/served_bin.bin', fs.readFileSync(sc.served_bin));
mp.FS.writeFile('/stubs.py', fs.readFileSync(new URL('./stubs.py', import.meta.url), 'utf8'));
try {
  mp.runPython(`
import stubs, sys
try:
    import app
except KeyboardInterrupt:
    pass
stubs.dump()
`);
} catch (e) { out.push('PYERR: ' + String(e.message || e).slice(0, 400)); }
let files = {};
for (const f of ['app_new.mpy', 'app_new.py', 'app_tmp.mpy', 'app_tmp.py', 'fota_state.json']) { try { files[f] = Buffer.from(mp.FS.readFile('/' + f)).toString('base64'); } catch (e) {} }
console.log(JSON.stringify({out, files}));
