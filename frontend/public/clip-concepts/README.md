# Clip Generator: five design concepts

Open any of the five HTML files directly in a browser. Keep `concepts.css`, `concepts.js`, and the existing `../demo/clip-source.mp4` in their relative locations. No install, build, CDN, or backend is required. Navigation 01–05 switches concepts.

These are original alternative directions for the existing Clip Generator, not claims about a dated design trend. They preserve the source, aspect ratio, caption, clip length/count, language, topic, and hook configuration workflow.

| File | Design read and purpose | Energy / Rhythm / Motion |
| --- | --- | --- |
| 01-cutroom.html | Dark workstation for repeated editing. Source and action left, live frame center, controls right. Lime identifies the commit action; low luminance keeps attention on footage. | 2 / 2 / 1 |
| 02-paper.html | Warm editorial desk for creators who think in stories. Sequential settings on the left, framed proof on the right. Georgia gives the story editorial weight; rust marks the action. | 2 / 3 / 1 |
| 03-focus.html | Light blue guided setup for occasional users. Three working steps progressively disclose decisions while the preview stays visible. Blue anchors the next action. | 1 / 2 / 1 |
| 04-production.html | Olive production board for operators reviewing a handoff. Ingest, configure, and review columns expose the entire production recipe. Section rules establish workflow ownership. | 2 / 2 / 1 |
| 05-screening.html | Dark screening room for visual judgment. Large preview first, compact source strip underneath, settings and action in the inspector. Warm peach separates the action from footage. | 2 / 3 / 1 |

Segoe UI supplies readable native controls without font downloads; Georgia is reserved for Paper Edit's editorial voice. Spacing separates source, creative choices, and final review rather than filling a dashboard template. Panels group one decision domain; the frame shadow separates footage from its stage. No decorative icons, avatars, statistics, gradients, or invented activity. Motion is limited to press and hover feedback, with reduced motion support. Fixed light palettes represent desk workflows; fixed dark palettes represent video viewing environments. Each concept deliberately evaluates one art direction, so there is no theme toggle.

Working interactions: local file preview, sample video playback and seeking, validated YouTube links, frame ratios, object-fit control, caption treatment, settings disclosure, guided steps, review modal, Escape dismissal, and JSON configuration download. Captions are visibly labeled sample overlays and are not transcribed. Hook, language, duration, count, and topic are exported configuration choices, not simulated processing. YouTube playback/download and actual rendering require backend integration.

The five HTML entry points share a small native CSS/JavaScript implementation. This keeps control behavior consistent across five genuinely different compositions without adding framework or package dependencies. Existing application source files are unchanged.

## Validation

PASS: Native JavaScript syntax checked with `node --check frontend/public/clip-concepts/concepts.js`.

PASS: `frontend/tests/clip-concepts.e2e.mjs` exercised all five concepts in Chromium, including invalid and valid links, local video selection, sample playback, seek, aspect ratios, captions, framing, clip settings, disclosure, modal close, Escape, and parsed JSON download. The Focus concept also passed step navigation and its missing-source guard.

PASS: All five pages were checked at 375, 768, 1024, and 1440 pixels with no document horizontal overflow or JavaScript page errors. Ten screenshots and the per-concept report are saved in `frontend/test-results/clip-concepts/`.

PASS: Body text contrast exceeded 4.5:1 for each palette. Tab focus was exercised and reduced motion was enabled during browser validation. This is targeted validation, not a complete accessibility certification.

PASS: Five distinct layout structures and their design reasons are documented above. Sample content and disconnected rendering are identified in the interface; no fabricated usage metrics or testimonials are shown.

The first test attempt failed because the Windows test path retained URL-encoded spaces. It was corrected to use Node's `fileURLToPath`; the final full run passed. Screenshot inspection also caught theme colors inheriting from the root instead of the body; this was fixed and the full run repeated.
