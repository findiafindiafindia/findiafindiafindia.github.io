# ==============================================================
# main.py - Retirement Monitor boot supervisor     FOTA_MPY_V2
#
# Never updated over the air. It:
#   1. installs a freshly downloaded app (app_new.mpy or app_new.py),
#   2. keeps the previous working app as app_prev.mpy / app_prev.py,
#   3. rolls back automatically if the new app keeps failing,
#   4. runs the app (app.mpy or app.py).
# The marker word in the title line is checked by app.py: an update is
# only downloaded when this supervisor can install it.
# ==============================================================

import os
import time
import json
import machine

STATE_FILE = "fota_state.json"
MAX_TRIALS = 3
KINDS = ("mpy", "py")


def exists(path):
    try:
        os.stat(path)
        return True
    except OSError:
        return False


def remove(path):
    try:
        os.remove(path)
    except OSError:
        pass


def load_state():
    try:
        with open(STATE_FILE) as f:
            st = json.load(f)
        if isinstance(st, dict):
            return st
    except Exception:
        pass
    return {}


def save_state(st):
    try:
        with open(STATE_FILE, "w") as f:
            json.dump(st, f)
    except Exception as e:
        print("State save failed:", e)


st = load_state()

# Half-written downloads are never used.
remove("app_tmp.py")
remove("app_tmp.mpy")

# --------------------------------------------------------------
# 1. Install a downloaded update
# --------------------------------------------------------------
new_kind = None
for k in KINDS:
    if exists("app_new." + k):
        new_kind = k
        break

if new_kind:
    try:
        print("FOTA: installing new app (" + new_kind + ")")
        remove("app_prev.py")
        remove("app_prev.mpy")
        for k in KINDS:
            if exists("app." + k):
                os.rename("app." + k, "app_prev." + k)
        os.rename("app_new." + new_kind, "app." + new_kind)
        remove("app_new.py")
        remove("app_new.mpy")
        st["pending"] = True
        st["trial"] = 0
        st["new"] = st.get("incoming", "")
        st["incoming"] = ""
        save_state(st)
    except Exception as e:
        print("FOTA: install failed:", e)
        try:
            if not (exists("app.mpy") or exists("app.py")):
                for k in KINDS:
                    if exists("app_prev." + k):
                        os.rename("app_prev." + k, "app." + k)
        except Exception:
            pass

# --------------------------------------------------------------
# 2. Trial period for a new app: roll back if it keeps failing
# --------------------------------------------------------------
if st.get("pending"):
    st["trial"] = int(st.get("trial", 0)) + 1
    save_state(st)
    print("FOTA: trial boot", st["trial"], "of", MAX_TRIALS)

    if st["trial"] > MAX_TRIALS:
        print("FOTA: new app failed - rolling back")
        if exists("app_prev.mpy") or exists("app_prev.py"):
            remove("app.py")
            remove("app.mpy")
            for k in KINDS:
                if exists("app_prev." + k):
                    os.rename("app_prev." + k, "app." + k)
            st["bad"] = st.get("new", "")
        st["pending"] = False
        st["trial"] = 0
        save_state(st)

# --------------------------------------------------------------
# 3. Run the application
# --------------------------------------------------------------
try:
    import app
except Exception as e:
    print("app crashed:", e)
    time.sleep(5)
    machine.reset()
