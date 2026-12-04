"""Tester harness: POST connectors fixtures to the real fluid-api binary.
Usage: python3 post_connectors.py [base_url]  (run from repo root)"""
import json, sys, glob, copy, urllib.request, urllib.error
BASE = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:18080"
fails = 0
def post(doc):
    req = urllib.request.Request(BASE + "/api/v1/calculate", json.dumps(doc).encode(), {"Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req) as r: return r.status, r.read()
    except urllib.error.HTTPError as e: return e.code, e.read()
def load(p): return json.load(open(p))
def check(name, ok, extra=""):
    global fails
    print(("PASS " if ok else "FAIL ") + name + " " + extra)
    if not ok: fails += 1
D = "schema/examples/v2/"
base_s, base_b = post(load(D + "valid/ac5-parallel-coils.json"))
check("baseline ac5 200 ok", base_s == 200 and json.loads(base_b)["status"] == "ok", str(base_s))
for f in ["valid/ac5-layouts.json", "../../v2/connectors/geometry-invalid/default-anchor-with-layout.json"]:
    p = D + ("connectors/" + f if f.startswith("valid") else "connectors/geometry-invalid/default-anchor-with-layout.json")
    s, b = post(load(p)); check(p + " == baseline", (s, b) == (base_s, base_b), str(s))
# AC5 with every non-default layout on every component, and on only one
SIDES = ["left-right","top-bottom","top","right","bottom","left"]
n = 0
for sides in SIDES:
    for sw in (False, True, None):
        for only in [None] + list(range(len(load(D + "valid/ac5-parallel-coils.json")["components"]))):
            d = copy.deepcopy(load(D + "valid/ac5-parallel-coils.json"))
            for i, c in enumerate(d["components"]):
                if only is None or i == only:
                    c["connectors"] = {"sides": sides}
                    if sw is not None: c["connectors"]["switched"] = sw
            s, b = post(d); n += 1
            if (s, b) != (base_s, base_b): check(f"ac5 {sides} sw={sw} only={only}", False, str(s))
check(f"{n} AC5 layout variants identical to baseline", True)
# every valid fixture x every layout on all components
for p in sorted(glob.glob(D + "valid/*.json")):
    s0, b0 = post(load(p)); bad = 0
    for sides in SIDES:
        for sw in (False, True):
            d = load(p)
            for c in d["components"]: c["connectors"] = {"sides": sides, "switched": sw}
            if post(d) != (s0, b0): bad += 1
    check(p + " x12 layouts identical", bad == 0 and s0 == 200, f"bad={bad}")
s, b = post(load(D + "connectors/valid/all-layouts.json")); j = json.loads(b)
errs = [e["code"] for e in j.get("errors", [])]
check("all-layouts: 24 pipe_open_end", s == 200 and j["status"] == "invalid" and errs == ["pipe_open_end"] * 24, f"{s} {len(errs)} {set(errs)}")
for p in sorted(glob.glob(D + "connectors/invalid/*.json")):
    s, b = post(load(p)); j = json.loads(b)
    check(p + " -> 422 schema_violation", s == 422 and "schema_violation" in b.decode(), f"{s} {b[:120]}")
PATHS = {"bad-sides": "connectors.sides", "null-connectors": "`connectors`", "unknown-connectors-field": "connectors.flip", "switched-string": "connectors.switched"}
for name, path in PATHS.items():
    s, b = post(load(D + "connectors/invalid/" + name + ".json")); m = b.decode()
    check(name + " names components[1] and " + path, s == 422 and "components[1]" in m and path in m, m[:200])
for i, c in enumerate(load(D + "valid/ac5-parallel-coils.json")["components"]):
    if c["type"] in ("source", "coil"):
        d = load(D + "valid/ac5-parallel-coils.json"); d["components"][i]["connectors"] = {"sides": {"top": None}}
        s, b = post(d); m = b.decode()
        check(f"object sides on component {i} -> 422 connectors.sides", s == 422 and f"components[{i}]" in m and "connectors.sides" in m, m[:200])
d = load(D + "valid/ac5-parallel-coils.json"); d["components"][1]["connectors"] = {"sides": "top"}
s, b = post(d); check("string sides control == baseline", (s, b) == (base_s, base_b), str(s))
print("PASS" if not fails else "FAIL", "FAILURES:", fails); sys.exit(1 if fails else 0)
