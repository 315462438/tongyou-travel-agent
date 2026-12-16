"""Verify the deployed screenshot proxy limit without credentials or business writes.

Run from backend: .venv/bin/python scripts/check_screenshot_proxy.py
The nonexistent trip ID and missing Authorization ensure no extraction is invoked.
"""
import argparse
import json

import httpx


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--origin", action="store_true", help="Run on deployment host through its local nginx")
    args = parser.parse_args()
    base = "http://127.0.0.1" if args.origin else "https://17tongyou.com"
    url = base + "/travel/api/trips/proxy-upload-limit-probe/screenshot-draft"
    with httpx.Client(timeout=45, follow_redirects=False, trust_env=False) as client:
        # Valid base64 representation of exactly 10 MiB (synthetic zero bytes).
        # Authentication rejects it before image decoding or any model call.
        encoded_size = ((10 * 1024 * 1024 + 2) // 3) * 4
        body = json.dumps({"image": "A" * (encoded_size - 4) + "AA=="})
        response = client.post(url, content=body, headers={"Content-Type": "application/json"})
        assert response.status_code == 401, ("allowed screenshot request", response.status_code)
        print("10 MiB image-sized request reaches authentication: 401", flush=True)

        response = client.post(
            url, content=b" " * (15 * 1024 * 1024),
            headers={"Content-Type": "application/json", "Expect": "100-continue"},
        )
        assert response.status_code == 413, ("oversized request", response.status_code)
        print("15 MiB request remains blocked by proxy: 413")


if __name__ == "__main__":
    main()
