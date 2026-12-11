"""Regenerate the README screenshots: `just screenshots`.

Renders source/ in SurveyCTO's field plug-in test harness (preview.html,
which supplies the template rendering and host functions), then captures
the rendered field at phone width. The answer is an invented example, never
a real measurement: no device, network or respondent data goes into the
images.
"""

import json
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
HARNESS = ROOT / ".claude/skills/surveycto-skill/assets/field-plugin-test-harness/preview.html"
OUT = Path(__file__).resolve().parent

# Invented example values (Lagos, Nigeria), shaped like a 1.6.0 answer
EXAMPLE = {
    "timestamp": "2026-03-10T09:41:00.000Z", "plugin_version": "1.6.0",
    "platform": "android", "operator_source": "sim",
    "sim_country": "NG", "sim_operator": "MTN Nigeria", "sim_operator_id": "62130",
    "connection_type": "cellular", "effective_type": "4g",
    "downlink_mbps": "10", "rtt_ms": "100",
    "ping_ms": "48", "jitter_ms": "6", "server_colo": "LOS",
    "download_mbps": "18.42", "upload_mbps": "6.15",
    "isp_name": "MTN Nigeria", "isp_asn": "AS29465", "isp_country": "NG",
    "isp_is_satellite": "false", "ping_loss_pct": "0",
    "server_time": "2026-03-10T09:40:59.612Z", "clock_offset_s": "0",
    "network_changed": "false", "save_data": "false",
    "capture_count": "1", "capture_trigger": "tap",
    "ping_loaded_down_ms": "212", "ping_loaded_up_ms": "164",
    "dns_ms": "38", "connect_ms": "142", "tls_ms": "71",
    "http_protocol": "http/2", "tls_version": "TLSv1.3",
    "captive_portal": "no",
    "reach": "yourserver.surveycto.com=310", "reach_ok": "1/1",
}

FIELD = {
    "FIELDTYPE": "text", "LANGUAGE": "English",
    "LABEL": "Capture network signal",
    "HINT": "Tap the button to measure the connection.",
    "APPEARANCE": "custom-network-cell-info",
    "CONSTRAINTMESSAGE": "", "REQUIREDMESSAGE": "",
    "QUESTION_PLACEHOLDER_LABEL": "", "READONLY": False,
    "MEDIAIMAGE": "", "MEDIAAUDIO": "", "MEDIAVIDEO": "",
    "METADATA": "", "PARAMETERS": [], "PRECONFIGURED_INTENT": False,
    "CURRENT_ANSWER": "",
}

SHOTS = {
    "ready.png": {},
    "result.png": {"CURRENT_ANSWER": json.dumps(EXAMPLE)},
}


def render(harness, props):
    """Render the field in the harness and return the srcdoc it built."""
    harness.evaluate(
        """p => { const t = document.querySelector('#fixture-json');
                  t.value = JSON.stringify(p); t.dispatchEvent(new Event('input')); }""",
        props,
    )
    # The harness re-renders after a short delay; wait for this fixture
    harness.wait_for_function(
        """p => document.querySelector('#preview').srcdoc.includes(
                 JSON.stringify(p).slice(1, -1))""",
        arg=props,
    )
    return harness.eval_on_selector("#preview", "f => f.srcdoc")


def main():
    with sync_playwright() as p:
        browser = p.chromium.launch()
        harness = browser.new_page()
        harness.goto(HARNESS.as_uri())
        harness.click('[data-toggle="platform"] [data-value="android-collect"]')
        harness.set_input_files("#file-folder", str(ROOT / "source"))
        harness.wait_for_function("document.querySelector('#src-js').value.includes('clearAnswer')")

        # Phone width, in the example's time zone so "Measured at" shows its
        # local time
        phone = browser.new_page(viewport={"width": 400, "height": 100}, device_scale_factor=2,
                                 timezone_id="Africa/Lagos", locale="en-US")
        # No requests leave the page: the shots show stored values only
        phone.route("**/*", lambda route: route.abort())
        for name, overrides in SHOTS.items():
            phone.set_content(render(harness, {**FIELD, **overrides}))
            # Collect's WebView default font is the system sans-serif;
            # headless Chromium's is a serif
            phone.add_style_tag(content="html { font-family: Roboto, 'Segoe UI', sans-serif; }")
            phone.wait_for_timeout(300)
            phone.screenshot(path=str(OUT / name), full_page=True)
            print("wrote", (OUT / name).relative_to(ROOT))
        browser.close()


if __name__ == "__main__":
    sys.exit(main())
