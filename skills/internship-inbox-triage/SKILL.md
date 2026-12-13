---
name: internship-inbox-triage
description: Scan Gmail for recruiter, OA, interview, and hackathon emails, extract deadlines, and draft replies for approval.
triggers: internship, recruiter, oa, placement, interview, email triage
autonomy_tier: TIER_2_NOTIFY
version: 1
---

# Internship & Recruiter Inbox Triage

## Procedure
1. Call `check_inbox_emails` (`limit: 15`) to scan recent Gmail messages.
2. Filter for recruiter outreach, online assessment (OA) invites, interview schedules, hackathon confirmations (e.g. NERDCONF), and urgent academic deadlines.
3. For each urgent email, extract: **Sender**, **Company/Org**, **Exact Deadline/Time**, and **Action Link**.
4. Call `track_task` (`status: "active"`) for any upcoming OA or interview deadline, and `memory_add` (`category: "internship"`) for important recruiter threads.
5. If a reply is warranted, call `request_send_gmail_confirmation` to stage the draft (never auto-send) and present the draft clearly for Aashish's confirmation.

## Verification Checklist
- Every unread recruiter/OA deadline is highlighted with exact date/time.
- No email is sent without explicit confirmation.
