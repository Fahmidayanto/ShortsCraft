# ShortsCraft Enterprise Architecture & Path Standard

This document details the global enterprise-grade directory structure, component taxonomy, data flow, and runtime infrastructure for **ShortsCraft**.

---

## 1. System Topology & Service Ports

ShortsCraft operates as an integrated multi-service video generation platform:

\+---------------------------------------------------------------------------------------+
|                                    ShortsCraft Platform                               |
+---------------------------------------------------------------------------------------+
                                           |
                   +-----------------------+-----------------------+
                   |                                               |
                   v                                               v
     [Frontend: Vite + React 18]                     [Remotion Renderer Service]
           Port: 5175                                       Port: 3100
                   |                                               |
                   +-----------------------+-----------------------+
                                           |
                                           v
                             [FastAPI Backend Engine]
                                   Port: 8001
                                (MCP: /mcp stream)
                                           |
                   +-----------------------+-----------------------+
                   |                                               |
                   v                                               v
        [MinIO S3 Storage]                            [Neon PostgreSQL Cloud]
         API: 9002 (9000)                                AWS ap-southeast-1
       Console: 9003 (9001)                             (Pooled SSL Connection)
\
| Service | Port (Host:Container) | Protocol | Responsibility |
| :--- | :--- | :--- | :--- |
| **Frontend** | ŏ5:5175\ | HTTP / WS | Web UI dashboard, video editor, Remotion preview, social scheduler |
| **Backend API** | \8001:8000\ | HTTP / SSE | Job orchestration, transcription, face tracking, LLM routing, MCP bridge |
| **Renderer** | È0:3100\ | HTTP | Headless Chrome Remotion composition rendering container |
| **MinIO S3** | \9002:9000\ | S3 / HTTP | Object storage for processed videos, audio stems, thumbnails, hooks |
| **MinIO Console** | \9003:9001\ | HTTP | Web management console for MinIO buckets and access policies |
| **Neon PostgreSQL** | Cloud (ţ2\) | PostgreSQL | High-durability ACID relational database with connection pooling |

---

## 2. Frontend Domain-Driven Architecture (\rontend/src/\)

The frontend follows a domain-driven modular structure to ensure high cohesion, low coupling, and global maintainability.

\frontend/src/
|-- components/
|   |-- auth/                     # Identity, credentials, and account settings
|   |   |-- AccountPage.jsx       # User profile and linked accounts overview
|   |   |-- ApiKeysCard.jsx       # BYOK API key management (Gemini, OpenAI, etc.)
|   |   |-- AuthPage.jsx          # Login, signup, and reset forms
|   |   |-- DeleteAccountCard.jsx # GDPR/compliance account deletion
|   |   |-- InvoicesCard.jsx      # Billing history and receipts
|   |   |-- LoginModal.jsx        # Quick authentication modal overlay
|   |   |-- OAuthConsent.jsx      # Social platform authorization screen
|   |   |-- auth.css              # Authentication-specific styles
|   |   \-- index.js             # Auth domain barrel export
|   |
|   |-- studio/                   # Video creation, rendering, and curation
|   |   |-- ClipEditor.jsx        # In-browser clip trimming and timing editor
|   |   |-- ClipGeneratorStudio.jsx# Primary video processing interface
|   |   |-- Gallery.jsx           # Clip listing and grid view
|   |   |-- GalleryCard.jsx       # Individual clip preview and action card
|   |   |-- MediaInput.jsx        # YouTube URL, local file, and cloud input
|   |   |-- ProcessingAnimation.jsx# Real-time pipeline step progress visualizer
|   |   |-- ReframeEditor.jsx     # Face-tracking crop and 9:16 reframe tool
|   |   |-- RemotionPreview.jsx   # Client-side Remotion Player integration
|   |   |-- ResultCard.jsx        # Post-process card with export & social actions
|   |   |-- SaaShortsTab.jsx      # SaaS & product showcase shorts workflow
|   |   |-- StudioClip.jsx        # Timeline and layer composition view
|   |   |-- ThumbnailStudio.jsx   # AI thumbnail generation and styling
|   |   |-- UGCGallery.jsx        # User-generated style inspiration gallery
|   |   |-- StudioClip.css        # Studio timeline styling
|   |   \-- index.js             # Studio domain barrel export
|   |
|   |-- social/                   # Cross-platform publishing and metrics
|   |   |-- AnalyticsView.jsx     # Post-performance and engagement trends
|   |   |-- CalendarView.jsx      # Drag-and-drop weekly social schedule
|   |   |-- SocialAccountsView.jsx# Connected YouTube, TikTok, Reels accounts
|   |   |-- SocialAnalyticsCard.jsx# Channel aggregate metrics card
|   |   |-- TikTokDraftNotice.jsx # TikTok Content Posting API compliance notice
|   |   |-- CalendarSocial.css    # Social scheduler stylesheet
|   |   \-- index.js             # Social domain barrel export
|   |
|   |-- modals/                   # Focused interactive modal dialogs
|   |   |-- HookModal.jsx         # Hook text and template customizer
|   |   |-- PlanChoiceModal.jsx   # Subscription and tier selector
|   |   |-- ScheduleWeekModal.jsx # Auto-scheduler configuration dialog
|   |   |-- SubtitleModal.jsx     # Kinetic caption font, color, and animation editor
|   |   |-- TopUpModal.jsx        # Credit top-up and token refill modal
|   |   |-- TranslateModal.jsx    # Multi-language dubbing and subtitle translation
|   |   |-- TrialUpgradeModal.jsx # Quota limit warning and upgrade prompt
|   |   |-- WatermarkModal.jsx    # Custom watermark position and opacity editor
|   |   |-- ScheduleWeekModal.css # Scheduler modal stylesheet
|   |   \-- index.js             # Modals domain barrel export
|   |
|   |-- layout/                   # Application shell and navigational chrome
|   |   |-- AdvancedBanner.jsx    # System notifications and feature announcements
|   |   |-- ClipTutorial.jsx      # Interactive onboarding walkthrough
|   |   |-- HistoryTab.jsx        # Past generation history log
|   |   |-- KeyInput.jsx          # Inline API key setup indicator
|   |   |-- McpConnectCard.jsx    # Model Context Protocol bridge helper
|   |   |-- NordicDashboard.jsx   # Main application sidebar and frame
|   |   |-- PricingPage.jsx       # Dedicated pricing and plans route
|   |   |-- PricingSection.jsx    # Embeddable pricing matrix component
|   |   |-- ProfileMenu.jsx       # Top-right user avatar and menu dropdown
|   |   |-- StarBanner.jsx        # GitHub star and community incentive banner
|   |   |-- TrialGate.jsx         # Feature gate for free-tier users
|   |   |-- UsageMeter.jsx        # Quota usage and remaining minutes gauge
|   |   |-- HistoryTab.css        # History tab stylesheet
|   |   \-- index.js             # Layout domain barrel export
|   |
|   |-- ui/                       # Atomic Design System components
|   |   |-- CustomSelect.jsx      # Accessible custom dropdown
|   |   |-- KineticGrid.jsx       # Dynamic background grid animation
|   |   |-- Modal.jsx             # Base modal wrapper with focus trapping
|   |   |-- PageTransition.jsx    # Smooth page route transition wrapper
|   |   \-- SegmentedControl.jsx  # Toggle switch pill selector
|   |
|   |-- index.js                  # Global barrel export hub
|   \-- <Component>.jsx           # Backward-compatible facade stubs
\
### Backward Compatibility Guarantee
All components maintain top-level facade stubs in \rontend/src/components/<Name>.jsx\ which re-export the underlying domain implementations. This guarantees that existing imports from legacy files or third-party wrappers resolve without modification.

---

## 3. Backend Architecture & Clean Path Standard (\ackend/\)

\backend/
|-- app.py                        # FastAPI application & REST/SSE endpoints
|-- main.py                       # CLI entrypoint & pipeline worker runner
|-- mcp_server.py                 # Streamable-HTTP MCP server implementation
|-- mcp_stdio_proxy.py            # Local stdio bridge for IDE & Claude Desktop
|-- requirements.txt              # Production Python dependencies
|-- Dockerfile                    # Containerization definition
|
|-- db/                           # Relational persistence layer
|   |-- config.py                 # Async engine & connection pool setup
|   |-- models.py                 # SQLAlchemy 2.0 declarative models
|   |-- alembic.ini               # Database migration configuration
|   \-- alembic/                  # Version-controlled schema migrations
|
|-- storage/                      # Object storage abstraction
|   \-- s3.py                    # MinIO/S3 async upload, download & presigned URLs
|
|-- assets/                       # Static media and sample assets
|   \-- samples/                 # Demo videos and gifs (isolated from root)
|       |-- churchil_queen_vertical.gif
|       |-- churchil_queen_vertical_short.gif
|       \-- demo-openshorts.mp4
|
|-- tests/                        # Automated testing suites
|   |-- test_full_online_stack.py # End-to-end integration test (DB, MinIO, Auth)
|   \-- manual/                  # Isolated ad-hoc verification scripts
|       |-- verify_aesthetic.py
|       |-- verify_custom_hook.py
|       \-- verify_hooks.py
|
\-- modules/                      # Core video processing pipeline
    |-- audio_processing.py       # Whisper speech-to-text & sound classification
    |-- face_tracking.py          # MediaPipe / YOLO face and speaker localization
    |-- video_reframer.py         # Smart dynamic 9:16 crop & camera pan
    |-- subtitles_generator.py    # Kinetic word-by-word animated captions
    \-- social_publisher.py      # Multi-platform direct API publishing
\
---

## 4. UI Policy
All UI copy, buttons, labels, and modals in \rontend/\ strictly adhere to **English** (en-US). Indonesian language is reserved exclusively for developer-facing chat communication.
