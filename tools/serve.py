#!/usr/bin/env python3
"""Tiny no-cache static server for development: python3 -I tools/serve.py [port] [dir]"""
import http.server, os, sys
port = int(sys.argv[1]) if len(sys.argv) > 1 else 8123
root = sys.argv[2] if len(sys.argv) > 2 else os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
class H(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **k): super().__init__(*a, directory=root, **k)
    def end_headers(self):
        self.send_header("Cache-Control", "no-store"); super().end_headers()
    def log_message(self, *a): pass
H.extensions_map.update({".js": "text/javascript", ".gz": "application/gzip", ".mjs": "text/javascript"})
http.server.ThreadingHTTPServer(("127.0.0.1", port), H).serve_forever()
