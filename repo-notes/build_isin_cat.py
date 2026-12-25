#!/usr/bin/env python3
"""Build isin-cat.json for the "Import your holdings" page from AMFI's NAVAll.txt.

Usage:  python3 build_isin_cat.py NAVAll.txt isin-cat.json

Maps every fund ISIN (growth, payout and reinvestment ISINs, regular and direct) to the AMFI category printed above it
in the file, for example "Equity Scheme - Large Cap Fund", and to the AMFI scheme code. Each value is code * 1000 + category number. The page decides the asset class from that category and the
fund name. Keys drop the common "INF" prefix to keep the file small. Nothing here ranks or recommends a fund.
"""
import sys, re, json, datetime

ISIN = re.compile(r'^[A-Z]{2}[A-Z0-9]{9}[0-9]$')

def main():
    src, dst = sys.argv[1], sys.argv[2]
    text = open(src, 'r', encoding='utf-8', errors='replace').read()
    cat = ''; cats = []; ci = {}; m = {}; newest = 0; n = 0
    for ln in text.splitlines():
        ln = ln.strip()
        if not ln: continue
        if ';' not in ln:
            g = re.match(r'^(Open Ended|Close Ended|Closed Ended|Interval Fund)[^(]*\((.*)\)\s*$', ln, re.I)
            if g:
                cat = re.sub(r'\s+', ' ', g.group(2)).strip()
                if cat not in ci: ci[cat] = len(cats); cats.append(cat)
            continue
        f = [x.strip() for x in ln.split(';')]
        if not f[0].isdigit() or len(f) < 4 or not cat: continue
        n += 1
        for col in (1, 2):
            v = f[col]
            if ISIN.match(v):
                m[v[3:] if v.startswith('INF') else v] = int(f[0]) * 1000 + ci[cat]
        try:
            d = datetime.datetime.strptime(f[-1], '%d-%b-%Y').date()
            newest = max(newest, (d - datetime.date(1970, 1, 1)).days)
        except Exception: pass
    if n < 5000 or len(m) < 5000: sys.exit('Only %d schemes and %d ISINs parsed. Is this really NAVAll.txt? Not writing %s.' % (n, len(m), dst))
    asof = (datetime.date(1970, 1, 1) + datetime.timedelta(days=newest)).strftime('%d %b %Y') if newest else ''
    json.dump({'src': 'AMFI NAVAll.txt', 'asof': asof, 'pre': 'INF', 'c': cats, 'm': m}, open(dst, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    print('schemes:', n, '| ISINs:', len(m), '| categories:', len(cats), '| as of', asof)

if __name__ == '__main__':
    main()
