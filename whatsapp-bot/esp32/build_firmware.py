#!/usr/bin/env python3
"""Build the file that goes on the board AND on the server.
   python3 build_firmware.py app_v3.py        (needs: pip install mpy-cross -- same MicroPython version as the board, e.g. 1.29.x)
Writes app.mpy (and app_compact.py), prints its size and SHA-256, and refuses a file the board could not update itself from."""
import hashlib, subprocess, sys, os
src = sys.argv[1] if len(sys.argv) > 1 else 'app_v3.py'
here = os.path.dirname(os.path.abspath(__file__))
subprocess.run([sys.executable, os.path.join(here, 'make_deploy.py'), src, 'app_compact.py'], check=True)
subprocess.run([sys.executable, '-m', 'mpy_cross', 'app_compact.py', '-o', 'app.mpy'], check=True)
b = open('app.mpy', 'rb').read()
assert b[0] == 77, 'not an .mpy file'
assert b'check_for_update' in b, 'REFUSED: the build has no update routine; the board could never be updated again'
print('app.mpy  %d bytes  sha256 %s' % (len(b), hashlib.sha256(b).hexdigest()))
print('1) copy app.mpy to the board   2) upload the SAME app.mpy to the Drive update file (new version)')
