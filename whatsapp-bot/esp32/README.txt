ESP32 firmware (precompiled updates)
Files
  app_v3.py        annotated source - edit this (Wi-Fi, URL and key go in the top section)
  build_firmware.py  makes app.mpy from the source (compact + precompiled). Needs: pip install mpy-cross
  make_deploy.py   used by the build; strips comments/docstrings/chatty prints (they cost ~8 KB of the board's RAM)
  main.py          boot supervisor for the board. Copy it to the board ONCE by USB; it installs updates and rolls back bad ones.
  tests/run_tests.py  319 automated checks (runs the real app in a MicroPython interpreter with simulated Wi-Fi/LEDs/bot). Run it before every release.

First install (USB, e.g. mpremote):  main.py and app.mpy onto the board, delete any app.py, power-cycle.
Then upload the SAME app.mpy to the Drive update file (Manage versions -> Upload new version).
Later updates: edit app_v3.py, run build_firmware.py and tests/run_tests.py, upload the new app.mpy to Drive. The board downloads
it within an hour, checks size+hash, installs it, and rolls back automatically if the new app fails 3 boots in a row.
Everything the board does is reported to the bot (Activity Log rows DEVICE_*).
