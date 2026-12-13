# RIAS OS v2.5 — Voice-First Local AI Agent, Holographic Core & MongoDB

**Built for NERDCONF Bengaluru (Dec 11–20, 2026) — running locally on your system with MongoDB persistence.**

## Highlights

1. **100vh Pure RIAS Voice-First Opening**
   - Opens to a pure obsidian canvas with **only the 3D Age-of-Ultron RIAS sphere** centered in space.
   - Click anywhere on the sphere or press `Space` to speak directly:
     - `"Hey"` / `"Hey RIAS"` → Recognizes you as its **Creator** and greets you aloud with your custom greeting/voice.
     - `"Show me Hollow Purple"` / `"Red plus Blue"` → Launches the full-screen **Gojo Red + Blue → Hollow Purple** animation.
     - `"Change your color to <color>"` (`red`, `blue`, `green`, `white`, `orange`, `purple`, `gold`, or any CSS color) → Transforms the sphere color immediately.
     - `"Multiply 4"` → Multiplies the central hollow core (`1×`–`6×`).
     - `"Pull stats"` → Pulls live stats across LeetCode, GeeksforGeeks, CodeChef, and HackerRank.
   - Scrolling down reveals the full **J.A.R.V.I.S. Command Deck**, **Coding Stats Hub**, and **Roast It & Ship** subsystem.

2. **MongoDB Database Layer** ([mongodb.ts](file:///e:/New%20folder%20(5)/src/lib/db/mongodb.ts), [rias-repo.ts](file:///e:/New%20folder%20(5)/src/lib/db/rias-repo.ts))
   - Set `MONGODB_URI` in [.env.local](file:///e:/New%20folder%20(5)/.env.local) (local MongoDB or live Atlas `mongodb+srv://...` URL) and `MONGODB_DB_NAME=rias_os`.
   - Collections auto-indexed: `creator_profiles`, `coding_stats_snapshots`, `daily_history`, `agent_notes`, `roasts` (with automatic `.rias-data/` local JSON fallback when `MONGODB_URI` is empty).

3. **Multi-Platform Coding Stats & Persistent Browser Submission**
   - Pulls live profile stats from **LeetCode, GeeksforGeeks, CodeChef, and HackerRank**.
   - Sign in once per platform using the persistent local Chrome profile (`.rias-data/browser-profile`); RIAS verifies solutions locally first, loads verified code into the problem editor, and pauses cleanly if login/CAPTCHA verification is needed.

4. **Groq AI Agent & Local TLS IMAP Inbox**
   - Dynamically discovers active models on your `GROQ_API_KEY`, executes multi-step tools locally, and checks unread emails via TLS IMAP.
