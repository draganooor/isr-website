import json, os, requests
from google.oauth2 import service_account
from google.auth.transport.requests import Request
info = json.loads(os.environ["GCP_SA_KEY"])
c = service_account.Credentials.from_service_account_info(info, scopes=["https://www.googleapis.com/auth/firebase"]); c.refresh(Request())
s = requests.Session(); s.headers["Authorization"] = "Bearer " + c.token
D = "/databases/(default)/documents/"
U = "u1"
auth = {"uid": U, "token": {"email_verified": False, "email": "x@y.z"}}
acc = {"value": {"data": {"slug": "dj-x", "role": "resident", "disabled": False}}}
rules = {"value": {"data": {"hours": {"5": ["19", "20"], "6": ["20"]}, "max": {"2027-01": 1}}}}
def mocks(cnt_before, cnt_after, slot_exists=False, slot_after=True, slot_after_data=None, have_rules=True):
    m = [{"function": "get", "args": [{"exactValue": D + "access/" + U}], "result": acc},
         {"function": "exists", "args": [{"exactValue": D + "access/" + U}], "result": {"value": True}},
         {"function": "exists", "args": [{"exactValue": D + "admins/x@y.z"}], "result": {"value": False}},
         {"function": "exists", "args": [{"exactValue": D + "bookrules/" + U}], "result": {"value": have_rules}},
         {"function": "get", "args": [{"exactValue": D + "bookrules/" + U}], "result": rules},
         {"function": "exists", "args": [{"exactValue": D + "bookcount/u1_2027-01"}], "result": {"value": cnt_before is not None}},
         {"function": "get", "args": [{"exactValue": D + "bookcount/u1_2027-01"}], "result": {"value": {"data": cnt_before or {}}}},
         {"function": "existsAfter", "args": [{"exactValue": D + "bookcount/u1_2027-01"}], "result": {"value": cnt_after is not None}},
         {"function": "getAfter", "args": [{"exactValue": D + "bookcount/u1_2027-01"}], "result": {"value": {"data": cnt_after or {}}}},
         {"function": "exists", "args": [{"exactValue": D + "slots/2027-01-08_20"}], "result": {"value": slot_exists}},
         {"function": "existsAfter", "args": [{"exactValue": D + "slots/2027-01-08_20"}], "result": {"value": slot_after}},
         {"function": "getAfter", "args": [{"exactValue": D + "slots/2027-01-08_20"}], "result": {"value": {"data": slot_after_data or {"uid": U, "date": "2027-01-08"}}}},
         {"function": "get", "args": [{"exactValue": D + "slots/2027-01-08_20"}], "result": {"value": {"data": {"uid": U, "date": "2027-01-08"}}}}]
    return m
T = "2026-12-20T10:00:00Z"
def slot(hour="20", date="2027-01-08"):
    return {"auth": auth, "path": D + f"slots/{date}_{hour}", "method": "create", "time": T,
            "resource": {"data": {"uid": U, "slug": "dj-x", "name": "X", "date": date, "hour": hour, "t": T}}}
cases = [
 ("book within limit", "ALLOW", slot(), mocks(None, {"n": 1, "last": "2027-01-08_20"})),
 ("book over limit", "DENY", slot(), mocks({"n": 1}, {"n": 2, "last": "2027-01-08_20"})),
 ("book without count", "DENY", slot(), mocks(None, None)),
 ("book wrong hour", "DENY", slot("15"), mocks(None, {"n": 1, "last": "2027-01-08_15"})),
 ("no rules yet -> page check only", "ALLOW", slot("15"), mocks(None, None, have_rules=False)),
 ("count +1 with own new slot", "ALLOW", {"auth": auth, "path": D + "bookcount/u1_2027-01", "method": "create", "time": T, "resource": {"data": {"n": 1, "last": "2027-01-08_20"}}}, mocks(None, None)),
 ("count -1 without cancelling", "DENY", {"auth": auth, "path": D + "bookcount/u1_2027-01", "method": "update", "time": T, "resource": {"data": {"n": 0, "last": "2027-01-08_20"}}}, mocks({"n": 1}, None, slot_exists=True, slot_after=True)),
 ("count -1 with cancel", "ALLOW", {"auth": auth, "path": D + "bookcount/u1_2027-01", "method": "update", "time": T, "resource": {"data": {"n": 0, "last": "2027-01-08_20"}}}, mocks({"n": 1}, None, slot_exists=True, slot_after=False)),
]
tc = []
for name, exp, req, fm in cases:
    req = dict(req); res = None
    if req["method"] == "update":
        res = {"data": {"n": 1, "last": "2027-01-08_20"}}
    t = {"expectation": exp, "request": req, "functionMocks": fm}
    if res: t["resource"] = res
    tc.append(t)
src = open("firestore.rules").read()
r = s.post(f"https://firebaserules.googleapis.com/v1/projects/{info['project_id']}:test", json={"source": {"files": [{"name": "firestore.rules", "content": src}]}, "testSuite": {"testCases": tc}}, timeout=60)
print(r.status_code)
j = r.json()
for iss in j.get("issues", []): print("ISSUE", iss)
for (name, exp, _, _), res in zip(cases, j.get("testResults", [])):
    print("TEST", name, exp, res.get("state"), res.get("debugMessages", [])[:3], (res.get("errorPosition") or ""))
if not j.get("testResults"): print(json.dumps(j)[:3000])
