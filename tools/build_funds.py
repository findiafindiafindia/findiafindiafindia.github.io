#!/usr/bin/env python3
"""Build fund-list.json for the "What if you had invested" page from AMFI's NAVAll.txt.

Usage:  python3 build_funds.py NAVAll.txt fund-list.json [minimum_to_keep]

AMFI layout (semicolon separated), with category and fund house on their own lines:
    Scheme Code;ISIN Div Payout/ ISIN Growth;ISIN Div Reinvestment;Scheme Name;Plan;Option;Net Asset Value;Date
    Open Ended Schemes(Debt Scheme - Liquid Fund)
    Axis Mutual Fund
    120503;INF...;INF...;Axis Liquid Fund;Regular Plan;Growth;2750.1234;17-Dec-2026

Kept: growth options only (no IDCW, dividend payout or reinvestment), with a NAV dated within ACTIVE_DAYS of the
newest date in the file. Everything else is dropped. Nothing here ranks or recommends a fund.
"""
import sys, re, json, datetime

ACTIVE_DAYS = 30
MON = {m: i + 1 for i, m in enumerate(['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'])}
BAD = re.compile(r'\b(idcw|dividend|payout|reinvest|reinvestment|bonus|income distribution)\b', re.I)

def day(s):
    p = s.strip().split('-')
    if len(p) != 3: return None
    m = MON.get(p[1].strip()[:3].lower())
    try: d = datetime.date(int(p[2]), m, int(p[0]))
    except Exception: return None
    return (d - datetime.date(1970, 1, 1)).days

def parse(text):
    ix = {'name': 3, 'plan': 4, 'opt': 5, 'nav': 6, 'date': 7}
    cat = amc = ''
    rows, seen_codes, skipped = [], set(), {'no_nav': 0, 'not_growth': 0, 'dup': 0}
    for ln in text.splitlines():
        ln = ln.strip()
        if not ln: continue
        if ';' not in ln:
            m = re.match(r'^(Open Ended|Close Ended|Closed Ended|Interval Fund)[^(]*\((.*)\)\s*$', ln, re.I)
            if m: cat = m.group(2).strip()
            else: amc = ln
            continue
        f = [x.strip() for x in ln.split(';')]
        if f[0].lower() == 'scheme code':
            h = [x.lower() for x in f]
            for k, t in (('name', 'scheme name'), ('plan', 'plan'), ('opt', 'option'), ('nav', 'net asset value'), ('date', 'date')):
                ix[k] = h.index(t) if t in h else -1
            if ix['name'] < 0: ix['name'] = 3
            continue
        if not f[0].isdigit(): continue
        try: nav = float(f[ix['nav']] if ix['nav'] >= 0 else f[-2])
        except Exception: skipped['no_nav'] += 1; continue
        dd = day(f[ix['date']] if ix['date'] >= 0 else f[-1])
        if not (nav > 0) or dd is None: skipped['no_nav'] += 1; continue
        name = f[ix['name']]
        plan = f[ix['plan']] if ix['plan'] >= 0 and ix['plan'] < len(f) else ''
        opt = f[ix['opt']] if ix['opt'] >= 0 and ix['opt'] < len(f) else ''
        full = name
        for extra in (plan, opt):
            if extra and extra.lower() not in full.lower(): full += ' - ' + extra
        probe = re.sub(r'dividend yield', '', full, flags=re.I)
        if BAD.search(probe) or (opt and not re.search(r'growth', opt, re.I)):
            skipped['not_growth'] += 1; continue
        if f[0] in seen_codes: skipped['dup'] += 1; continue
        seen_codes.add(f[0])
        rows.append((f[0], re.sub(r'\s+', ' ', full), cat, amc, dd))
    return rows, skipped

def main():
    src, dst = sys.argv[1], sys.argv[2]
    minkeep = int(sys.argv[3]) if len(sys.argv) > 3 else 1000   # refuse to overwrite a good list with a broken download
    text = open(src, 'r', encoding='utf-8', errors='replace').read()
    rows, skipped = parse(text)
    if len(rows) < 30: sys.exit('Only %d growth schemes parsed. Is this really NAVAll.txt?' % len(rows))
    newest = max(r[4] for r in rows)
    keep = [r for r in rows if newest - r[4] <= ACTIVE_DAYS]
    if len(keep) < minkeep: sys.exit('Only %d active growth schemes found (need at least %d). Not writing %s.' % (len(keep), minkeep, dst))
    cats = sorted({r[2] for r in keep}); amcs = sorted({r[3] for r in keep})
    ci = {c: i for i, c in enumerate(cats)}; ai = {a: i for i, a in enumerate(amcs)}
    keep.sort(key=lambda r: r[1])
    asof = (datetime.date(1970, 1, 1) + datetime.timedelta(days=newest))
    out = {'src': 'AMFI NAVAll.txt', 'asof': asof.strftime('%d %b %Y'), 'asofDay': newest, 'activeDays': ACTIVE_DAYS,
           'cats': cats, 'amcs': amcs, 'f': [[int(r[0]), r[1], ci[r[2]], ai[r[3]], r[4]] for r in keep]}
    json.dump(out, open(dst, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    print('growth schemes parsed:', len(rows), '| dropped as stale:', len(rows) - len(keep), '| kept:', len(keep),
          '| skipped (no NAV / not growth / duplicate):', skipped['no_nav'], skipped['not_growth'], skipped['dup'],
          '| categories:', len(cats), '| fund houses:', len(amcs), '| as of', out['asof'])

if __name__ == '__main__':
    main()
