#!/usr/bin/env python3
"""Render into a NEW output directory; never deploy or reload Nginx."""
import argparse, re
from pathlib import Path
ap=argparse.ArgumentParser(); ap.add_argument("domains",type=Path); ap.add_argument("output",type=Path); ap.add_argument("--mode",choices=["http","tls"],required=True); ap.add_argument("--site",choices=["both","production","staging"],default="both"); a=ap.parse_args()
keys={"APP_DOMAIN","APP_WWW_DOMAIN","STAGING_DOMAIN","STAGING_WWW_DOMAIN"}; vals={}
for line in a.domains.read_text().splitlines():
    if not line.strip() or line.lstrip().startswith("#"): continue
    k,v=line.split("=",1)
    if k not in keys or k in vals or not re.fullmatch(r"[a-zA-Z0-9](?:[a-zA-Z0-9.-]*[a-zA-Z0-9])?",v) or any(not re.fullmatch(r"[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?",part) for part in v.split(".")): raise SystemExit("Invalid domain entry")
    vals[k]=v
if set(vals)!=keys or len(set(vals.values()))!=4: raise SystemExit("Four distinct domains required")
a.output.mkdir(parents=True,exist_ok=False)
files=["bootstrap-http"] if a.mode=="http" else ["production","staging"]
if a.mode=="tls" and a.site!="both": files=[a.site]
for name in files:
    text=(Path(__file__).parent/(name+".conf.template")).read_text()
    if name=="bootstrap-http" and a.site!="both":
        blocks=text.split("\nserver {")
        text=blocks[0]+"\n" if a.site=="production" else "server {"+blocks[1]
    for k,v in vals.items(): text=text.replace("@"+k+"@",v)
    (a.output/(name+".conf")).write_text(text)
