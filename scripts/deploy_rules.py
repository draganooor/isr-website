"""Publishes firestore.rules and storage.rules to the Firebase project, so nobody has to paste them into the console.
Runs from .github/workflows/firebase-rules.yml whenever one of the files changes on main.
Needs the repository secret GCP_SA_KEY (same service account as the calendar sync) with the role
"Firebase Rules Admin" in Google Cloud → IAM."""
import json, os, sys
import requests
from google.oauth2 import service_account
from google.auth.transport.requests import Request

API = "https://firebaserules.googleapis.com/v1"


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
    sys.exit(0 if ok else 1)


if __name__ == "__main__":
    main()
