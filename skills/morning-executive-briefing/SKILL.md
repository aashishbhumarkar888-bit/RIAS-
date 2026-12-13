---
name: morning-executive-briefing
description: Compile a crisp daily briefing combining unread Gmail, today's coding POTD, and active tasks.
triggers: morning briefing, daily briefing, catch me up, status report
autonomy_tier: TIER_1_AUTO
version: 2
---

# Morning Executive Briefing

## Procedure
1. Use `delegate_parallel_tasks` (when multiple sources are needed) or call read tools concurrently:
   - `check_inbox_emails` (recent Gmail priority scan)
   - `fetch_coding_problem` (`platform: "leetcode"`) + `get_streak_status`
2. Synthesize a crisp 3-bullet executive briefing tailored for voice delivery:
   - Priority emails / deadlines
   - Today's LeetCode / GFG POTD title + difficulty + current streak
   - Active ongoing tasks from Chronicles
3. Ask Aashish which item he wants to tackle first.

## Verification Checklist
- Zero fabricated unread emails or streak counts.
- Concise enough to be spoken smoothly in < 20 seconds.
