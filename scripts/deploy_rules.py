"""Publishes firestore.rules and storage.rules to the Firebase project, so nobody has to paste them into the console.
Runs from .github/workflows/firebase-rules.yml whenever one of the files changes on main.
Needs the repository secret GCP_SA_KEY (same service account as the calendar sync) with the role
"Firebase Rules Admin" in Google Cloud → IAM.
Also lets our own pages read photos from the bucket (CORS), which the press kit of the agency page needs: agency/kit.js puts
the photos into a PDF in the browser. Showing a photo works without it. Needs the role "Storage Admin" on the bucket."""
import json, os, sys
import requests
from google.oauth2 import service_account
from google.auth.transport.requests import Request

API = "https://firebaserules.googleapis.com/v1"
CORS = {"origin": ["https://ibizastardustradio.com", "https://www.ibizastardustradio.com", "https://stardustagency.com", "https://www.stardustagency.com"],
        "method": ["GET"], "responseHeader": ["Content-Type"], "maxAgeSeconds": 3600}


def photo_cors(info, bucket):
    """Adds CORS to the bucket; rules somebody else set there stay. True when it is in place."""
    creds = service_account.Credentials.from_service_account_info(info, scopes=["https://www.googleapis.com/auth/devstorage.full_control"])
    creds.refresh(Request())
    url, h = f"https://storage.googleapis.com/storage/v1/b/{bucket}", {"Authorization": "Bearer " + creds.token}
    r = requests.get(url, params={"fields": "cors"}, headers=h, timeout=60)
    if r.ok:
        old = r.json().get("cors") or []
        if CORS in old:
            print("photo bucket: CORS already set"); return True
        r = requests.patch(url, params={"fields": "cors"}, headers=h, json={"cors": [c for c in old if c.get("origin") != CORS["origin"]] + [CORS]}, timeout=60)
    if not r.ok:
        print(f"::error::photo bucket: CORS not set ({r.status_code}).{' The service account needs the role Storage Admin on the bucket.' if r.status_code == 403 else ''}"); return False
    print("photo bucket: CORS set"); return True


def main():
    info = json.loads(os.environ["GCP_SA_KEY"])
    creds = service_account.Credentials.from_service_account_info(info, scopes=["https://www.googleapis.com/auth/firebase"])
    creds.refresh(Request())
    s = requests.Session(); s.headers["Authorization"] = "Bearer " + creds.token
    project = info["project_id"]
    bucket = json.load(open("chat-config.json"))["firebase"]["storageBucket"]
    ok = True
    for file, release in (("firestore.rules", "cloud.firestore"), ("storage.rules", f"firebase.storage/{bucket}")):
        src = open(file).read()
        r = s.post(f"{API}/projects/{project}/rulesets", json={"source": {"files": [{"name": file, "content": src}]}}, timeout=60)
        if not r.ok:
            ok = False
            hint = " The service account needs the role 'Firebase Rules Admin' (Google Cloud → IAM)." if r.status_code == 403 else ""
            print(f"::error::{file}: creating the ruleset failed ({r.status_code}).{hint}\n{r.text[:2000]}"); continue
        ruleset = r.json()["name"]
        name = f"projects/{project}/releases/{release}"
        r = s.patch(f"{API}/{name}", json={"release": {"name": name, "rulesetName": ruleset}}, timeout=60)
        if r.status_code == 404:  # release doesn't exist yet
            r = s.post(f"{API}/projects/{project}/releases", json={"name": name, "rulesetName": ruleset}, timeout=60)
        if not r.ok:
            ok = False; print(f"::error::{file}: publishing failed ({r.status_code}).\n{r.text[:2000]}"); continue
        print(f"{file}: published ({ruleset.rsplit('/', 1)[-1]})")
    ok = photo_cors(info, bucket) and ok
    sys.exit(0 if ok else 1)


if __name__ == "__main__":
    main()
