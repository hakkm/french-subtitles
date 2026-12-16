#!/usr/bin/env python3
"""Render Chrome Web Store screenshots (1280x800, 24-bit RGB) and small promo tile (440x280)."""

from pathlib import Path
import shutil
import subprocess
import tempfile
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT / "dist" / "cws-assets"
ICON_128 = ROOT / "extension" / "icons" / "icon-128.png"

BASE_CSS = """
:root {
  --bg: #f8f8f5;
  --surface: #ffffff;
  --surface-subtle: #eeefeb;
  --ink: #202522;
  --muted: #545e58;
  --hairline: #d8dcd6;
  --hairline-strong: #89938c;
  --accent: #285646;
  --accent-dark: #193f33;
  --accent-tint: #e4ede6;
}
* { box-sizing: border-box; margin: 0; padding: 0; }
html, body {
  width: 100%;
  height: 100%;
  overflow: hidden;
  background: var(--bg);
  color: var(--ink);
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "DejaVu Sans", system-ui, sans-serif;
  -webkit-font-smoothing: antialiased;
}
.serif { font-family: Georgia, "Liberation Serif", "DejaVu Serif", serif; }
.brand-row {
  display: flex;
  align-items: center;
  gap: 10px;
}
.badge-icon {
  width: 34px;
  height: 34px;
  border-radius: 8px;
  background: var(--accent);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}
.eyebrow {
  font-size: 13px;
  font-weight: 600;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: var(--accent);
}
.slide {
  width: 1280px;
  height: 800px;
  padding: 46px 56px;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  background: var(--bg);
}
.slide-head {
  display: flex;
  justify-content: space-between;
  align-items: flex-end;
  border-bottom: 1px solid var(--hairline);
  padding-bottom: 22px;
}
.slide-title {
  font-size: 38px;
  line-height: 1.12;
  font-weight: 600;
  letter-spacing: -0.025em;
  color: var(--ink);
  margin-top: 8px;
}
.slide-sub {
  font-size: 17px;
  color: var(--muted);
  margin-top: 8px;
}
.window {
  background: var(--surface);
  border: 1px solid var(--hairline);
  border-radius: 12px;
  overflow: hidden;
  box-shadow: 0 14px 36px rgba(32, 37, 34, 0.07);
}
.chrome-bar {
  height: 40px;
  background: var(--surface-subtle);
  border-bottom: 1px solid var(--hairline);
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 16px;
  font-size: 13px;
  color: var(--muted);
}
.dots { display: flex; gap: 7px; }
.dot { width: 10px; height: 10px; border-radius: 50%; background: #c7cdc5; }
.url-pill {
  background: var(--surface);
  border: 1px solid var(--hairline);
  border-radius: 999px;
  padding: 4px 16px;
  font-size: 12px;
  color: var(--muted);
}
.ext-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  background: var(--accent);
  color: #f8f8f5;
  padding: 4px 10px;
  border-radius: 6px;
  font-size: 12px;
  font-weight: 600;
}
.pill {
  display: inline-block;
  font-size: 12px;
  font-weight: 600;
  padding: 3px 10px;
  border-radius: 999px;
  background: var(--accent-tint);
  color: var(--accent);
}
.foot-strip {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 14px;
  color: var(--muted);
  border-top: 1px solid var(--hairline);
  padding-top: 16px;
}
"""

LOGO_SVG = """
<svg width="20" height="17" viewBox="0 0 30 26" fill="none" stroke="#f8f8f5" stroke-width="2.4">
  <rect x="1.5" y="3" width="27" height="20" rx="4"/>
  <path d="M6.5 14h6.5m2.5 0h8M9.5 18h11" stroke-linecap="round"/>
</svg>
"""

SCREENSHOT_1 = f"""<!doctype html><html><head><meta charset="utf-8"><style>{BASE_CSS}
.grid {{
  display: grid;
  grid-template-columns: 1.05fr 1.15fr;
  gap: 28px;
  flex: 1;
  margin: 26px 0;
  align-items: stretch;
}}
.video-stage {{
  position: relative;
  height: calc(100% - 40px);
  background: #1c2421;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  padding: 24px;
  color: #f8f8f5;
}}
.scene-label {{
  display: flex;
  justify-content: space-between;
  font-size: 13px;
  color: rgba(248, 248, 245, 0.72);
}}
.scene-art {{
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  position: relative;
}}
.film-frame {{
  width: 84%;
  height: 170px;
  border-radius: 10px;
  background: linear-gradient(135deg, #273731 0%, #1c2824 55%, #2b3e37 100%);
  border: 1px solid rgba(255,255,255,0.1);
  display: flex;
  align-items: center;
  justify-content: center;
  position: relative;
}}
.play-tri {{
  width: 48px;
  height: 48px;
  border-radius: 50%;
  background: rgba(248,248,245,0.14);
  display: flex;
  align-items: center;
  justify-content: center;
}}
.sub-overlay {{
  background: rgba(14, 18, 16, 0.88);
  border: 1px solid rgba(171, 206, 189, 0.45);
  border-radius: 8px;
  padding: 14px 18px;
  text-align: center;
  font-size: 21px;
  font-weight: 500;
  letter-spacing: -0.01em;
  color: #ffffff;
  margin-bottom: 14px;
}}
.scrubber {{
  display: flex;
  align-items: center;
  gap: 12px;
  font-size: 12px;
  color: rgba(248, 248, 245, 0.75);
}}
.track {{
  flex: 1;
  height: 5px;
  background: rgba(255,255,255,0.2);
  border-radius: 999px;
  overflow: hidden;
}}
.track-fill {{ width: 38%; height: 100%; background: #abcebd; }}
.doc-body {{
  padding: 24px 26px;
  height: calc(100% - 40px);
  display: flex;
  flex-direction: column;
  justify-content: space-between;
}}
.doc-title {{
  font-size: 20px;
  font-weight: 600;
  margin-bottom: 16px;
  display: flex;
  align-items: center;
  justify-content: space-between;
}}
table.doc-table {{
  width: 100%;
  border-collapse: collapse;
  font-size: 13.5px;
  border: 1px solid var(--hairline);
}}
table.doc-table th {{
  background: var(--surface-subtle);
  text-align: left;
  padding: 9px 10px;
  font-weight: 600;
  color: var(--muted);
  border: 1px solid var(--hairline);
  font-size: 12px;
}}
table.doc-table td {{
  padding: 12px 10px;
  border: 1px solid var(--hairline);
  vertical-align: top;
  line-height: 1.45;
}}
.expr-cell {{
  font-weight: 600;
  color: var(--ink);
  width: 26%;
}}
.rtl-cell {{
  direction: rtl;
  text-align: right;
  font-size: 14.5px;
}}
.source-footer {{
  background: #fbfbf9;
  font-size: 11.5px;
  color: var(--muted);
  padding: 8px 10px !important;
}}
.source-link {{
  color: var(--accent);
  font-weight: 600;
  text-decoration: underline;
  font-size: 13px;
  margin-left: 6px;
  white-space: nowrap;
}}
.reopen-callout {{
  margin-top: 16px;
  background: var(--accent-tint);
  border-radius: 8px;
  padding: 12px 14px;
  font-size: 13.5px;
  color: var(--accent-dark);
  display: flex;
  align-items: center;
  justify-content: space-between;
}}
</style></head><body>
<div class="slide">
  <div class="slide-head">
    <div>
      <div class="eyebrow">One-click video language capture</div>
      <h1 class="slide-title serif">Capture subtitles &amp; save to your Google Docs</h1>
      <p class="slide-sub">Grab live captions or video frames, translate with your AI provider, and jump back to the exact scene.</p>
    </div>
    <div class="brand-row">
      <div class="badge-icon">{LOGO_SVG}</div>
      <strong style="font-size:17px;">Scene Capture</strong>
    </div>
  </div>

  <div class="grid">
    <div class="window">
      <div class="chrome-bar">
        <div class="dots"><span class="dot"></span><span class="dot"></span><span class="dot"></span></div>
        <div class="url-pill">streaming-player.example/watch</div>
        <div class="ext-btn">{LOGO_SVG}<span>Capture ✓</span></div>
      </div>
      <div class="video-stage">
        <div class="scene-label">
          <span>Le Bureau des Légendes · S01E03</span>
          <span>Captions · FR</span>
        </div>
        <div class="scene-art">
          <div class="film-frame">
            <div class="play-tri">
              <svg width="18" height="18" viewBox="0 0 20 20" fill="#f8f8f5"><polygon points="6,4 16,10 6,16"/></svg>
            </div>
          </div>
        </div>
        <div>
          <div class="sub-overlay">« Il faut savoir lâcher prise. »</div>
          <div class="scrubber">
            <span>14:22</span>
            <div class="track"><div class="track-fill"></div></div>
            <span>38:10</span>
          </div>
        </div>
      </div>
    </div>

    <div class="window">
      <div class="chrome-bar">
        <div class="dots"><span class="dot"></span><span class="dot"></span><span class="dot"></span></div>
        <div class="url-pill">docs.google.com/document/d/…</div>
        <span class="pill">Saved</span>
      </div>
      <div class="doc-body">
        <div>
          <div class="doc-title serif">
            <span>French Scene Notes</span>
            <span style="font-size:12px;font-family:sans-serif;color:var(--muted);font-weight:500;">Your private Google Doc</span>
          </div>
          <table class="doc-table">
            <thead>
              <tr>
                <th>French</th>
                <th style="text-align:right;">Arabic</th>
                <th>English</th>
                <th>Explanation</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td class="expr-cell" rowspan="2">Il faut savoir lâcher prise.</td>
                <td class="rtl-cell">يجب أن تعرف كيف تتخلى عن التمسك بالأمر.</td>
                <td>You have to know how to let go.</td>
                <td>« Lâcher prise » signifie accepter de ne plus tout contrôler.</td>
              </tr>
              <tr>
                <td colspan="3" class="source-footer">
                  Le Bureau des Légendes · streaming-player.example
                  <span class="source-link">Open video 14:22</span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <div class="reopen-callout">
          <span><strong>Timestamped links:</strong> clicking <em>Open video 14:22</em> reopens the player at the exact moment.</span>
        </div>
      </div>
    </div>
  </div>

  <div class="foot-strip">
    <span>Works on YouTube, Netflix, Prime Video, Vimeo &amp; HTML5 players</span>
    <span>Bundled offline French &amp; English OCR · Vision fallback for any language</span>
  </div>
</div>
</body></html>"""

SCREENSHOT_2 = f"""<!doctype html><html><head><meta charset="utf-8"><style>{BASE_CSS}
.panel {{
  flex: 1;
  margin: 24px 0;
  display: flex;
  flex-direction: column;
}}
.opt-wrap {{
  padding: 26px 34px;
  display: flex;
  flex-direction: column;
  gap: 22px;
  height: calc(100% - 40px);
}}
.opt-top {{
  display: flex;
  justify-content: space-between;
  align-items: center;
  border-bottom: 1px solid var(--hairline);
  padding-bottom: 14px;
}}
.tabs {{ display: flex; gap: 24px; font-size: 14px; font-weight: 600; }}
.tab-active {{ color: var(--accent); border-bottom: 2px solid var(--accent); padding-bottom: 8px; }}
.tab-muted {{ color: var(--muted); padding-bottom: 8px; }}
.auto-bar {{
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 18px;
  background: var(--surface-subtle);
  border: 1px solid var(--hairline);
  border-radius: 10px;
  padding: 16px 20px;
}}
.toggle-row {{
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 14px;
}}
.toggle-row strong {{ font-size: 14px; display: block; margin-bottom: 2px; }}
.toggle-row span {{ font-size: 12.5px; color: var(--muted); }}
.switch {{
  width: 40px;
  height: 22px;
  border-radius: 999px;
  background: var(--accent);
  position: relative;
  flex-shrink: 0;
}}
.switch::after {{
  content: "";
  width: 16px;
  height: 16px;
  border-radius: 50%;
  background: #fff;
  position: absolute;
  top: 3px;
  right: 3px;
}}
table.nb {{
  width: 100%;
  border-collapse: collapse;
  font-size: 14px;
}}
table.nb th {{
  text-align: left;
  font-size: 12px;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--muted);
  padding: 10px 12px;
  border-bottom: 1px solid var(--hairline);
}}
table.nb td {{
  padding: 15px 12px;
  border-bottom: 1px solid var(--hairline);
}}
.btn-primary {{
  background: var(--accent);
  color: #fff;
  border-radius: 6px;
  padding: 8px 14px;
  font-size: 13px;
  font-weight: 600;
}}
.btn-ghost {{
  border: 1px solid var(--hairline-strong);
  color: var(--ink);
  border-radius: 6px;
  padding: 5px 12px;
  font-size: 12.5px;
  font-weight: 500;
}}
</style></head><body>
<div class="slide">
  <div class="slide-head">
    <div>
      <div class="eyebrow">Multi-language notebooks</div>
      <h1 class="slide-title serif">Any language pair, routed to the right Doc</h1>
      <p class="slide-sub">Configure 1–2 translations plus an optional explanation column for each language you study.</p>
    </div>
    <div class="brand-row">
      <div class="badge-icon">{LOGO_SVG}</div>
      <strong style="font-size:17px;">Scene Capture</strong>
    </div>
  </div>

  <div class="window panel">
    <div class="chrome-bar">
      <div class="dots"><span class="dot"></span><span class="dot"></span><span class="dot"></span></div>
      <div class="url-pill">Scene Capture · Options</div>
      <span style="font-size:12px;">Light / Dark theme</span>
    </div>
    <div class="opt-wrap">
      <div class="opt-top">
        <div class="tabs">
          <span class="tab-active">Notebooks</span>
          <span class="tab-muted">Settings &amp; queue</span>
        </div>
        <span class="btn-primary">+ Add notebook</span>
      </div>

      <div class="auto-bar">
        <div class="toggle-row">
          <div>
            <strong>Auto-detect source language</strong>
            <span>Routes each capture to the matching language notebook automatically.</span>
          </div>
          <div class="switch"></div>
        </div>
        <div class="toggle-row">
          <div>
            <strong>Auto-create dedicated Docs</strong>
            <span>Creates a new Google Doc automatically when you capture a new language.</span>
          </div>
          <div class="switch"></div>
        </div>
      </div>

      <table class="nb">
        <thead>
          <tr>
            <th>Status</th>
            <th>Languages</th>
            <th>Columns</th>
            <th>Google Doc</th>
            <th style="text-align:right;">Actions</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td><span class="pill">Active</span></td>
            <td><strong>French</strong> → Arabic, English</td>
            <td style="color:var(--muted);">Arabic · English · French explanation</td>
            <td>French Scene Notes</td>
            <td style="text-align:right;"><span class="btn-ghost">Open Doc</span></td>
          </tr>
          <tr>
            <td style="color:var(--muted);">Ready</td>
            <td><strong>Spanish</strong> → English</td>
            <td style="color:var(--muted);">English · Spanish explanation</td>
            <td>Spanish Scene Notes</td>
            <td style="text-align:right;"><span class="btn-ghost">Open Doc</span></td>
          </tr>
          <tr>
            <td style="color:var(--muted);">Ready</td>
            <td><strong>Japanese</strong> → English</td>
            <td style="color:var(--muted);">English · Japanese explanation</td>
            <td>Japanese Scene Notes</td>
            <td style="text-align:right;"><span class="btn-ghost">Open Doc</span></td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>

  <div class="foot-strip">
    <span>Supports RTL languages (Arabic, Hebrew, Persian, Urdu) per column</span>
    <span>Offline retry queue preserves every capture until Google Docs confirms the save</span>
  </div>
</div>
</body></html>"""

SCREENSHOT_3 = f"""<!doctype html><html><head><meta charset="utf-8"><style>{BASE_CSS}
.cards {{
  display: grid;
  grid-template-columns: 1.15fr 0.85fr;
  gap: 28px;
  flex: 1;
  margin: 26px 0;
}}
.card-body {{
  padding: 26px 28px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}}
.provider-item {{
  border: 1px solid var(--hairline);
  border-radius: 10px;
  padding: 15px 18px;
  display: flex;
  justify-content: space-between;
  align-items: center;
}}
.provider-item.selected {{
  border: 2px solid var(--accent);
  background: var(--accent-tint);
}}
.provider-item.selected .pill {{
  background: var(--accent);
  color: #fff;
}}
.provider-item strong {{ display: block; font-size: 15px; margin-bottom: 3px; }}
.provider-item span {{ font-size: 13px; color: var(--muted); }}
.step-list {{
  display: flex;
  flex-direction: column;
  gap: 16px;
  margin-top: 6px;
}}
.step-row {{
  display: flex;
  gap: 14px;
  align-items: flex-start;
}}
.step-num {{
  width: 28px;
  height: 28px;
  border-radius: 50%;
  background: var(--accent);
  color: #fff;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 13px;
  font-weight: 700;
  flex-shrink: 0;
}}
.step-row strong {{ display: block; font-size: 14.5px; margin-bottom: 2px; }}
.step-row p {{ font-size: 13px; color: var(--muted); line-height: 1.45; }}
.privacy-box {{
  margin-top: auto;
  border-top: 1px solid var(--hairline);
  padding-top: 16px;
  font-size: 13px;
  color: var(--muted);
  line-height: 1.5;
}}
</style></head><body>
<div class="slide">
  <div class="slide-head">
    <div>
      <div class="eyebrow">Bring your own AI &amp; your own Docs</div>
      <h1 class="slide-title serif">Private by design, with your choice of AI</h1>
      <p class="slide-sub">Zero intermediary servers — requests go straight from your browser to your chosen provider and Google Doc.</p>
    </div>
    <div class="brand-row">
      <div class="badge-icon">{LOGO_SVG}</div>
      <strong style="font-size:17px;">Scene Capture</strong>
    </div>
  </div>

  <div class="cards">
    <div class="window">
      <div class="chrome-bar">
        <div class="dots"><span class="dot"></span><span class="dot"></span><span class="dot"></span></div>
        <div class="url-pill">2 · Translation Provider</div>
        <span class="pill">BYOK</span>
      </div>
      <div class="card-body">
        <div class="provider-item selected">
          <div>
            <strong>Gemini · Free tier available</strong>
            <span>Connect a free Google AI Studio key in seconds. No automatic paid fallback.</span>
          </div>
          <span class="pill">Connected</span>
        </div>
        <div class="provider-item">
          <div>
            <strong>Gemini · Paid key &amp; custom model</strong>
            <span>Specify any vision-capable Gemini model ID with its own saved key.</span>
          </div>
        </div>
        <div class="provider-item">
          <div>
            <strong>OpenAI API &amp; Claude API</strong>
            <span>Use your own OpenAI or Anthropic API key for text and video frame captures.</span>
          </div>
        </div>
        <div class="provider-item">
          <div>
            <strong>OpenAI Codex · ChatGPT subscription</strong>
            <span>Optional local companion integration for desktop ChatGPT subscribers.</span>
          </div>
        </div>
      </div>
    </div>

    <div class="window">
      <div class="chrome-bar">
        <div class="dots"><span class="dot"></span><span class="dot"></span><span class="dot"></span></div>
        <div class="url-pill">3 · Google Docs Setup</div>
        <span>Private</span>
      </div>
      <div class="card-body" style="height:calc(100% - 40px);">
        <div class="step-list">
          <div class="step-row">
            <span class="step-num">1</span>
            <div>
              <strong>Sign in with Google or manual Apps Script</strong>
              <p>Create a Doc and bound Apps Script receiver automatically, or connect your own deployment URL and write token.</p>
            </div>
          </div>
          <div class="step-row">
            <span class="step-num">2</span>
            <div>
              <strong>Authorize once in your Google account</strong>
              <p>Notes write directly into your own private Google Doc — never shared with any external server.</p>
            </div>
          </div>
          <div class="step-row">
            <span class="step-num">3</span>
            <div>
              <strong>Press the toolbar icon on any video</strong>
              <p>Instant local OCR + AI translation + verified Google Docs save with automatic retry queue.</p>
            </div>
          </div>
        </div>
        <div class="privacy-box">
          <strong>Privacy first:</strong> Open source, no developer backend, no analytics, no tracking. API keys stay inside your browser profile.
        </div>
      </div>
    </div>
  </div>

  <div class="foot-strip">
    <span>Open source · github.com/hakkm/scene-capture</span>
    <span>No subscriptions · No telemetry · You own every Google Doc</span>
  </div>
</div>
</body></html>"""

PROMO_SMALL = f"""<!doctype html><html><head><meta charset="utf-8"><style>{BASE_CSS}
.promo {{
  width: 440px;
  height: 280px;
  background: var(--bg);
  padding: 26px 28px;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
}}
.promo-top {{
  display: flex;
  align-items: center;
  gap: 14px;
}}
.promo-badge {{
  width: 52px;
  height: 52px;
  border-radius: 13px;
  background: var(--accent);
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}}
.promo-title {{
  font-size: 27px;
  line-height: 1.08;
  font-weight: 600;
  color: var(--ink);
  letter-spacing: -0.02em;
}}
.promo-sub {{
  font-size: 14px;
  color: var(--muted);
  margin-top: 4px;
}}
.mini-card {{
  background: var(--surface);
  border: 1px solid var(--hairline);
  border-radius: 10px;
  padding: 13px 16px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}}
.mini-sub {{
  font-size: 14.5px;
  font-weight: 600;
  color: var(--ink);
}}
.mini-tr {{
  font-size: 12.5px;
  color: var(--muted);
  display: flex;
  justify-content: space-between;
  align-items: center;
}}
.mini-ts {{
  color: var(--accent);
  font-weight: 600;
  font-size: 12px;
  background: var(--accent-tint);
  padding: 2px 8px;
  border-radius: 999px;
}}
</style></head><body>
<div class="promo">
  <div class="promo-top">
    <div class="promo-badge">
      <svg width="32" height="27" viewBox="0 0 30 26" fill="none" stroke="#f8f8f5" stroke-width="2.2">
        <rect x="1.5" y="3" width="27" height="20" rx="4"/>
        <path d="M6.5 14h6.5m2.5 0h8M9.5 18h11" stroke-linecap="round"/>
      </svg>
    </div>
    <div>
      <div class="promo-title serif">Scene Capture</div>
      <div class="promo-sub">Video subtitles to Google Docs</div>
    </div>
  </div>
  <div class="mini-card">
    <div class="mini-sub">« Il faut savoir lâcher prise. »</div>
    <div class="mini-tr">
      <span>You have to know how to let go.</span>
      <span class="mini-ts">14:22 ↗</span>
    </div>
  </div>
  <div style="font-size:12px;color:var(--muted);display:flex;justify-content:space-between;">
    <span>Any language · AI translation</span>
    <span style="color:var(--accent);font-weight:600;">Private Google Docs</span>
  </div>
</div>
</body></html>"""


def render_html(html: str, width: int, height: int, out_path: Path) -> None:
    with tempfile.TemporaryDirectory() as td:
        td_path = Path(td)
        html_file = td_path / "page.html"
        raw_png = td_path / "raw.png"
        html_file.write_text(html, encoding="utf-8")
        subprocess.run(
            [
                "google-chrome",
                "--headless=new",
                "--disable-gpu",
                "--no-sandbox",
                "--hide-scrollbars",
                "--force-device-scale-factor=1",
                f"--window-size={width},{height}",
                f"--screenshot={raw_png}",
                html_file.as_uri(),
            ],
            check=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        # Convert to exact dimensions, 24-bit RGB PNG (no alpha channel per CWS spec)
        with Image.open(raw_png) as im:
            rgb = Image.new("RGB", im.size, (248, 248, 245))
            if im.mode in ("RGBA", "LA"):
                rgb.paste(im, mask=im.split()[-1])
            else:
                rgb.paste(im.convert("RGB"))
            if rgb.size != (width, height):
                rgb = rgb.crop((0, 0, width, height))
            rgb.save(out_path, format="PNG", optimize=True)


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    shutil.copy2(ICON_128, OUT_DIR / "store-icon-128x128.png")
    render_html(SCREENSHOT_1, 1280, 800, OUT_DIR / "screenshot-1-capture-to-doc.png")
    render_html(SCREENSHOT_2, 1280, 800, OUT_DIR / "screenshot-2-notebooks.png")
    render_html(SCREENSHOT_3, 1280, 800, OUT_DIR / "screenshot-3-providers-setup.png")
    render_html(PROMO_SMALL, 440, 280, OUT_DIR / "promo-small-440x280.png")

    for p in sorted(OUT_DIR.glob("*.png")):
        with Image.open(p) as im:
            print(f"{p.name}: {im.size[0]}x{im.size[1]} mode={im.mode} ({p.stat().st_size // 1024} KB)")


if __name__ == "__main__":
    main()
