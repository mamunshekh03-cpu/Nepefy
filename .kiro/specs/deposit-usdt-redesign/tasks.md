# Implementation Plan: Deposit USDT Sub-Flow Redesign

## Overview

Replace the mobile deposit sub-screen JSX block inside `WalletFundingView.tsx` with the redesigned layout. All existing state variables, handlers, and API calls remain untouched. The work proceeds in four coding steps: extract + scaffold, method tabs + merchant card, verification form, and post-submission receipt view, followed by TypeScript check, commit, and push.

## Tasks

- [ ] 1. Extract deposit sub-screen and add helper utilities
  - Inside `WalletFundingView.tsx`, locate the `{mobileWalletTab === 'DEPOSIT' && ( ... )}` block (currently the large `<form>` starting around line 710 of the mobile section).
  - Extract the deposit rendering into an inline helper render-section or a co-located function component `DepositSubScreen` defined above `WalletFundingView` within the same file — no new file needed.
  - Add the `resolvePayId(channelTab, platformSettings)` pure helper function that returns `platformSettings.binancePayId || '—'` for Binance, `platformSettings.bybitUid || '—'` for Bybit, and a TRC20 placeholder for On-Chain.
  - Wire the new section into the existing `mobileWalletTab === 'DEPOSIT'` branch so the page still renders (can initially show a placeholder `<div>` to confirm wiring before full implementation).
  - _Requirements: 8.3_

- [ ] 2. Implement 3-tab Method Selector and Merchant Receiving Account Card
  - [ ] 2.1 Implement the MethodTabs segmented control
    - Render a `grid grid-cols-3` tab container (`bg-[#1e2029] border border-[#2d303d] rounded-xl p-1`).
    - Each tab: `material-symbols-outlined` icon (`currency_exchange` / `account_balance_wallet` / `link`) + label text.
    - Active tab: `bg-[#ffb732] text-[#181920] font-semibold shadow-sm rounded-lg`. Inactive: `text-[#a1a5b4] font-medium`.
    - On tab click: call existing `setDepChannelTab`, conditionally `setDepGateway`, reset `copiedOfficeId` to `false`, call `setNotice(null)`.
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6_

  - [ ]* 2.2 Write property test for tab state consistency
    - **Property 1: Tab state consistency**
    - **Validates: Requirements 1.2, 1.3**
    - Use `fast-check`: `fc.constantFrom('Binance', 'Bybit', 'On-Chain')`. After `handleTabChange(t)`, assert `depChannelTab === t`, `depGateway` is correct, `copiedOfficeId === false`, `notice === null`.

  - [ ]* 2.3 Write property test for active tab styling exclusivity
    - **Property 2: Active tab styling is exclusive**
    - **Validates: Requirements 1.4, 1.5**
    - For each of the 3 tabs, render with that tab active, assert only that tab has the amber class.

  - [ ] 2.4 Implement MerchantCard
    - Card wrapper: `bg-[#252732] rounded-xl border border-[#2d303d] p-3 flex flex-col gap-2.5`.
    - Header row: pulsing green dot (`w-2 h-2 rounded-full bg-[#3FE397] animate-pulse`), "Merchant Receiving Account" label, amber "Verified Merchant" badge (`border border-[#ffb732]/40 text-[#ffb732]`).
    - Content row: left QR block (~40% width) with decorative SVG (nested rect pattern, 80×80) + amber `qr_code` Material Symbol overlay badge; right info block with ID label (from `DEPOSIT_METHOD_CFG[depChannelTab].idLabel`), PayID value (amber, `font-bold tracking-wide`, via `resolvePayId`), Copy button, company name "Obsidian Finance Ltd", accepted currency label ("USDT (Zero Gas Fee)" for Binance/Bybit; "USDT TRC20" for On-Chain).
    - Copy button: `content_copy` icon + "Copy" text; on click calls existing `handleCopyOfficeId(payId)`; shows "Copied" text when `copiedOfficeId` is true.
    - Bottom hint row: `info` Material Symbol (muted) + hint text from `DEPOSIT_METHOD_CFG[depChannelTab].hint`.
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.7, 2.8, 2.9_

  - [ ]* 2.5 Write property test for Pay ID resolution
    - **Property 3: Pay ID resolution is total**
    - **Validates: Requirements 2.1, 2.2**
    - Use `fast-check`: generate arbitrary `platformSettings` (including null, empty strings). For all 3 tabs, assert `resolvePayId` returns non-empty string.

  - [ ]* 2.6 Write property test for Copy writing correct Pay ID
    - **Property 4: Copy writes the correct Pay ID per tab**
    - **Validates: Requirements 2.6**
    - Mock `navigator.clipboard.writeText`. For all 3 tabs with generated settings, tap Copy, assert `writeText` called with `resolvePayId(tab, settings)`.

  - [ ]* 2.7 Write property tests for MerchantCard per-tab content
    - **Property 5: MerchantCard currency label matches active tab**
    - **Property 6: Hint text matches configuration**
    - **Validates: Requirements 2.7, 2.8**
    - For all 3 tabs: assert currency label and hint text match expected values.

- [ ] 3. Checkpoint — Verify tabs and merchant card render correctly
  - Ensure all tests pass, ask the user if questions arise.

- [ ] 4. Implement Verification Form
  - [ ] 4.1 Implement amount input, min hint, and preset chips
    - Card header: `assignment` Material Symbol + "Submit Deposit Verification" label.
    - Amount label (left) + "Min X USDT" hint (right, from `minDepositUsd`).
    - Number input with USDT suffix; binds to existing `depAmount` / `setDepAmount`.
    - Four chip buttons from `DEPOSIT_PRESETS` (`[50, 100, 500, 1000]`); active chip when `Number(depAmount) === preset`: amber active style; inactive: `bg-[#1e2029] text-[#a1a5b4]`.
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5_

  - [ ]* 4.2 Write property tests for preset chip behavior
    - **Property 7: Preset chip sets depAmount correctly**
    - **Validates: Requirements 3.4, 3.5**
    - For each preset in `DEPOSIT_PRESETS`, simulate chip tap, assert `depAmount === String(preset)` and active CSS applied only to that chip.

  - [ ] 4.3 Implement TxID input with Paste button
    - Label: `DEPOSIT_METHOD_CFG[depChannelTab].orderIdLabel`; hint: `DEPOSIT_METHOD_CFG[depChannelTab].orderIdHint`.
    - Placeholder: `DEPOSIT_METHOD_CFG[depChannelTab].orderIdPlaceholder`.
    - Binds to existing `depTrxId` / `setDepTrxId`.
    - Inline "Paste" button: calls `navigator.clipboard.readText()`, populates `setDepTrxId(clip.trim())` on success, calls `setNotice({ type: 'err', text: 'Clipboard access unavailable. Please paste manually.' })` on failure.
    - _Requirements: 4.1, 4.2, 4.3_

  - [ ]* 4.4 Write property test for TxID label per tab
    - **Property 8: TxID field uses per-tab config labels**
    - **Validates: Requirements 4.1**
    - For all 3 tabs, render form, assert label text equals `DEPOSIT_METHOD_CFG[channelTab].orderIdLabel`.

  - [ ] 4.5 Implement screenshot upload drop-zone with preview
    - Dashed-border drop-zone tapping opens hidden `<input type="file" accept="image/*" id="dep-file-input">`.
    - Drop-zone shows `cloud_upload` icon, upload label text, file type/size hints, "Clear timestamp & Pay ID must be visible" badge.
    - On file select: calls existing `handleFileChange` which validates type + size, reads as base64, sets `depScreenshot`.
    - When `depScreenshot` is non-empty: show `<img src={depScreenshot}>` thumbnail + "Remove" button that calls `setDepScreenshot('')`.
    - _Requirements: 4.4, 4.5, 4.6, 4.7, 4.8_

  - [ ]* 4.6 Write property tests for file validation and screenshot preview
    - **Property 9: File rejection for invalid inputs**
    - **Property 10: Screenshot is a valid data URL for valid files**
    - **Property 11: Thumbnail renders for any non-empty screenshot value**
    - **Validates: Requirements 4.5, 4.6, 4.7, 4.8**
    - Use `fast-check` to generate mock File objects with arbitrary `type` and `size`. Verify: invalid files → `notice.type === 'err'` + `depScreenshot` unchanged; valid files → `depScreenshot` starts with `'data:image/'`. Separately: set `depScreenshot` to any non-empty string, assert img and remove button render.

  - [ ] 4.7 Implement review-time notice, submit CTA, and history link
    - Amber-tinted info box: "Reviewed within 5–15 minutes".
    - Submit button: full-width `bg-[#ffb732] rounded-xl`, `send` Material Symbol + "Submit Deposit for Verification" label; calls existing `submitDeposit(e)` on click; shows `<LoadingBars />` and `disabled` when `depBusy === true`.
    - History link below button: "View Deposit History & Approval Status" text link, calls `openMobileHistory()`.
    - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5_

  - [ ]* 4.8 Write property test for submit button disabled state
    - **Property 12: Submit button is disabled while busy**
    - **Validates: Requirements 5.3**
    - Render form with `depBusy=true`, assert submit button has `disabled` attribute.

- [ ] 5. Checkpoint — Verify verification form renders and submits correctly
  - Ensure all tests pass, ask the user if questions arise.

- [ ] 6. Implement post-submission receipt view (SubmittedReceiptView)
  - [ ] 6.1 Implement the receipt view inline section
    - Rendered when `submittedDepositReceipt` is non-null, replacing the form.
    - "PROCESSING SUBMISSION" header pill: pulsing amber dot + text; ✕ close button that calls `setSubmittedDepositReceipt(null)`.
    - Hero: animated `hourglass_top` Material Symbol + "Deposit Under Review" heading + subtitle.
    - Detail card: Amount (amber), Method (gateway label), TxID (with inline copy button using existing clipboard write pattern), Submitted At (via existing `formatDateTime`), "Est. Approval: 5–15 Mins" badge.
    - 3-step progress stepper: Step 1 "Request Submitted" (green `check` icon, secondary bg), Step 2 "Financial Team Verification" (amber `refresh animate-spin`, "ACTIVE" badge), Step 3 "USDT Credited" (muted, `account_balance_wallet` icon, opacity-60).
    - Notification advisory: `notifications_active` icon + "Alert sent automatically once your balance is credited."
    - "View Deposit History" primary button: calls `openMobileHistory()` then `setMobileWalletTab('HOME')`.
    - "Back to Wallet / Done" ghost button: calls `setSubmittedDepositReceipt(null)` then `setMobileWalletTab('HOME')`.
    - _Requirements: 6.1, 6.2, 6.3, 6.4, 6.5_

  - [ ]* 6.2 Write property tests for receipt view
    - **Property 13: Receipt view replaces form for any non-null receipt**
    - **Property 14: Receipt view displays all receipt fields**
    - **Validates: Requirements 6.1, 6.2**
    - Use `fast-check`: generate `fc.record({ amount: fc.float(), gateway: fc.constantFrom('Binance','Bybit'), trxId: fc.string(), submittedAt: fc.string() })`. Assert form absent, receipt present, all fields visible in rendered output.

- [ ] 7. Implement navigation header
  - [ ] 7.1 Implement the header row
    - Render header row (`h-14 flex items-center justify-between`):
    - Back button (`arrow_back` Material Symbol): calls `onNavigateTab?.('funding')` if `view === 'PAYOUT'`, else `setMobileWalletTab('HOME')`.
    - Title "Deposit USDT" (`text-[18px] font-semibold`).
    - `help_outline` icon button: calls `setNotice({ type: 'ok', text: 'Send USDT to the official ID above, then enter the Order ID / TxID and upload your screenshot.' })`.
    - `history` icon button: calls `openMobileHistory()`.
    - _Requirements: 7.1, 7.2, 7.3, 7.4_

  - [ ]* 7.2 Write property test for back navigation
    - **Property 15: Back navigation depends on view prop**
    - **Validates: Requirements 7.2**
    - For `view='PAYOUT'`, tap back, assert `onNavigateTab('funding')` called. For `view='ALL'` and `view='WALLET'`, tap back, assert `setMobileWalletTab('HOME')` called.

- [ ] 8. TypeScript check, commit, and push
  - Run `npx tsc --noEmit` and confirm zero errors.
  - Commit with message: `feat: redesign mobile Deposit USDT sub-flow UI`
  - Push to `origin main`.
  - _Requirements: 8.1, 8.2, 8.3_

- [ ] 9. Final checkpoint — Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

## Notes

- Tasks marked with `*` are optional and can be skipped for a faster MVP.
- Each task references specific requirements for traceability.
- Checkpoints ensure incremental validation.
- Property tests validate universal correctness properties using `fast-check`.
- Unit tests validate specific examples and edge cases.
- The `DepositSubScreen` section stays in `WalletFundingView.tsx` — no new files are created.
- The existing `submittedDepositReceipt` modal overlay (rendered at the bottom of the JSX) is replaced by the inline `SubmittedReceiptView` within the sub-screen for mobile; the existing overlay code can remain for the desktop flow or be removed if it duplicates the new inline view.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1"] },
    { "id": 1, "tasks": ["2.1"] },
    { "id": 2, "tasks": ["2.2", "2.3", "2.4"] },
    { "id": 3, "tasks": ["2.5", "2.6", "2.7"] },
    { "id": 4, "tasks": ["3"] },
    { "id": 5, "tasks": ["4.1"] },
    { "id": 6, "tasks": ["4.2", "4.3"] },
    { "id": 7, "tasks": ["4.4", "4.5"] },
    { "id": 8, "tasks": ["4.6", "4.7"] },
    { "id": 9, "tasks": ["4.8"] },
    { "id": 10, "tasks": ["5"] },
    { "id": 11, "tasks": ["6.1"] },
    { "id": 12, "tasks": ["6.2"] },
    { "id": 13, "tasks": ["7.1"] },
    { "id": 14, "tasks": ["7.2", "8"] },
    { "id": 15, "tasks": ["9"] }
  ]
}
```
