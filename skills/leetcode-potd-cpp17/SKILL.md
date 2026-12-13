---
name: leetcode-potd-cpp17
description: Fetch today's LeetCode POTD, solve in clean C++17 STL, verify locally via g++, and queue confirmed submission.
triggers: leetcode, potd, daily challenge, maintain streak, dsa
autonomy_tier: TIER_3_CONFIRM
version: 1
---

# LeetCode POTD (C++17 STL) Workflow

## Procedure
1. Call `fetch_coding_problem` with `platform: "leetcode"` and empty `queryOrUrl` (or pass specific slug/URL if requested).
2. Inspect `starterCodeCpp`, constraints, and `sampleTestcases`.
3. Author a clean, optimal **C++17 STL** solution (`#include <bits/stdc++.h>`, `using namespace std;`, `class Solution { ... };`) plus an `int main()` driver containing `assert(...)` checks for every sample testcase and key edge cases (empty/single/negative/max bounds).
4. Call `run_and_verify_solution` with `language: "cpp17"` to compile via `g++ -std=c++17 -O2` and execute locally.
5. If tests fail, fix the C++ logic and re-run `run_and_verify_solution` until `exitCode === 0`.
6. Only after local tests pass, call `request_leetcode_submit_confirmation` and ask Aashish: *"Local C++17 tests passed. Should I submit this solution on LeetCode?"*

## Verification Checklist
- Compiles cleanly with zero errors under `g++ -std=c++17`.
- All sample `assert()` checks pass locally before asking for submission confirmation.
- Daily streak counter in `daily_history` updated.
