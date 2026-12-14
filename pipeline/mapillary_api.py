"""Small, read-only Mapillary client shared by inventory and imagery review."""
from __future__ import annotations

from datetime import datetime, timezone
import json
import math
from typing import Any
import urllib.error
import urllib.parse
import urllib.request

ROOT = "https://graph.mapillary.com"
MAX_PAGES = 10


class MapillaryError(RuntimeError):
    """Safe for QA logs. Never include a response body, cursor or request URL."""


class _Direct(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def capture_day(value: Any) -> str | None:
    """UTC calendar date of a Mapillary millisecond timestamp, if known."""
    try:
        ms = int(value)
        if ms > 0:
            return datetime.fromtimestamp(ms / 1000, timezone.utc).date().isoformat()
    except (ValueError, TypeError, OverflowError, OSError):
        pass
    return None


def _page(endpoint: str, params: dict, token: str, session: Any) -> dict:
    url = f"{ROOT}/{endpoint}"
    headers = {"Authorization": f"OAuth {token}", "User-Agent": "StreetDesignStudio/4.0"}
    try:
        if session is None:
            request = urllib.request.Request(f"{url}?{urllib.parse.urlencode(params)}", headers=headers)
            with urllib.request.build_opener(_Direct).open(request, timeout=20) as response:
                data = json.load(response)
        else:
            response = session.get(url, params=params, headers=headers, timeout=25, allow_redirects=False)
            if response.status_code != 200:
                raise MapillaryError(f"{endpoint} HTTP {response.status_code}")
            data = response.json()
    except urllib.error.HTTPError as exc:
        raise MapillaryError(f"{endpoint} HTTP {exc.code}") from None
    except MapillaryError:
        raise
    except ValueError:
        raise MapillaryError(f"{endpoint} malformed JSON") from None
    except Exception:
        raise MapillaryError(f"{endpoint} transport failure") from None
    if not isinstance(data, dict) or "error" in data or not isinstance(data.get("data"), list):
        raise MapillaryError(f"{endpoint} invalid response")
    return data


def graph_rows(endpoint: str, params: dict, token: str, *, session: Any = None) -> list[dict]:
    """Return complete, unique, geolocated rows or raise. Follow only bounded cursors."""
    if endpoint not in ("images", "map_features"):
        raise ValueError("unknown Mapillary endpoint")
    if not token.strip():
        raise MapillaryError("MAPILLARY_ACCESS_TOKEN not configured")
    query = dict(params)
    rows: dict[str, dict] = {}
    seen: set[str] = set()
    for _ in range(MAX_PAGES):
        page = _page(endpoint, query, token, session)
        for row in page["data"]:
            if not isinstance(row, dict) or not row.get("id"):
                raise MapillaryError(f"{endpoint} invalid record")
            geom = row.get("geometry")
            coords = geom.get("coordinates") if isinstance(geom, dict) else None
            if (not isinstance(coords, list) or len(coords) != 2 or geom.get("type") != "Point"
                    or not all(type(v) in (int, float) and math.isfinite(v) for v in coords)
                    or abs(coords[0]) > 180 or abs(coords[1]) > 90):
                raise MapillaryError(f"{endpoint} invalid location")
            if query.get("bbox"):
                west, south, east, north = map(float, query["bbox"].split(","))
                if not (west - 1e-6 <= coords[0] <= east + 1e-6 and south - 1e-6 <= coords[1] <= north + 1e-6):
                    raise MapillaryError(f"{endpoint} outside requested extent")
            rows.setdefault(str(row["id"]), row)
        paging = page.get("paging", {})
        if not isinstance(paging, dict):
            raise MapillaryError(f"{endpoint} invalid pagination")
        if not paging.get("next"):
            return list(rows.values())
        # The provider's next URL can contain credentials. Never request or record it.
        cursors = paging.get("cursors")
        after = cursors.get("after") if isinstance(cursors, dict) else None
        if not isinstance(after, str) or not after or after in seen:
            raise MapillaryError(f"{endpoint} incomplete pagination")
        seen.add(after)
        query["after"] = after
    raise MapillaryError(f"{endpoint} page limit reached; reduce the area")
