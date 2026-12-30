"""Test server for run.sh: serves the website copy and writes the driver's reports to a file."""
import functools
import http.server
import os
import sys
import urllib.parse

root, out = sys.argv[1], sys.argv[2]


class H(http.server.SimpleHTTPRequestHandler):
    def do_GET(self):
        if self.path.startswith("/__log?"):
            with open(out, "a") as f:
                f.write(urllib.parse.unquote(self.path[7:]) + "\n")
            self.send_response(204)
            self.end_headers()
            return
        if self.path.startswith("/__shot?"):  # has run.sh taken this screenshot yet?
            name = os.path.basename(self.path[8:])
            self.send_response(200 if os.path.exists(os.path.join(os.path.dirname(out), name + ".done")) else 404)
            self.end_headers()
            return
        super().do_GET()

    def log_message(self, *a):
        pass


http.server.ThreadingHTTPServer(("127.0.0.1", 8123), functools.partial(H, directory=root)).serve_forever()
