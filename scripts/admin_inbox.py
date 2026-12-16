"""Hands an admin-only value (e.g. the Plausible shared link) to Firestore adminconfig/{doc} without it ever being
readable in this public repo or in the public Actions log, and without a new GitHub secret.

Step 1 (no admin-inbox/*.enc in the repo): makes a fresh RSA key, keeps the private half in Firestore
private/adminInbox (only the service account and admins reach it) and prints the public half.
Step 2: Claude encrypts the value with that public key (openssl pkeyutl -encrypt -pkeyopt rsa_padding_mode:oaep) and
pushes it as admin-inbox/<doc>.<field>.enc. This run decrypts it, writes adminconfig/<doc> {field: value}, prints
only the doc and field names and deletes the private key, so the ciphertext in git history is useless afterwards."""
import base64, glob, os, re, subprocess, sys, tempfile
from sync_calendar import session
from paypal_donations import FS

KEY = "private/adminInbox"


def main():
    s, project = session()
    fs = FS(s, project)
    files = sorted(glob.glob("admin-inbox/*.enc"))
    if not files:
        pem = subprocess.run(["openssl", "genpkey", "-algorithm", "RSA", "-pkeyopt", "rsa_keygen_bits:3072"],
                             check=True, capture_output=True, text=True).stdout
        fs.set(KEY, {"pem": pem}, merge=False)
        pub = subprocess.run(["openssl", "pkey", "-pubout"], input=pem, check=True, capture_output=True, text=True).stdout
        print("public key for admin-inbox:\n" + pub)
        return
    pem = (fs.get(KEY) or {}).get("pem")
    if not pem:
        sys.exit("no inbox key in Firestore: run once without admin-inbox/*.enc first")
    with tempfile.NamedTemporaryFile("w", suffix=".pem", delete=False) as k:
        k.write(pem)
    for f in files:
        m = re.fullmatch(r"admin-inbox/([A-Za-z0-9_-]+)\.([A-Za-z0-9_]+)\.enc", f)
        if not m:
            sys.exit(f"bad file name {f}")
        raw = base64.b64decode(open(f).read())
        val = subprocess.run(["openssl", "pkeyutl", "-decrypt", "-inkey", k.name, "-pkeyopt", "rsa_padding_mode:oaep"],
                             input=raw, check=True, capture_output=True).stdout.decode().strip()
        fs.set(f"adminconfig/{m[1]}", {m[2]: val})
        print(f"written adminconfig/{m[1]}.{m[2]} ({len(val)} chars)")
    os.unlink(k.name)
    s.delete(f"{fs.base}/{KEY}", timeout=30).raise_for_status()
    print("inbox key deleted")


if __name__ == "__main__":
    main()
