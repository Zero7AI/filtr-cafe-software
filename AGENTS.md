# FILTR Billing — Agent Guidelines

> Archived full guidelines: [`docs/AGENTS_archive.md`](file:///c:/Users/m_hit/Desktop/filtr-billing/docs/AGENTS_archive.md).

## Overview & Core Docs
- Kotlin / Jetpack Compose Android POS, KDS, Menu & Gemini Voice Order app (SDK 26–34, Room DB, Google Apps Script sync, ESC/POS thermal printing).
- Refer to [`PROJECT_CONTEXT.md`](file:///PROJECT_CONTEXT.md) for Room schemas, webhook actions, `FLT-YYYYMMDD-XXXX` ID format, and navigation.
- Build/Test on Windows with `gradlew.bat` (keep `sdk.dir` in `local.properties`).

## Ignore / Never Read
- `antigravity_history_backup/`, `.gradle/`, `build/`, `**/build/`, `*.apk`, `*.db*`, `*.zip`, `node_modules/`.
- Use `rg -n` + `StartLine`/`EndLine` (<=150); prefix noisy `gradlew.bat`/`git` runs with `rtk` or pipe to `| Select-Object -Last 40`.

## Engineering Guardrails
1. **Offline-First**: Persist to Room first; never block UI on network sync.
2. **Order IDs**: Preserve dynamic sequence sync with Google Sheets to prevent collisions.
3. **Data Protection**: Never hard-delete menu items with order history; mark inactive instead.
4. **Receipts**: Keep thermal receipt lines strictly within 32 cols (58mm) or 48 cols (80mm).
