#!/usr/bin/env python3
"""Rebuild _bibliography/papers.bib from ADS.

Usage (from the repo root):  python bin/update_ads_bib.py
Needs an ADS API token in ~/.ads/dev_key or the ADS_API_TOKEN environment variable.
Keeps refereed articles, proceedings, preprints and software; drops abstracts, datasets and errata.
First-author refereed papers get selected={true} and appear on the about page.
"""
import json, os, re, urllib.parse, urllib.request

QUERY = 'author:"Finnerty, L" database:astronomy'
KEEP_TYPES = ("article", "inproceedings", "eprint", "software")
OUT = "_bibliography/papers.bib"

token = os.environ.get("ADS_API_TOKEN") or open(os.path.expanduser("~/.ads/dev_key")).read().strip()
H = {"Authorization": "Bearer " + token}


def ads_get(path, data=None):
    req = urllib.request.Request("https://api.adsabs.harvard.edu/v1/" + path, headers=dict(H, **({"Content-Type": "application/json"} if data else {})),
                                 data=json.dumps(data).encode() if data else None)
    return json.load(urllib.request.urlopen(req))


q = urllib.parse.urlencode({"q": QUERY, "fl": "bibcode,title,doctype", "rows": 500, "sort": "date desc"})
docs = ads_get("search/query?" + q)["response"]["docs"]
keep = [d["bibcode"] for d in docs if d["doctype"] in KEEP_TYPES and not d["title"][0].startswith("Correction")]
raw = ads_get("export/bibtex", {"bibcode": keep, "sort": "date desc"})["export"]
JOURNALS = {  # macro -> (full name, badge)
    r"\aj": ("The Astronomical Journal", "AJ"),
    r"\apj": ("The Astrophysical Journal", "ApJ"),
    r"\apjl": ("The Astrophysical Journal Letters", "ApJL"),
    r"\mnras": ("Monthly Notices of the Royal Astronomical Society", "MNRAS"),
    r"\aap": ("Astronomy & Astrophysics", "A&A"),
}
OTHER_ABBR = [  # (substring in journal/booktitle/howpublished, badge)
    ("Journal of Astronomical Telescopes", "JATIS"),
    ("Instrumentation for Astronomy", "SPIE"),
    ("Software and Cyberinfrastructure", "SPIE"),
    ("AASTCS", "AASTCS"),
    ("Cool Stars", "Cool Stars"),
    ("arXiv e-prints", "arXiv"),
    ("Astrophysics Source Code Library", "ASCL"),
]
REFEREED = {"AJ", "ApJ", "ApJL", "MNRAS", "A&A", "JATIS"}


entries = [e.strip() for e in re.split(r"\n(?=@)", raw) if e.strip().startswith("@")]
out = ["---\n---\n"]
for e in entries:
    head, body = e.split("\n", 1)
    m = re.match(r"@(\w+)\{(.+),$", head)
    etype, key = m.group(1).lower(), m.group(2)
    newkey = re.sub(r"[^A-Za-z0-9]", "", key)
    abbr = None
    for mac, (full, badge) in JOURNALS.items():
        pat = r"journal = \{" + re.escape(mac) + r"\}"
        if re.search(pat, body):
            body = re.sub(pat, lambda _: "journal = {%s}" % full, body)
            abbr = badge
    if abbr is None:
        for s, badge in OTHER_ABBR:
            if s in body:
                abbr = badge
                break
    if etype == "software":
        etype, abbr = "misc", abbr or "Software"
    author = re.search(r"author = \{(.*?)\},\n", body, re.S).group(1)
    first = author.startswith("{Finnerty}")
    extra = ["bibtex_show = {true}"]
    if abbr:
        extra.insert(0, "abbr = {%s}" % abbr)
    ads = re.search(r"adsurl = \{([^}]*)\}", body)
    if ads:
        extra.append("html = {%s}" % ads.group(1))
    ep = re.search(r"eprint = \{([^}]*)\}", body)
    if ep and re.search(r"archivePrefix = \{arXiv\}", body):
        extra.append("arxiv = {%s}" % ep.group(1))
    if first and abbr in REFEREED:
        extra.append("selected = {true}")
    body = re.sub(r"\s*adsnote = \{[^}]*\},?\n", "\n", body)
    out.append("@%s{%s,\n%s,\n%s" % (etype, newkey, ",\n".join("  " + x for x in extra), body))
open(OUT, "w").write("\n\n".join(out) + "\n")
print(f"wrote {len(entries)} entries to {OUT}")
