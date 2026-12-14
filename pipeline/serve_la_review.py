"""Serve a built SDS site for a local operator without changing its public files."""
import argparse
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit


class LocalMap(SimpleHTTPRequestHandler):
    def send_head(self):
        if self.headers.get('Host') != f'127.0.0.1:{self.server.server_port}':
            self.send_error(403)
            return None
        if urlsplit(self.path).path == '/sds-inspection/':
            self.path = '/map/index.html'
        path = Path(self.translate_path(self.path))
        if path.is_dir():
            path = path / 'index.html'
        if not path.resolve().is_relative_to(self.directory) or not path.is_file():
            self.send_error(404)
            return None
        return super().send_head()

    def log_message(self, *args):
        # Inspection URLs may name work locations.
        pass

    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        self.send_header('Referrer-Policy', 'no-referrer')
        self.send_header('X-Frame-Options', 'DENY')
        super().end_headers()


def server(root, port=0):
    root = Path(root).resolve(strict=True)
    if not (root / 'map/index.html').is_file() or not (root / 'js/map/la-scope.js').is_file():
        raise ValueError('Expected built SDS site root with map and scripts')
    return ThreadingHTTPServer(('127.0.0.1', port), partial(LocalMap, directory=root))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('root', type=Path, help='Built site directory only')
    parser.add_argument('--port', type=int, default=8050)
    options = parser.parse_args()
    with server(options.root, options.port) as http:
        print(f'http://127.0.0.1:{http.server_port}/sds-inspection/', flush=True)
        try:
            http.serve_forever()
        except KeyboardInterrupt:
            pass
