"""Read-only check: lists every document in "guests" (no writes), so the import of the old guest form can be compared
with the sheet. Prints one line per guest: rank by submission time (the admin page shows the newest 300), id, status,
imported, importRow, copy state, name."""
from sync_calendar import session, val


def main():
    s, project = session()
    fs = f"https://firestore.googleapis.com/v1/projects/{project}/databases/(default)/documents"
    r = s.post(fs + ":runQuery", json={"structuredQuery": {"from": [{"collectionId": "guests"}]}}, timeout=120); r.raise_for_status()
    docs = [(d["document"]["name"].rsplit("/", 1)[1], {k: val(v) for k, v in d["document"].get("fields", {}).items()})
            for d in r.json() if d.get("document")]
    docs.sort(key=lambda x: str(x[1].get("t") or ""), reverse=True)
    print("guests total:", len(docs))
    for i, (gid, g) in enumerate(docs, 1):
        print("G", i, gid, g.get("status"), bool(g.get("imported")), g.get("importRow"), g.get("copy"), str(g.get("t"))[:19], "|", g.get("name"), sep="\t")


if __name__ == "__main__":
    main()
