"""One-time setup of the ISR app (app/) in the Firebase project, so native push messages work.

- reads the bundle id of the existing App Store app (id 6444895307) from Apple's public lookup
- registers the Android app (com.icreo.ibizastardustradio1) and the iOS app in Firebase (if not there yet)
- writes their config files: app/android/app/google-services.json, app/ios/App/App/GoogleService-Info.plist
  (no secrets: the same public web config as chat-config.json; access is guarded by firestore.rules)
- sets the iOS bundle id in the Xcode project
Runs from .github/workflows/app-firebase-setup.yml with GCP_SA_KEY (role "Firebase Admin" or "Firebase Management
Service Admin" in Google Cloud → IAM)."""
import base64, json, os, re, sys, time
import requests
from google.oauth2 import service_account
from google.auth.transport.requests import Request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
API = "https://firebase.googleapis.com/v1beta1"
ANDROID_PKG = "com.icreo.ibizastardustradio1"
APPSTORE_ID = "6444895307"
NAME = "Ibiza Stardust Radio app"


def main():
    r = requests.get("https://itunes.apple.com/lookup", params={"id": APPSTORE_ID}, timeout=30)
    res = (r.json().get("results") or [{}])[0] if r.ok else {}
    bundle = res.get("bundleId")
    print(f"App Store {APPSTORE_ID}: bundle id {bundle!r}, seller {res.get('sellerName')!r}, version {res.get('version')!r}")

    info = json.loads(os.environ["GCP_SA_KEY"])
    creds = service_account.Credentials.from_service_account_info(info, scopes=["https://www.googleapis.com/auth/cloud-platform"])
    creds.refresh(Request())
    s = requests.Session(); s.headers["Authorization"] = "Bearer " + creds.token
    project = json.load(open(os.path.join(ROOT, "chat-config.json")))["firebase"]["projectId"]
    base = f"{API}/projects/{project}"

    def call(method, url, **kw):
        r = s.request(method, url, timeout=60, **kw)
        if r.status_code == 403:
            print("::error::Firebase refused (403). Give the service account the role 'Firebase Admin' in Google Cloud → IAM.\n" + r.text[:500])
            sys.exit(1)
        r.raise_for_status()
        return r.json()

    def wait(op):
        while not op.get("done"):
            time.sleep(3); op = call("GET", f"{API}/{op['name']}")
        if op.get("error"):
            print("::error::" + json.dumps(op["error"])); sys.exit(1)
        return op["response"]

    def ensure(kind, key, value, extra):
        apps = call("GET", f"{base}/{kind}", params={"pageSize": 100}).get("apps", [])
        app = next((a for a in apps if a.get(key) == value), None)
        if app:
            print(f"{kind}: {value} already registered ({app['appId']})")
        else:
            app = wait(call("POST", f"{base}/{kind}", json={key: value, "displayName": NAME, **extra}))
            print(f"{kind}: {value} registered ({app['appId']})")
        cfg = call("GET", f"{API}/{app['name']}/config")
        return base64.b64decode(cfg["configFileContents"])

    open(os.path.join(ROOT, "app/android/app/google-services.json"), "wb").write(ensure("androidApps", "packageName", ANDROID_PKG, {}))
    if not bundle:
        print("::warning::no bundle id from the App Store lookup: iOS skipped"); return
    open(os.path.join(ROOT, "app/ios/App/App/GoogleService-Info.plist"), "wb").write(
        ensure("iosApps", "bundleId", bundle, {"appStoreId": APPSTORE_ID}))
    p = os.path.join(ROOT, "app/ios/App/App.xcodeproj/project.pbxproj")
    src = open(p).read()
    new = re.sub(r"PRODUCT_BUNDLE_IDENTIFIER = [^;]+;", f"PRODUCT_BUNDLE_IDENTIFIER = {bundle};", src)
    if new != src:
        open(p, "w").write(new); print("Xcode project: bundle id set")


if __name__ == "__main__":
    main()
