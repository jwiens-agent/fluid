#!/usr/bin/env python3
"""Round-1 live check: POST R, R0, H, H', hub Z, Z'', Z' to the real fluid-api.
Usage: python3 live_check.py [path-to-fluid-api]  (default target/debug/fluid-api)"""
import json, subprocess, sys, socket, urllib.request, os

BIN = sys.argv[1] if len(sys.argv) > 1 else "target/debug/fluid-api"
s = socket.socket(); s.bind(("127.0.0.1", 0)); port = s.getsockname()[1]; s.close()
addr = f"127.0.0.1:{port}"
p = subprocess.Popen([BIN], env={**os.environ, "FLUID_ADDR": addr}, stdout=subprocess.PIPE, text=True)
assert "listening" in p.stdout.readline()

def post(d):
    r = urllib.request.Request(f"http://{addr}/api/v1/calculate", json.dumps(d).encode(),
                               {"content-type": "application/json"})
    return json.load(urllib.request.urlopen(r))

def end(x):
    i, _, pt = x.partition(".")
    return {"id": i, "port": pt} if pt else {"id": i}
def pipe(v, i, a, b):
    if v == 1: return {"id": i, "from": end(a), "to": end(b)}
    return {"id": i, "a": end(a), "b": end(b), "route": [{"x": 0, "y": 0}, {"x": 1, "y": 0}]}
boiler = lambda i: {"id": i, "type": "boiler", "position": {"x": 0, "y": 0}, "parameters": {"supply_temp_f": 180.0}}
coil = lambda i, l, dt: {"id": i, "type": "coil", "position": {"x": 0, "y": 0}, "parameters": {"load_btu_hr": l, "dt_f": dt, "mode": "heating"}}
def doc(v, c, n, pp): return {"version": v, "components": c, "nodes": [{"id": x, "position": {"x": 0, "y": 0}} for x in n], "pipes": pp}

def R(v, c3, ja, fwd):
    x = pipe(v, "X", ja, "Jb") if fwd else pipe(v, "X", "Jb", ja)
    return doc(v, [boiler("B1"), coil("C1", 60000, 20), coil("C2", 40000, 20), coil("C3", *c3)], [ja, "Jb", "Jr"],
      [pipe(v, "P1", "B1.out", ja), pipe(v, "P2", ja, "C1.in"), pipe(v, "P3", "C1.out", "Jr"), pipe(v, "P4", ja, "C2.in"),
       pipe(v, "P5", "C2.out", "Jb"), pipe(v, "P6", "Jr", "B1.in"), pipe(v, "P7", "Jb", "C3.in"), pipe(v, "P8", "C3.out", "Jr"), x])
def H(v, swap, fwd):
    j1, j2 = ("J2", "J1") if swap else ("J1", "J2")
    x = pipe(v, "X", j1, j2) if fwd else pipe(v, "X", j2, j1)
    return doc(v, [boiler("B1"), coil("C1", 60000, 20), coil("CA", 10000, 20), coil("CB", 10000, 20)], ["J1", "J2"],
      [pipe(v, "S1", "B1.out", j2), pipe(v, "S2", j2, "C1.in"), pipe(v, "S3", "C1.out", "B1.in"),
       pipe(v, "L1", j1, "CA.in"), pipe(v, "L2", "CA.out", "CB.in"), pipe(v, "L3", "CB.out", j1), x])
def Z(v, hub, fwd):
    comps, nodes, pp = [], [hub], []
    for i in (1, 2, 3):
        b, c, j = f"B{i}", f"C{i}", f"J{i}"
        comps += [boiler(b), coil(c, 60000, 20)]; nodes.append(j)
        pp += [pipe(v, f"P{i}a", f"{b}.out", j), pipe(v, f"P{i}b", j, f"{c}.in"), pipe(v, f"P{i}c", f"{c}.out", f"{b}.in"),
               pipe(v, f"X{i}", j, hub) if fwd else pipe(v, f"X{i}", hub, j)]
    return doc(v, comps, nodes, pp)

fails = []
def check(name, cond, info=""):
    print(("PASS " if cond else "FAIL ") + name, info)
    if not cond: fails.append(name)
def errs(r): return sorted((e["code"], tuple(e.get("related_ids", [])) if False else e.get("element_id", e.get("id"))) for e in r.get("errors", []))
def codes(r): return sorted(e["code"] for e in r.get("errors", []))

try:
    XF = 4.640771319312989
    flows = []
    for v in (1, 2):
        for fwd in (True, False):
            r = post(R(v, (80000, 40), "Ja", fwd)); f = r["results"]["X"]["mass_flow_lb_hr"]; flows.append(f)
            check(f"R v{v} fwd={fwd}", r["status"] == "ok" and abs(f - XF) < 1e-7 * XF, f"X={f} dir={r['results']['X'].get('direction')}")
    check("R four runs identical", max(flows) - min(flows) < 1e-12 * XF)
    r = post(R(2, (80000, 40), "Jc", True)); check("R renamed Ja->Jc", r["status"] == "ok" and abs(r["results"]["X"]["mass_flow_lb_hr"] - XF) < 1e-7 * XF)
    for v in (1, 2):
        for fwd in (True, False):
            r = post(R(v, (40000, 20), "Ja", fwd)); check(f"R0 v{v} fwd={fwd}", r["status"] == "invalid" and codes(r) == ["zero_flow"] and not r["results"], str(r["errors"]))
            for sw in (False, True):
                r = post(H(v, sw, fwd)); check(f"H swap={sw} v{v} fwd={fwd}", r["status"] == "invalid" and codes(r) == ["zero_flow"] and not r["results"], str(r["errors"]))
    for hub in ("JZ", "J0", "J2b"):
        for v in (2, 1):
            for fwd in (True, False):
                if v == 1 and hub != "JZ": continue
                r = post(Z(v, hub, fwd))
                ids = sorted(json.dumps(e.get("related_ids") or e.get("element_ids") or e.get("pipe_id") or e.get("element_id")) for e in r["errors"])
                check(f"Z hub={hub} v{v} fwd={fwd}", r["status"] == "invalid" and codes(r) == ["zero_flow"] * 3 and not r["results"], " ".join(sorted(e["object_id"] for e in r["errors"])))
                check(f"Z objects hub={hub} v{v} fwd={fwd}", sorted(e["object_id"] for e in r["errors"]) == ["X1", "X2", "X3"])
    print("sample error:", json.dumps(post(Z(2, "JZ", True))["errors"][0]))
finally:
    p.kill()
print("FAILURES:", fails)
sys.exit(1 if fails else 0)
