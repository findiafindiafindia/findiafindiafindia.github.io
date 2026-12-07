# ==============================================================
# Retirement Monitor - ESP32 / MicroPython
#
# Strip 1 : GPIO 14 (HEALTH_PIN) - Overall retirement health gauge
# Strip 2 : GPIO 12 (ACTION_PIN) - 8 independent status indicators
#
# Google response format:
#
#   health|s1|s2|s3|s4|s5|s6|s7|s8
#
# Example:
#
#   84|0|1|0|0|1|0|0|0
#
# Status:
#   0 = GREEN
#   1 = ORANGE
#   2 = RED
#
# Google Sheets contains ALL financial logic.
# ESP32 only displays the result.
# ==============================================================


import network
import time
import gc
import os
import json
import machine
import neopixel

from machine import Pin

try:
    import requests
except ImportError:
    import urequests as requests

# The micropython-lib "requests" module follows a redirect (302) by calling
# itself WITHOUT the timeout. Every Apps Script reply is a 302, so the second
# connection had no timeout at all and, on a weak signal, could block until
# the watchdog reset the board (seen as 5 minute stalls right after a report
# reached the bot). The wrapper below hands the timeout of the first call to
# the redirected call. The library's recursion looks up "request" in its own
# module, so replacing requests.request is enough.
_request_orig = getattr(requests, "request", None)
_request_timeout = [None]


# Where did a slow call spend its time? The library's timeout covers each
# single socket operation, not the whole call, so a call that follows one
# redirect (two DNS lookups, two TLS handshakes, two reads) can take far
# longer than the timeout. These counters are reset by stage(name) at the
# start of each call and added to the slow-call note, e.g. "google 155s L2 d40".
phase_legs = 0      # request legs made (1 + redirects)
phase_dns = 0       # seconds spent in DNS lookups
phase_slow_leg = 0  # seconds taken by the slowest single leg


def phase_text():
    return " L{} d{} m{}".format(phase_legs, phase_dns, phase_slow_leg)


try:
    import socket as _sock
    _getaddrinfo_orig = _sock.getaddrinfo

    def _getaddrinfo_timed(*a, **kw):
        global phase_dns
        t0 = time.ticks_ms()
        try:
            return _getaddrinfo_orig(*a, **kw)
        finally:
            phase_dns += time.ticks_diff(time.ticks_ms(), t0) // 1000

    _sock.getaddrinfo = _getaddrinfo_timed
except Exception:
    pass


def _request_with_timeout(*a, **kw):
    global phase_legs, phase_slow_leg
    leg_t0 = time.ticks_ms()
    phase_legs += 1
    try:
        return _request_with_timeout_inner(*a, **kw)
    finally:
        # Counts only this leg's own time when a redirect nested inside it
        # is excluded by the max() (the outer leg always includes the inner).
        phase_slow_leg = max(phase_slow_leg, time.ticks_diff(time.ticks_ms(), leg_t0) // 1000)


def _request_with_timeout_inner(*a, **kw):
    t = kw.get("timeout")
    if t is not None:
        _request_timeout[0] = t
    elif _request_timeout[0] is not None:
        kw["timeout"] = _request_timeout[0]
    return _request_orig(*a, **kw)


if _request_orig is not None:
    try:
        requests.request = _request_with_timeout
    except Exception:
        pass

try:
    import hashlib
except ImportError:
    import uhashlib as hashlib

try:
    import binascii
except ImportError:
    import ubinascii as binascii


# ==============================================================
# 1. USER CONFIGURATION
# ==============================================================

WIFI_SSID = "YOUR_WIFI_NAME"
WIFI_PASSWORD = "YOUR_WIFI_PASSWORD"


# Recommended:
# Change your API key to a long random value before final deployment.
#
# Example:
# https://script.google.com/macros/s/DEPLOYMENT_ID/exec?key=YOUR_KEY

GOOGLE_URL = (
    "https://script.google.com/macros/s/"
    "YOUR_DEPLOYMENT_ID"
    "/exec?key=YOUR_ESP32_API_KEY"
)


# Over-the-air updates (FOTA). Wi-Fi and GOOGLE_URL above are NOT
# touched by updates unless you change them in the new app.py.
FOTA_ENABLED = True
FOTA_MAX_BYTES = 120000

# The update check is a second HTTPS request made right after the data fetch,
# when memory is most fragmented, so it sometimes drops. Retry before reporting.
FOTA_SETTLE_SEC = 3              # pause + memory clean-up before the check
FOTA_CHECK_TRIES = 3             # manifest attempts per hour
FOTA_CHECK_PAUSE_SEC = 8         # wait between attempts
FOTA_CHUNK_BYTES = 2048          # the update is fetched in pieces this big (bot limit 8192)
# Memory fragments over hours of uptime (4 Dec: an update failed on a board that had
# been up for hours and installed straight after a restart). So:
FOTA_FRESH_UPTIME_SEC = 1800     # an update is downloaded only on a board up less than this; otherwise it restarts first (once per version)
NIGHTLY_RESTART_UPTIME_SEC = 72000   # restart about daily, at night, once up this long (20 h)
NIGHTLY_RESTART_START_HOUR = 22      # night window for that restart: 22:00 ...
NIGHTLY_RESTART_END_HOUR = 6         # ... to 06:00 (local time, from the NTP-set clock)
FOTA_CHUNK_TRIES = 4             # attempts per piece before the download is given up
FOTA_CHUNK_PAUSE_SEC = 4         # wait between attempts at one piece
FOTA_ESCALATE_AFTER = 3          # hours in a row failing -> WhatsApp alert (FOTA_ERROR), then once a day
FOTA_STATE_FILE = "fota_state.json"
FOTA_MANIFEST_URL = GOOGLE_URL + "&fota=manifest"
FOTA_CODE_URL = GOOGLE_URL + "&fota=code"

# Device reports: the device tells the bot what it is doing (boot, Wi-Fi/Google
# failures, update steps, crashes). They appear in the bot's Activity Log as
# DEVICE_<EVENT> rows. Errors also WhatsApp the owner. Safe to switch off.
REPORT_ENABLED = True
REPORT_TIMEOUT_SEC = 10
REPORT_QUEUE_MAX = 12


# ==============================================================
# 2. HARDWARE CONFIGURATION
# ==============================================================

HEALTH_PIN = 14
ACTION_PIN = 12

NUM_LEDS = 8

# 0-255. The LEDs were washing out to white at 150, so day is now modest
# and night is dimmer still. Tune these two numbers to taste.
BRIGHTNESS_DAY = 60
BRIGHTNESS_NIGHT = 12
BRIGHTNESS = BRIGHTNESS_DAY      # live value, changed by update_brightness()

# Night window (local hour, 24h). Needs the clock to have been set by NTP;
# if the clock is not known the DAY brightness is used.
TZ_OFFSET_SEC = 19800            # India = UTC+5:30
NIGHT_START_HOUR = 22
NIGHT_END_HOUR = 7

# ---- Health gauge colour bands (score 0-100) ----
HEALTH_GREEN_MIN = 85            # 85 and above  = green
HEALTH_ORANGE_MIN = 60           # 60-84 = orange, below 60 = red

# ---- Status LEDs ----
# A status of 2 (red) pulses slowly so it cannot be mistaken for a steady colour.
PULSE_PERIOD_MS = 2400
PULSE_LOW = 0.25                 # darkest point of a pulse (fraction of full)

# Which status LEDs (0 = first, 7 = eighth) are "important". If any of
# these is RED the whole health gauge pulses too. Empty tuple = feature off.
# Example: STARRED_STATUSES = (0, 3)
STARRED_STATUSES = ()

# Flicker guard: a status getting WORSE is shown immediately; a status
# getting BETTER is shown only after two polls in a row agree.
FLICKER_GUARD = True

# If no good data for this long, show the blue "no data" sweep instead
# of old colours. (Bot-side limit is 2 hours; 3 hours here leaves slack.)
STALE_AFTER_SEC = 3 * 60 * 60


# ==============================================================
# 3. TIMING
# ==============================================================

# Normal successful polling:
# 24 times per day
NORMAL_CHECK_INTERVAL_SEC = 60 * 60

# If Google fails, retry much sooner.
GOOGLE_FAILURE_RETRY_SEC = 15 * 60

# Wi-Fi failure retry.
WIFI_FAILURE_RETRY_SEC = 60

# HTTP retries during one fetch cycle.
GOOGLE_RETRIES = 3

# Delay between individual Google attempts.
GOOGLE_RETRY_DELAY_SEC = 5

# HTTPS timeout per network step (a reply to the Google link takes two
# connections, so one request can take up to about twice this).
HTTP_TIMEOUT_SEC = 15

# Wi-Fi connection timeout.
WIFI_CONNECT_TIMEOUT_SEC = 30

# Hardware watchdog: the board resets itself if the program stops feeding it
# for this long. The update download is one long step, so this is generous
# (it was 60 s, which reset the board in the middle of an update download;
# 180 s was still too short on a very weak signal, so now 300 s).
WDT_TIMEOUT_MS = 300000

# If many complete cycles fail consecutively,
# reboot the ESP32 and start fresh.
MAX_CONSECUTIVE_FAILURES = 8


# ==============================================================
# 4. COLOURS
# ==============================================================

# RGB values before global brightness scaling.

GREEN = (0, 220, 40)
ORANGE = (255, 180, 0)
RED = (230, 20, 10)
BLUE = (30, 80, 255)
OFF = (0, 0, 0)


# ==============================================================
# 5. LED INITIALISATION
# ==============================================================

health_strip = neopixel.NeoPixel(
    Pin(HEALTH_PIN, Pin.OUT),
    NUM_LEDS
)

action_strip = neopixel.NeoPixel(
    Pin(ACTION_PIN, Pin.OUT),
    NUM_LEDS
)


# ==============================================================
# 6. OPTIONAL HARDWARE WATCHDOG
# ==============================================================

# If supported by your MicroPython build, this protects against
# unexpected software lockups.
#
# If the board/firmware doesn't support this timeout, the program
# continues normally without the hardware watchdog.

wdt = None

try:
    wdt = machine.WDT(timeout=WDT_TIMEOUT_MS)
    print("Hardware watchdog enabled")
except Exception as e:
    print("Hardware watchdog unavailable:", e)
    wdt = None


# Breadcrumb: what the board was doing, kept in RTC memory (it survives a watchdog or
# crash reset, not a power loss). The next boot reports it, so a reset can be located.
last_stage = ""
stage_name = "boot"
rtc = None
try:
    rtc = machine.RTC()
    last_stage = bytes(rtc.memory()).decode("utf-8", "ignore")
except Exception:
    pass


def stage(name=None, what=""):
    # name@stamp or name@stamp:what, e.g. "reports@3934:BOOT" or "fota@15846:manifest".
    global stage_name, phase_legs, phase_dns, phase_slow_leg
    if name:
        stage_name = name
        phase_legs = phase_dns = phase_slow_leg = 0
    if rtc is not None:
        try:
            rtc.memory("{}@{}{}".format(stage_name, int(time.time()) % 100000, (":" + what) if what else "").encode())
        except Exception:
            pass


def feed_watchdog():
    if wdt is not None:
        try:
            wdt.feed()
        except Exception:
            pass


# ==============================================================
# 6A. DEVICE REPORTS TO THE BOT (never raises)
#
# Each send is a network call with a 10 s timeout, so a burst of reports can
# take a while; the queue is capped and flush_reports() stops at the first
# failure. report() sends at once if Wi-Fi is up; otherwise the message waits in a
# small in-memory queue and flush_reports() sends it after the next good
# poll. A reboot loses anything still queued (RAM only).
# ==============================================================

APP_VER = "?"
report_queue = []

# Slow-call diagnostics. A network call that takes SLOW_CALL_SEC or longer is
# remembered here and attached ("|slow=rep 247s") to the next report that gets
# through, so a stall that ends by itself can be seen in the bot's log.
boot_ms = time.ticks_ms()   # for "up Ns" in reports (ticks wrap after days; fine for a few days)
cycle_no = 0                # update cycles since this start (shown in the up-to-date report)
SLOW_CALL_SEC = 20
net_slow = ""
google_errs = []          # short reason for each failed Google attempt of the current fetch
report_seq = 0            # numbers the reports of this start, so a resend can be recognised
try:
    boot_id = "".join("%02x" % b for b in os.urandom(2))   # tells one start from the next
except Exception:
    boot_id = "%04x" % (time.ticks_ms() & 0xFFFF)


def err_tag(e):
    """Short text for an error: E116 for an OS error number, H500 for an HTTP status, else the first letters."""
    try:
        a = e.args[0]
        if isinstance(a, int):
            return "E" + str(a)
    except Exception:
        pass
    t = str(e)
    if t.startswith("HTTP status "):
        return "H" + t[12:15]
    return t[:14]
google_secs = []          # seconds taken by each Google attempt of the current fetch


def note_slow(what, t0_ms):
    global net_slow
    try:
        secs = time.ticks_diff(time.ticks_ms(), t0_ms) // 1000
        if secs >= SLOW_CALL_SEC:
            net_slow = ("{} {}s".format(what, secs) + phase_text())[:24]
    except Exception:
        pass
fota_reported_ok = False
fota_check_fails = 0
render_err_reported = False


def urlquote(s):
    safe = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_.~"
    out = []
    for ch in str(s):
        if ch in safe:
            out.append(ch)
        elif ch == " ":
            out.append("+")
        else:
            for b in ch.encode("utf-8"):
                out.append("%{:02X}".format(b))
    return "".join(out)


def send_report(event, detail, rid=""):
    """
    One attempt. Returns True when the bot answered OK.
    rid numbers the report (same number on every resend), so the bot can
    ignore a report it already logged when only the reply was lost.
    """
    global net_slow
    response = None
    noted = False
    t0 = time.ticks_ms()
    stage("reports", event)
    try:
        sent_note = net_slow
        d = str(detail)[:150]
        if sent_note:
            d += "|slow=" + sent_note
        url = "{}&report={}&d={}&v={}&r={}".format(
            GOOGLE_URL, urlquote(event), urlquote(d), urlquote(APP_VER), urlquote(rid)
        )
        feed_watchdog()
        response = requests.get(url, timeout=REPORT_TIMEOUT_SEC)
        feed_watchdog()
        ok = getattr(response, "status_code", None) == 200 and response.text.strip() == "OK"
        if ok and net_slow == sent_note:
            net_slow = ""
        return ok
    except Exception as e:
        print("report failed:", e)
        # Say why, on the next report that gets through (e.g. "rep E116 22s").
        net_slow = "rep {} {}s".format(err_tag(e), time.ticks_diff(time.ticks_ms(), t0) // 1000)[:24]
        noted = True
        return False
    finally:
        if not noted:
            note_slow("rep", t0)
        if response is not None:
            try:
                response.close()
            except Exception:
                pass
        gc.collect()


def report(event, detail=""):
    """Queue a report and send the queue if Wi-Fi is up. Never raises."""
    global report_seq
    if not REPORT_ENABLED:
        return
    try:
        # Always queue first, then try to send, so the log keeps true order.
        report_seq += 1
        report_queue.append((event, str(detail)[:150], "{}-{}".format(boot_id, report_seq)))
        while len(report_queue) > REPORT_QUEUE_MAX:
            report_queue.pop(0)
        if wlan.isconnected():
            flush_reports()
    except Exception as e:
        print("report error:", e)


def flush_reports():
    stage("reports")
    """Send queued reports (oldest first). Stops at the first failure."""
    try:
        while report_queue and wlan.isconnected():
            event, detail, rid = report_queue[0]
            if not send_report(event, detail, rid):
                return
            report_queue.pop(0)
    except Exception as e:
        print("flush error:", e)


# ==============================================================
# 7. LED HELPER FUNCTIONS
# ==============================================================

def scale_colour(colour, factor=1.0):
    """
    Apply global LED brightness (and an optional 0-1 pulse factor).
    """
    return tuple(
        int(c * BRIGHTNESS * factor / 255)
        for c in colour
    )


def fill_strip(strip, colour):
    """
    Set every LED in a strip to the same colour.
    """
    c = scale_colour(colour)

    for i in range(NUM_LEDS):
        strip[i] = c

    strip.write()


def clear_strip(strip):
    fill_strip(strip, OFF)


def clear_all():
    clear_strip(health_strip)
    clear_strip(action_strip)


def blink_health(colour, count=4, on_ms=400, off_ms=400):
    """
    Blink the health strip.
    The status strip is left alone: it keeps showing the last good data,
    and render() switches both strips to the "no data" look once that
    data is older than STALE_AFTER_SEC.
    """

    for _ in range(count):

        fill_strip(health_strip, colour)
        feed_watchdog()
        time.sleep_ms(on_ms)

        clear_strip(health_strip)
        feed_watchdog()
        time.sleep_ms(off_ms)


def show_wait_state(colour):
    """
    Kept for compatibility. After a failure the main loop's animate_sleep()
    keeps drawing the last good data (or the "no data" sweep when stale).
    """
    return


# ==============================================================
# 7A. DISPLAY STATE, PURE HELPERS AND RENDERING
#
# The pure helpers (no hardware) are easy to test on a PC.
# ==============================================================

state = {
    "health": None,     # last good health score
    "shown": None,      # statuses currently displayed (after flicker guard)
    "prev_raw": None,   # raw statuses from the previous good poll
    "ok_ms": None,      # ticks_ms of the last good poll
}


def health_colour(health):
    if health >= HEALTH_GREEN_MIN:
        return GREEN
    if health >= HEALTH_ORANGE_MIN:
        return ORANGE
    return RED


def leds_for_health(health):
    """Ceiling mapping: 0 -> 0 LEDs, 1 -> 1, 96 -> 8, 100 -> 8."""
    health = max(0, min(100, int(health)))
    if health == 0:
        return 0
    return (health * NUM_LEDS + 99) // 100


def pulse_factor(now_ms, period_ms, low):
    """Triangle wave between low and 1.0."""
    phase = (now_ms % period_ms) * 2.0 / period_ms      # 0..2
    tri = phase if phase <= 1.0 else 2.0 - phase
    return low + (1.0 - low) * tri


def merge_statuses(shown, prev_raw, raw, guard=True):
    """
    Flicker guard.
      worse  (higher number) -> shown at once
      better (lower number)  -> shown only if the previous poll agreed
    """
    if shown is None or not guard:
        return list(raw)
    out = []
    for i in range(len(raw)):
        if raw[i] >= shown[i]:
            out.append(raw[i])
        elif prev_raw is not None and prev_raw[i] == raw[i]:
            out.append(raw[i])
        else:
            out.append(shown[i])
    return out


def starred_red(statuses):
    for i in STARRED_STATUSES:
        if 0 <= i < len(statuses) and statuses[i] == 2:
            return True
    return False


def update_brightness():
    """Dim at night. Uses NTP-set clock; falls back to DAY if unknown."""
    global BRIGHTNESS
    try:
        t = time.localtime(time.time() + TZ_OFFSET_SEC)
        if t[0] < 2024:
            raise ValueError("clock not set")
        h = t[3]
        if NIGHT_START_HOUR > NIGHT_END_HOUR:
            night = h >= NIGHT_START_HOUR or h < NIGHT_END_HOUR
        else:
            night = NIGHT_START_HOUR <= h < NIGHT_END_HOUR
        BRIGHTNESS = BRIGHTNESS_NIGHT if night else BRIGHTNESS_DAY
    except Exception:
        BRIGHTNESS = BRIGHTNESS_DAY


def sync_clock():
    """Best effort NTP. Never raises, never blocks for long."""
    try:
        import ntptime
        ntptime.timeout = 3
        ntptime.settime()
    except Exception as e:
        print("NTP skipped:", e)


def accept_data(health, statuses):
    """Store a validated poll result (applies the flicker guard)."""
    old_shown = state["shown"]
    old_health = state["health"]
    state["shown"] = merge_statuses(
        state["shown"], state["prev_raw"], statuses, FLICKER_GUARD
    )
    if old_shown is not None and (
        old_shown != state["shown"]
        or health_colour(old_health) != health_colour(health)
    ):
        report(
            "DATA_CHANGED",
            "health {} -> {}, statuses {} -> {}".format(
                old_health, health, "".join(str(s) for s in old_shown),
                "".join(str(s) for s in state["shown"])
            )
        )
    state["prev_raw"] = list(statuses)
    state["health"] = health
    state["ok_ms"] = time.ticks_ms()


def data_is_stale(now_ms):
    if state["ok_ms"] is None or state["health"] is None:
        return True
    return time.ticks_diff(now_ms, state["ok_ms"]) > STALE_AFTER_SEC * 1000


def render(now_ms=None):
    """Draw both strips from `state`. Safe to call about 20 times a second."""
    if now_ms is None:
        now_ms = time.ticks_ms()

    if data_is_stale(now_ms):
        # "No data": one blue light sweeping along the top strip,
        # vertical strip dark so old colours are never mistaken for current.
        pos = (now_ms // 250) % NUM_LEDS
        for i in range(NUM_LEDS):
            health_strip[i] = scale_colour(BLUE) if i == pos else (0, 0, 0)
            action_strip[i] = (0, 0, 0)
        health_strip.write()
        action_strip.write()
        return

    shown = state["shown"]
    health = state["health"]

    # Top strip: proportional gauge, colour by band, pulses if a starred
    # indicator is red.
    factor = 1.0
    if starred_red(shown):
        factor = pulse_factor(now_ms, PULSE_PERIOD_MS, PULSE_LOW)
    on = scale_colour(health_colour(health), factor)
    n = leds_for_health(health)
    for i in range(NUM_LEDS):
        health_strip[i] = on if i < n else (0, 0, 0)
    health_strip.write()

    # Vertical strip: green steady, orange steady, red pulsing.
    pf = pulse_factor(now_ms, PULSE_PERIOD_MS, PULSE_LOW)
    for i in range(NUM_LEDS):
        s = shown[i]
        if s == 0:
            action_strip[i] = scale_colour(GREEN)
        elif s == 1:
            action_strip[i] = scale_colour(ORANGE)
        else:
            action_strip[i] = scale_colour(RED, pf)
    action_strip.write()


# ==============================================================
# 8. HEALTH BAR (old direct drawing - no longer used by the main loop)
# ==============================================================

# ==============================================================
# 9. SECOND STRIP
# ==============================================================

# ==============================================================
# 10. SAFE WAIT
# ==============================================================

def safe_sleep(seconds):
    """
    Long sleeps are broken into short pieces so:
      - watchdog is fed
      - ESP32 remains healthy during 8-hour wait
    """

    remaining = int(seconds)

    while remaining > 0:

        feed_watchdog()

        chunk = min(remaining, 5)

        time.sleep(chunk)

        remaining -= chunk


def animate_sleep(seconds):
    """
    Like safe_sleep, but redraws the LEDs ~20 times a second so pulses and
    the "no data" sweep animate, refreshes brightness once a minute, and
    feeds the watchdog.
    """
    global render_err_reported
    end = time.ticks_add(time.ticks_ms(), int(seconds * 1000))
    last_bright = None

    while time.ticks_diff(end, time.ticks_ms()) > 0:

        feed_watchdog()

        now = time.ticks_ms()

        if last_bright is None or time.ticks_diff(now, last_bright) >= 60000:
            update_brightness()
            stage()
            last_bright = now

        try:
            render(now)
        except Exception as e:
            print("render error:", e)
            if not render_err_reported:
                render_err_reported = True
                report("RENDER_ERROR", str(e))

        time.sleep_ms(50)


# ==============================================================
# 11. WI-FI
# ==============================================================

wlan = network.WLAN(network.STA_IF)

FALLBACK_SSID_PATTERN = "YOUR_FALLBACK_SSID_TEXT"
FALLBACK_WIFI_PASSWORD = "YOUR_WIFI_PASSWORD"
WIFI_SWITCH_AFTER_FAILS = 2      # failed Google cycles in a row on one network before moving to the next best one
wifi_ssid = None                 # network we are on
wifi_bad = []                    # networks that joined but gave no data (cleared after a good update)


def configure_wifi():

    wlan.active(True)

    try:
        wlan.config(reconnects=0)
    except Exception:
        pass

    try:
        wlan.config(pm=wlan.PM_NONE)
    except Exception:
        pass


def disconnect_wifi():

    try:
        wlan.disconnect()
    except Exception:
        pass

    safe_sleep(1)


def connect_to_network(ssid, password):

    print()
    print("Trying Wi-Fi:", repr(ssid))

    try:
        wlan.disconnect()
    except Exception:
        pass

    safe_sleep(1)

    try:
        wlan.connect(ssid, password)

    except Exception as e:

        print("Wi-Fi connect exception:", e)

        return False

    start = time.ticks_ms()

    led_on = False
    last_blink = start

    while not wlan.isconnected():

        feed_watchdog()

        now = time.ticks_ms()

        # Blink red during connection attempt
        if time.ticks_diff(now, last_blink) >= 500:

            led_on = not led_on

            if led_on:
                fill_strip(health_strip, RED)
            else:
                clear_strip(health_strip)

            last_blink = now

        # Print connection state occasionally
        try:
            status = wlan.status()
        except Exception:
            status = None

        # Timeout
        if time.ticks_diff(
            now,
            start
        ) >= WIFI_CONNECT_TIMEOUT_SEC * 1000:

            print(
                "Connection timeout:",
                repr(ssid),
                "status:",
                status
            )

            try:
                wlan.disconnect()
            except Exception:
                pass

            safe_sleep(1)

            return False

        time.sleep_ms(100)

    clear_strip(health_strip)

    print()
    print("CONNECTED")
    print("SSID:", repr(ssid))
    print("IP:", wlan.ifconfig()[0])

    return True


def wifi_candidates():
    """
    Networks to try, best first: every scanned network that is the primary or
    whose name contains FALLBACK_SSID_PATTERN, strongest signal first (one entry
    per name, using its strongest signal). Networks that joined but gave no
    working Google reply (wifi_bad) go last. The primary is always in the list
    (last resort) so a failed or empty scan still tries it.
    Returns [(ssid, password), ...].
    """
    try:
        wlan.disconnect()
    except Exception:
        pass
    safe_sleep(1)
    stage("scan")
    found = {}
    try:
        networks = wlan.scan()
    except Exception as e:
        print("Wi-Fi scan failed:", e)
        networks = []
    print("Networks found:", len(networks))
    for info in networks:
        try:
            raw = info[0]
            ssid = raw.decode("utf-8", "ignore") if isinstance(raw, bytes) else str(raw)
            rssi = info[3]
            if ssid == WIFI_SSID or FALLBACK_SSID_PATTERN in ssid:
                if ssid not in found or rssi > found[ssid]:
                    found[ssid] = rssi
        except Exception as e:
            print("Error reading network:", e)
    networks = None
    gc.collect()
    order = sorted(found, key=lambda n: found[n], reverse=True)
    good = [n for n in order if n not in wifi_bad]
    bad = [n for n in order if n in wifi_bad]
    names = good + bad
    if WIFI_SSID not in names:
        names.append(WIFI_SSID)
    print("Wi-Fi order:", [(n, found.get(n)) for n in names])
    return [(n, WIFI_PASSWORD if n == WIFI_SSID else FALLBACK_WIFI_PASSWORD) for n in names]


def connect_wifi():
    global wifi_ssid
    stage("wifi")
    configure_wifi()
    if wlan.isconnected():
        return True
    for ssid, password in wifi_candidates():
        if connect_to_network(ssid, password):
            wifi_ssid = ssid
            return True
    print()
    print("NO USABLE WI-FI FOUND")
    return False


# ==============================================================
# 12. GOOGLE RESPONSE VALIDATION
# ==============================================================

def parse_google_response(text):
    """
    Expected:

    health|s1|s2|s3|s4|s5|s6|s7|s8

    Example:

    84|0|1|0|0|1|0|0|0
    """

    if text is None:
        raise ValueError("Empty Google response")

    text = text.strip()

    if text == "ERROR":
        raise ValueError("Apps Script returned ERROR")

    parts = text.split("|")

    if len(parts) != 9:
        raise ValueError(
            "Expected 9 values, received {}".format(len(parts))
        )

    # ------------------------------------
    # Health
    # ------------------------------------

    try:
        health = int(parts[0])
    except Exception:
        raise ValueError("Health is not an integer")

    if health < 0 or health > 100:
        raise ValueError("Health outside 0-100")

    # ------------------------------------
    # Status indicators
    # ------------------------------------

    statuses = []

    for value in parts[1:]:

        try:
            status = int(value)
        except Exception:
            raise ValueError("Invalid status value")

        if status not in (0, 1, 2):
            raise ValueError(
                "Status must be 0, 1 or 2"
            )

        statuses.append(status)

    if len(statuses) != 8:
        raise ValueError("Incorrect number of statuses")

    return health, statuses


# ==============================================================
# 13. GOOGLE FETCH
# ==============================================================

def fetch_google():
    global net_slow
    del google_secs[:]
    del google_errs[:]
    stage("google")
    """
    BLUE = Google request in progress.

    Returns:
        (health, statuses)

    or:
        None
    """

    for attempt in range(1, GOOGLE_RETRIES + 1):

        response = None
        t_req = time.time()

        try:

            print(
                "Google request attempt",
                attempt,
                "of",
                GOOGLE_RETRIES
            )

            # One blue light at the end of the top strip while the HTTPS
            # request is active; the rest of the display stays as it was.
            health_strip[NUM_LEDS - 1] = scale_colour(BLUE)
            health_strip.write()

            gc.collect()

            print("Free heap:", gc.mem_free())

            feed_watchdog()

            t_req = time.time()

            response = requests.get(
                GOOGLE_URL,
                timeout=HTTP_TIMEOUT_SEC
            )

            feed_watchdog()

            status_code = getattr(
                response,
                "status_code",
                None
            )

            if status_code != 200:
                raise RuntimeError(
                    "HTTP status {}".format(status_code)
                )

            payload = response.text

            print("Google response received")

            health, statuses = parse_google_response(payload)

            return health, statuses

        except Exception as e:

            google_errs.append(err_tag(e))

            print(
                "Google request failed after",
                int(time.time() - t_req),
                "s:",
                e
            )

        finally:

            secs = int(time.time() - t_req)
            google_secs.append(secs)
            if secs >= SLOW_CALL_SEC:
                net_slow = "google {}s".format(secs)

            if response is not None:
                try:
                    response.close()
                except Exception:
                    pass

            response = None

            gc.collect()

            feed_watchdog()

        # Short delay before another HTTPS attempt.

        if attempt < GOOGLE_RETRIES:

            blink_health(
                ORANGE,
                count=2,
                on_ms=250,
                off_ms=250
            )

            safe_sleep(GOOGLE_RETRY_DELAY_SEC)

    return None


# ==============================================================
# 14. COMPLETE UPDATE CYCLE
# ==============================================================

def update_display():
    """
    One complete financial-data update.

    Returns True only when:
      Wi-Fi works
      Google responds
      payload validates
      display updates successfully
    """

    # ----------------------------------------------------------
    # Wi-Fi
    # ----------------------------------------------------------

    if not wlan.isconnected():

        if not connect_wifi():

            blink_health(
                RED,
                count=6,
                on_ms=400,
                off_ms=400
            )

            show_wait_state(RED)

            return False, "wifi"

    # ----------------------------------------------------------
    # Google
    # ----------------------------------------------------------

    result = fetch_google()

    if result is None:

        blink_health(
            ORANGE,
            count=6,
            on_ms=400,
            off_ms=400
        )

        show_wait_state(ORANGE)

        return False, "google"

    # ----------------------------------------------------------
    # Valid data
    # ----------------------------------------------------------

    health, statuses = result

    accept_data(health, statuses)

    # Clock only matters for night dimming; do it AFTER the HTTPS call so it
    # can never interfere with it.
    if time.localtime()[0] < 2024:
        sync_clock()
    update_brightness()

    render()

    print("Display updated")
    print("Health:", health)
    print("Statuses:", statuses)

    feed_watchdog()

    return True, "ok"


# ==============================================================
# 14A. OVER-THE-AIR UPDATE (FOTA)
#
# Flow: manifest = "sha256|bytes" -> compare with this file's hash
#       -> download -> verify size + hash + syntax -> app_tmp.py
#       -> app_new.py -> reboot. main.py installs it and rolls back
#       automatically if the new app does not start properly.
# ==============================================================

def fota_load_state():
    try:
        with open(FOTA_STATE_FILE) as f:
            st = json.load(f)
        if isinstance(st, dict):
            return st
    except Exception:
        pass
    return {}


def fota_save_state(st):
    try:
        with open(FOTA_STATE_FILE, "w") as f:
            json.dump(st, f)
    except Exception as e:
        print("FOTA state save failed:", e)


def fota_exists(path):
    try:
        os.stat(path)
        return True
    except OSError:
        return False


def running_file():
    """The app file main.py is running: app.mpy (precompiled) or app.py."""
    return "app.mpy" if fota_exists("app.mpy") else "app.py"


def main_supports_mpy():
    """The update only stages files main.py knows how to install."""
    try:
        with open("main.py") as f:
            return "FOTA_MPY_V2" in f.read()
    except Exception:
        return False


def file_sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        while True:
            chunk = f.read(512)
            if not chunk:
                break
            h.update(chunk)
            feed_watchdog()
    return binascii.hexlify(h.digest()).decode()


def local_health():
    """
    Checks the firmware's OWN parts, never the network: the LED count, the
    data parser and the LED helpers on a known sample, the stored file's
    hash, and a real draw of both strips. Returns None when all is well,
    else a short text saying what failed. Wi-Fi, Google and the report
    service are deliberately not part of this (a weak signal must never
    roll back a good update).
    """
    try:
        if NUM_LEDS != 8:
            return "strip size"
        h, st = parse_google_response("84|0|1|2|0|1|0|0|0")
        if h != 84 or st != [0, 1, 2, 0, 1, 0, 0, 0]:
            return "parser"
        if leds_for_health(0) != 0 or leds_for_health(1) != 1 or leds_for_health(100) != NUM_LEDS:
            return "gauge"
        if health_colour(100) != GREEN or health_colour(0) != RED:
            return "colours"
        if len(file_sha256(running_file())) != 64:
            return "file hash"
        render()
        if render_err_reported:
            return "render error"
    except Exception as e:
        return str(e)[:40]
    return None


def mark_good():
    """Called once the (new) app has run a full update cycle without crashing."""
    st = fota_load_state()
    if st.get("pending"):
        st["pending"] = False
        st["trial"] = 0
        fota_save_state(st)
        print("FOTA: new app confirmed good")
        report("FOTA_CONFIRMED", "new app confirmed good")


def fota_remove(path):
    try:
        os.remove(path)
    except OSError:
        pass


def fota_get(url):
    """Returns the response body as bytes, or raises. Feeds the watchdog while reading."""
    response = None
    t0 = time.ticks_ms()
    # Own step marker: report() inside the update check sets "reports", so a
    # hang during the download must not be labelled as a report hang.
    stage("fota", "manifest" if url == FOTA_MANIFEST_URL else "piece")
    try:
        feed_watchdog()
        gc.collect()
        response = requests.get(url, timeout=HTTP_TIMEOUT_SEC)
        feed_watchdog()
        print("FOTA: reply headers after", time.ticks_diff(time.ticks_ms(), t0), "ms")
        code = getattr(response, "status_code", None)
        if code != 200:
            raise RuntimeError("HTTP status {}".format(code))

        raw = getattr(response, "raw", None)
        if raw is not None and hasattr(raw, "read"):
            # Read in small pieces so the watchdog is fed all the way through.
            buf = bytearray()
            while True:
                chunk = raw.read(1024)
                if not chunk:
                    break
                buf.extend(chunk)
                feed_watchdog()
                if len(buf) > FOTA_MAX_BYTES:
                    raise RuntimeError("download larger than limit")
            data = bytes(buf)
            buf = None
        else:
            data = response.content
            if isinstance(data, str):
                data = data.encode()

        print("FOTA: got", len(data), "bytes in", time.ticks_diff(time.ticks_ms(), t0), "ms")
        return data
    except Exception as e:
        print("FOTA: request failed after", time.ticks_diff(time.ticks_ms(), t0), "ms:", e)
        raise
    finally:
        note_slow("fota", t0)
        if response is not None:
            try:
                response.close()
            except Exception:
                pass
        gc.collect()
        feed_watchdog()


def fota_chunk_get(off, sha12):
    """One piece of the update, decoded. Raises RuntimeError('ERR:...') when the
    bot refuses (stale version, bad range, or an old bot with no piece mode)."""
    body = fota_get(
        GOOGLE_URL + "&fota=chunk&off=" + str(off) + "&len=" + str(FOTA_CHUNK_BYTES) + "&sha=" + sha12
    ).strip()
    if body == b"ERROR":
        raise RuntimeError("ERR:UNSUPPORTED")
    if body[:4] == b"ERR:":
        raise RuntimeError(body[:12].decode())
    return binascii.a2b_base64(body.replace(b"\n", b"").replace(b"\r", b""))


def fota_download_chunks(path, sha12, size):
    """
    Download the update piece by piece into `path`. Each piece is a small
    request that is retried on its own, so one dropped connection does not
    cost the whole download. Returns (size, sha256_hex, found_update_routine,
    retries). The caller checks size, hash and the update routine.
    """
    h = hashlib.sha256()
    total = 0
    retries = 0
    found = False
    tail = b""
    needle = b"check_for_update"
    f = None
    try:
        f = open(path, "wb")
        while total < size:
            want = min(FOTA_CHUNK_BYTES, size - total)
            data = None
            why = []  # short reason for each failed try, shown in the FOTA_ERROR report
            for attempt in range(FOTA_CHUNK_TRIES):
                try:
                    data = fota_chunk_get(total, sha12)
                    if len(data) != want:
                        raise RuntimeError("piece is {} bytes, expected {}".format(len(data), want))
                    break
                except Exception as e:
                    data = None
                    if str(e)[:4] == "ERR:":
                        raise
                    retries += 1
                    why.append(err_tag(e))
                    print("FOTA: piece at", total, "failed:", e)
                    if attempt < FOTA_CHUNK_TRIES - 1:
                        gc.collect()
                        animate_sleep(FOTA_CHUNK_PAUSE_SEC)
            if data is None:
                raise RuntimeError("piece at {} failed {} times ({})".format(total, FOTA_CHUNK_TRIES, "/".join(why)))
            total += len(data)
            h.update(data)
            f.write(data)
            if not found:
                window = tail + data
                if needle in window:
                    found = True
                tail = window[-24:]
            data = None
            feed_watchdog()
        f.close()
        f = None
        print("FOTA: saved", total, "bytes, retried pieces:", retries)
        return total, binascii.hexlify(h.digest()).decode(), found, retries
    finally:
        if f is not None:
            try:
                f.close()
            except Exception:
                pass
        gc.collect()
        feed_watchdog()


def fota_check_failed(e):
    """The manifest could not be fetched after all tries. Visible every time
    (FOTA_CHECK_RETRY = log only); WhatsApp alert (FOTA_ERROR) only when it
    keeps failing hour after hour."""
    global fota_check_fails
    fota_check_fails += 1
    n = fota_check_fails
    print("FOTA check failed:", e, "- hours in a row:", n)
    msg = "check failed: " + str(e) + " (hours in a row: " + str(n) + ")"
    if n == FOTA_ESCALATE_AFTER or (n > FOTA_ESCALATE_AFTER and n % 24 == 0):
        report("FOTA_ERROR", msg)
    else:
        report("FOTA_CHECK_RETRY", msg)


def check_for_update():
    stage("fota")
    """
    Never raises. Reboots the board only after a verified download.
    """
    global fota_reported_ok, fota_check_fails
    if not FOTA_ENABLED:
        return

    try:
        gc.collect()
        animate_sleep(FOTA_SETTLE_SEC)

        manifest = None
        last_err = None
        for attempt in range(FOTA_CHECK_TRIES):
            try:
                manifest = fota_get(FOTA_MANIFEST_URL).decode().strip()
                break
            except Exception as e:
                last_err = e
                print("FOTA: manifest attempt", attempt + 1, "failed:", e)
                if attempt < FOTA_CHECK_TRIES - 1:
                    gc.collect()
                    animate_sleep(FOTA_CHECK_PAUSE_SEC)

        if manifest is None:
            fota_check_failed(last_err)
            return

        if fota_check_fails >= FOTA_ESCALATE_AFTER:
            fota_reported_ok = False        # tell the log it is working again
        fota_check_fails = 0

        parts = manifest.split("|")

        if len(parts) not in (2, 3) or len(parts[0]) != 64:
            print("FOTA: no update info (", manifest[:30], ")")
            report("FOTA_ERROR", "bad manifest: " + manifest[:40])
            return

        want_sha = parts[0].lower()
        want_size = int(parts[1])
        kind = parts[2] if len(parts) == 3 else "py"

        if kind not in ("py", "mpy"):
            print("FOTA: unknown kind", kind)
            report("FOTA_REFUSED", "unknown kind " + kind[:10])
            return

        if want_size <= 0 or want_size > FOTA_MAX_BYTES:
            print("FOTA: refused size", want_size)
            report("FOTA_REFUSED", "size " + str(want_size) + " outside limit " + str(FOTA_MAX_BYTES))
            return

        st = fota_load_state()

        if want_sha == st.get("bad"):
            print("FOTA: that version failed before - skipped")
            report("FOTA_SKIPPED_BAD", "offered version " + want_sha[:12] + " was rolled back before")
            return

        if want_sha == file_sha256(running_file()):
            print("FOTA: up to date")
            if not fota_reported_ok:
                fota_reported_ok = True
                report("FOTA_UP_TO_DATE", "running " + want_sha[:12] + " (" + running_file() + ") up " + str(time.ticks_diff(time.ticks_ms(), boot_ms) // 1000) + "s cycle " + str(cycle_no))
            return

        if not main_supports_mpy():
            print("FOTA: main.py too old for this update")
            report("FOTA_REFUSED", "main.py is too old (no FOTA_MPY_V2 marker)")
            return

        # A board that has been up for a long time has fragmented memory and can fail
        # the download (seen 4 Dec). Restart once for this version so the download runs
        # on a clean board; the BOOT report says last=restart@..:fota. Never twice for
        # the same version (st["clean_tried"]), so a download that keeps failing cannot
        # cause a restart loop.
        up_s = time.ticks_diff(time.ticks_ms(), boot_ms) // 1000
        if up_s >= FOTA_FRESH_UPTIME_SEC and st.get("clean_tried") != want_sha[:12]:
            st["clean_tried"] = want_sha[:12]
            fota_save_state(st)
            flush_reports()
            stage("restart", "fota")
            feed_watchdog()
            time.sleep(2)
            machine.reset()
            return

        print("FOTA: update available,", want_size, "bytes")
        report("FOTA_UPDATE_FOUND", "new " + want_sha[:12] + " " + str(want_size) + " bytes, running " + APP_VER)

        ext = "mpy" if kind == "mpy" else "py"
        tmp = "app_tmp." + ext
        fota_remove("app_tmp.py")
        fota_remove("app_tmp.mpy")

        retries = 0
        try:
            total, got_sha, has_marker, retries = fota_download_chunks(tmp, want_sha[:12], want_size)
        except Exception as e:
            msg = str(e)
            if msg == "ERR:STALE":
                print("FOTA: file changed during download - will re-check")
                fota_remove(tmp)
                report("FOTA_CHECK_RETRY", "the update changed while downloading, re-checking next time")
                return
            else:
                raise

        if total != want_size:
            print("FOTA: size mismatch", total, want_size)
            fota_remove(tmp)
            report("FOTA_REFUSED", "size mismatch " + str(total) + " vs " + str(want_size))
            return

        if got_sha != want_sha:
            print("FOTA: hash mismatch - discarded")
            fota_remove(tmp)
            report("FOTA_REFUSED", "hash mismatch after download")
            return

        if not has_marker:
            print("FOTA: refused - update routine missing")
            fota_remove(tmp)
            report("FOTA_REFUSED", "update routine missing in new file")
            return

        # No syntax check here: compiling a big file needs a lot of RAM on
        # this board. main.py rolls back automatically if the new app fails.
        feed_watchdog()
        gc.collect()

        st["incoming"] = want_sha
        fota_save_state(st)

        fota_remove("app_new.py")
        fota_remove("app_new.mpy")
        os.rename(tmp, "app_new." + ext)

        print("FOTA: staged - rebooting to install")
        report("FOTA_STAGED", "staged " + want_sha[:12] + ", pieces retried " + str(retries) + ", rebooting to install")

        blink_health(GREEN, count=3, on_ms=200, off_ms=200)

        machine.reset()

    except Exception as e:
        print("FOTA check failed:", e)
        report("FOTA_ERROR", "update failed: " + str(e))
        fota_remove("app_tmp.py")
        fota_remove("app_tmp.mpy")
        feed_watchdog()


# ==============================================================
# 15. STARTUP
# ==============================================================

print()
print("====================================")
print(" Retirement Monitor Starting")
print("====================================")
print()

clear_all()

gc.collect()

print("Free heap at startup:", gc.mem_free())

try:
    APP_VER = file_sha256(running_file())[:12]
except Exception:
    APP_VER = "?"

print("App version:", APP_VER)

# Brief blue flash means ESP32 itself booted successfully.

fill_strip(health_strip, BLUE)
safe_sleep(1)
clear_strip(health_strip)


# ==============================================================
# 16. MAIN LOOP
# ==============================================================

consecutive_failures = 0
confirmed_good = False
boot_reported = False
wifi_down = False
google_down = False


def wifi_rssi():
    try:
        return wlan.status("rssi")
    except Exception:
        return "?"


def maybe_nightly_restart():
    """
    Restart the board about once a day, at night, so memory never stays
    fragmented for days. Only when: up 20+ hours, local clock is known and
    inside the night window, and the board is healthy (a cycle just succeeded).
    A restart resets the uptime, so this cannot repeat in a loop. Never raises.
    """
    try:
        if time.ticks_diff(time.ticks_ms(), boot_ms) // 1000 < NIGHTLY_RESTART_UPTIME_SEC:
            return
        t = time.localtime(time.time() + TZ_OFFSET_SEC)
        if t[0] < 2024:
            return                      # clock not set: do not guess
        h = t[3]
        if not (h >= NIGHTLY_RESTART_START_HOUR or h < NIGHTLY_RESTART_END_HOUR):
            return
        flush_reports()
        stage("restart", "nightly")
        feed_watchdog()
        time.sleep(2)
        machine.reset()
    except Exception:
        pass


def boot_report():
    """Once per boot, after the first time Wi-Fi is up."""
    try:
        cause = machine.reset_cause()
    except Exception:
        cause = "?"
    st = fota_load_state()
    if cause == 3:
        report("WATCHDOG_RESET", "the board was reset by the watchdog, last step before it: " + last_stage[:24])
    report(
        "BOOT",
        "cause={} heap={} rssi={} net={} last={} file={} fota pending={} trial={}".format(
            cause, gc.mem_free(), wifi_rssi(), str(wifi_ssid)[:24], last_stage[:24], running_file(), st.get("pending"), st.get("trial")
        )
    )
    bad = st.get("bad")
    if bad and st.get("bad_reported") != bad:
        report("ROLLBACK_DETECTED", "version " + str(bad)[:12] + " was rolled back by main.py")
        st["bad_reported"] = bad
        fota_save_state(st)

while True:

    try:

        print()
        print("------------------------------")
        stage("cycle")
        cycle_no += 1
        print("Starting update cycle")
        print("------------------------------")

        success, reason = update_display()

        if wlan.isconnected() and not boot_reported:
            boot_reported = True
            boot_report()

        if not confirmed_good:
            # A new app is confirmed good when its OWN parts work (local_health),
            # whatever the network did. If they do not, a trial app is not
            # confirmed: it restarts, and main.py rolls it back after its
            # trial boots. An already-confirmed app only reports it, once.
            bad = local_health()
            if bad is None:
                mark_good()
                confirmed_good = True
            else:
                print("Boot health check failed:", bad)
                if fota_load_state().get("pending"):
                    report("CRASH", "boot health check failed: " + bad)
                    feed_watchdog()
                    time.sleep(2)
                    machine.reset()
                else:
                    confirmed_good = True
                    report("RENDER_ERROR", "boot health check failed: " + bad)

        if success:

            consecutive_failures = 0
            wifi_bad = []

            if wifi_down:
                wifi_down = False
                report("WIFI_RECOVERED", "Wi-Fi is back")

            if google_down:
                google_down = False
                report("DATA_RECOVERED", "bot data is back")

            flush_reports()

            check_for_update()
            maybe_nightly_restart()

            print(
                "Successful update."
            )

            print(
                "Next normal update in 1 hour."
            )
            stage("idle")

            # LEDs remain displaying the latest validated data.
            animate_sleep(NORMAL_CHECK_INTERVAL_SEC)

        else:

            consecutive_failures += 1

            print(
                "Update failed."
            )

            print(
                "Consecutive failures:",
                consecutive_failures
            )

            # --------------------------------------------------
            # Last-resort automatic recovery
            # --------------------------------------------------

            if reason == "wifi" and not wifi_down:
                wifi_down = True
                report("WIFI_FAIL", "cannot join Wi-Fi")

            if reason != "wifi" and not google_down:
                google_down = True
                report("GOOGLE_FAIL", "no valid reply after " + str(GOOGLE_RETRIES) + " tries, took " + "/".join(str(x) for x in google_secs[:GOOGLE_RETRIES]) + " s, err " + "/".join(google_errs[:GOOGLE_RETRIES]))

            if reason == "google" and wifi_ssid and wifi_ssid not in wifi_bad and consecutive_failures >= WIFI_SWITCH_AFTER_FAILS:
                wifi_bad.append(wifi_ssid)
                report("WIFI_SWITCH", "no data via " + wifi_ssid[:24] + ", trying the next best network")
                disconnect_wifi()
                reason = "wifi"
            if consecutive_failures >= MAX_CONSECUTIVE_FAILURES:

                report("TOO_MANY_FAILURES", str(consecutive_failures) + " failed cycles, rebooting")

                print(
                    "Too many failures - rebooting ESP32"
                )

                blink_health(
                    RED,
                    count=3,
                    on_ms=150,
                    off_ms=150
                )

                safe_sleep(2)

                machine.reset()

            # --------------------------------------------------
            # Different retry delays depending on failure
            # --------------------------------------------------

            if reason == "wifi":

                print(
                    "Retrying Wi-Fi in",
                    WIFI_FAILURE_RETRY_SEC,
                    "seconds"
                )

                show_wait_state(RED)

                stage("retry")
                animate_sleep(
                    WIFI_FAILURE_RETRY_SEC
                )

            else:

                print(
                    "Retrying Google in",
                    GOOGLE_FAILURE_RETRY_SEC // 60,
                    "minutes"
                )

                show_wait_state(ORANGE)

                stage("retry")
                animate_sleep(
                    GOOGLE_FAILURE_RETRY_SEC
                )

    except Exception as e:

        # Catch unexpected errors so a minor software exception
        # cannot permanently kill the display.

        print(
            "Unexpected main-loop error:",
            e
        )

        report("CRASH", str(e))

        clear_strip(action_strip)

        blink_health(
            RED,
            count=5,
            on_ms=200,
            off_ms=200
        )

        gc.collect()

        safe_sleep(10)

        # Reboot into a clean state.
        machine.reset()
