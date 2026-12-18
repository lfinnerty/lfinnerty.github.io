#!/usr/bin/env python3
"""Export the static data behind the website's data browser (_pages/data_browser.md) from a KPIC-XCORR checkout.

    python bin/export_data_browser.py /path/to/KPIC-XCORR-Rebase [--hide-after INSTRUMENT=YYYY-MM-DD ...]

Reads the checkout's own browser modules (tools/data_browser/data.py, labels.py) and tables (docs/archive_table.csv,
docs/planet_properties*.csv, the archive-summary index cache), so it needs that checkout's Python environment
(numpy, pandas, dash). Writes assets/json/data_browser/{planets,refs,archives}.json. Only the Targets, Coverage and
archive-table views are exported: no spectra, XCORR grids, retrievals, assessments, runfiles or cluster state.

Magellan data are never exported (ALWAYS_HIDE: WINERED, our own non-public Magellan programs); everything else is
also downloadable from public archives. --hide-after INSTRUMENT=DATE also drops that instrument's archives observed on
or after DATE (e.g. data still in a proprietary period); repeat it per instrument. DATE may be 'all' to drop the
instrument entirely.
"""
import argparse
import json
import os
import sys

import numpy as np

OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'assets', 'json', 'data_browser')
MERGE_GAP = 1e-3   # same as the app's Coverage tab: order intervals closer than this fraction of the wavelength are merged
### instrument families, as in the app (colour follows the family)
FAMILIES = [('KPIC / NIRSPEC', ('KPIC', 'NIRSPEC', 'NIRSPEC1')), ('IGRINS', ('IGRINS', 'IGRINS-2')),
            ('CRIRES / CRIRES+', ('CRIRES', 'CRIRESplus')), ('CARMENES', ('CARMENES',)),
            ('HARPS / HARPS-N / NIRPS', ('HARPS', 'HARPS-N', 'NIRPS')), ('ESPRESSO', ('ESPRESSO',)),
            ('SPIRou / ESPaDOnS', ('SPIRou', 'ESPaDOnS'))]
FAMILY_OF = {i: f for f, insts in FAMILIES for i in insts}
### planet-table columns never exported (internal flags, coordinates, our own target-ranking scores)
### instruments never exported, whatever the options: Magellan (non-public, our own programs)
ALWAYS_HIDE = {'WINERED': 'all'}
SKIP_COLS = {'matched', 'tran_flag', 'rv_flag', 'sy_snum', 'ra', 'dec', 'tr_score', 'em_score'}


def merged(lo, hi):
    lo, hi = np.atleast_1d(np.asarray(lo, float)), np.atleast_1d(np.asarray(hi, float))
    ok = np.isfinite(lo) & np.isfinite(hi)
    lo, hi = lo[ok], hi[ok]
    if lo.size < 2:
        return lo, hi
    o = np.argsort(lo)
    lo, hi = lo[o], hi[o]
    out_lo, out_hi = [lo[0]], [hi[0]]
    for a0, b0 in zip(lo[1:], hi[1:]):
        if a0 <= out_hi[-1] * (1 + MERGE_GAP):
            out_hi[-1] = max(out_hi[-1], b0)
        else:
            out_lo.append(a0)
            out_hi.append(b0)
    return np.array(out_lo), np.array(out_hi)


def clean(v, nd=5):
    """ JSON-safe value: NaN -> None, floats rounded to nd significant digits """
    if v is None:
        return None
    if isinstance(v, (bool, np.bool_)):
        return bool(v)
    if isinstance(v, (int, np.integer)):
        return int(v)
    if isinstance(v, (float, np.floating)):
        return None if not np.isfinite(v) else float('%.*g' % (nd, v))
    return v


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('repo', help='KPIC-XCORR checkout to read')
    ap.add_argument('--hide-after', action='append', default=[], metavar='INSTRUMENT=DATE')
    ap.add_argument('--out', default=OUT)
    args = ap.parse_args()
    repo = os.path.abspath(args.repo)
    sys.path[:0] = [os.path.join(repo, 'tools', 'data_browser'), os.path.join(repo, 'tools')]
    import data
    import labels as L
    from planet_db import QUANTITIES, DERIVED

    hide = dict(ALWAYS_HIDE)
    for h in args.hide_after:
        inst, date = h.split('=', 1)
        hide[inst] = date

    arch = data.archive_table()
    meta, _, orders = data.archive_metadata(list(arch['archive']))
    sup = data.superseded_by(arch['archive'])
    arch = arch.merge(meta[['archive', 'n_orders']], on='archive', how='left')
    keep = np.ones(len(arch), bool)
    for inst, date in hide.items():
        m = (arch['instrument'] == inst).values
        if date != 'all':
            m &= (arch['night'].astype(str) >= date).values
        print('hiding %d %s archives%s' % (m.sum(), inst, '' if date == 'all' else ' from %s on' % date))
        keep &= ~m
    arch = arch[keep].reset_index(drop=True)

    archives = []
    for r in arch.itertuples(index=False):
        lo, hi = orders.get(r.archive, ([r.wave_lo], [r.wave_hi]))
        lo, hi = merged(lo, hi)
        archives.append(dict(planet=r.planet, archive=r.archive, night=str(r.night), instrument=r.instrument,
                             family=FAMILY_OF.get(r.instrument, 'Other'), band=clean(r.band), type=r.type,
                             wave_lo=clean(r.wave_lo, 4), wave_hi=clean(r.wave_hi, 4),
                             phase_start=clean(r.phase_start, 4), phase_end=clean(r.phase_end, 4),
                             frames=clean(r.frames), hours=clean(r.wall_time_h, 3), n_orders=clean(r.n_orders),
                             superseded=bool(sup.get(r.archive)),
                             orders=[[clean(a, 5), clean(b, 5)] for a, b in zip(lo, hi)]))

    planets = data.planet_table()
    planets = planets[planets['planet'].isin(arch['planet'])].reset_index(drop=True)
    ### the archive counts and instrument lists recomputed from what is exported (hidden archives not counted)
    grp = arch.groupby('planet')
    planets['n_archives'] = planets['planet'].map(grp.size()).fillna(0).astype(int)
    planets['instruments'] = planets['planet'].map(grp['instrument'].agg(lambda s: ', '.join(sorted(set(s))))).fillna('')
    num = [c for c in planets.columns if c not in SKIP_COLS and np.issubdtype(planets[c].dtype, np.number)
           and not c.endswith(('_err1', '_err2'))]
    labels = {c: L.quantity_label(c, note=True) for c, _, _ in QUANTITIES + DERIVED}
    for c in L.QUANTITY_TEX:
        labels.setdefault(c, L.quantity_label(c))
    labels['n_archives'] = 'Archives'
    columns = [dict(id=c, html=labels.get(c, c), plain=L.plain_unicode(labels.get(c, c))) for c in num]
    rows = [dict(planet=p, hostname=h, instruments=i, **{c: clean(v) for c, v in zip(num, vals)})
            for p, h, i, *vals in planets[['planet', 'hostname', 'instruments'] + num].itertuples(index=False)]
    transit = {r.planet: [clean(r.pl_trandur, 4), clean(r.pl_orbper, 8)] for r in planets.itertuples(index=False)
               if r.tran_flag == 1 and np.isfinite(r.pl_trandur) and np.isfinite(r.pl_orbper)}

    refs_df = data.planet_refs()
    refs = {}
    for q in refs_df[refs_df['planet'].isin(planets['planet'])].itertuples(index=False):
        e1, e2 = q.err1, q.err2
        err = '' if not np.isfinite(e1) else ('±%.4g' % e1 if np.isclose(e1, -e2) else '+%.4g / %.4g' % (e1, e2))
        lab, unit = L.QUANTITY_TEX.get(q.quantity, (q.label, q.unit))
        refs.setdefault(q.planet, []).append([L.tex_to_html(lab), '%.6g' % q.value, err, L.tex_to_html(unit), q.source,
                                              q.reference or q.bibcode, q.scix_url])

    os.makedirs(args.out, exist_ok=True)
    out = dict(planets=dict(columns=columns, rows=rows, transit=transit), refs=refs, archives=archives)
    for name, obj in out.items():
        path = os.path.join(args.out, name + '.json')
        tmp = path + '.tmp'
        with open(tmp, 'w') as f:
            json.dump(obj, f, separators=(',', ':'), ensure_ascii=False)
        os.replace(tmp, path)
        print('%-14s %7.1f kB' % (name + '.json', os.path.getsize(path) / 1e3))
    print('%d archives, %d planets, %d instruments' % (len(archives), len(rows), arch['instrument'].nunique()))


if __name__ == '__main__':
    main()
