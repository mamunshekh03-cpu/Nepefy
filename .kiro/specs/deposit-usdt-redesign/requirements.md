# Requirements Document

## Introduction

This document specifies the functional requirements for redesigning the mobile Deposit USDT sub-screen within `WalletFundingView.tsx`. The redesign replaces only the JSX rendered when `mobileWalletTab === 'DEPOSIT'`; all backend endpoints, state variables, and business logic remain unchanged.

## Glossary

- **DepositSubScreen**: The mobile UI section rendered when `mobileWalletTab === 'DEPOSIT'` inside `WalletFundingView`.
- **MethodTab**: One of three payment channel options: `Binance Pay`, `Bybit UID`, or `On-Chain`.
- **MerchantCard**: The card displaying the admin receiving account ID for the selected MethodTab.
- **PayID**: The platform-configured receiving account identifier — `binancePayId`, `bybitUid`, or `onChainAddress` from `PlatformSettings`.
- **VerificationForm**: The form section containing amount input, TxID input, screenshot upload, and submit CTA.
- **SubmittedReceiptView**: The inline post-submission state shown after a deposit is successfully submitted.
- **SecurityConfirmModal**: The existing 2FA/password confirmation modal triggered before API submission.
- **depChannelTab**: React state tracking the active MethodTab (`'Binance' | 'Bybit' | 'On-Chain'`).
- **depGateway**: React state tracking the active gateway for API submission (`'Binance' | 'Bybit'`).
- **DEPOSIT_METHOD_CFG**: Existing constant map from channel tab to display strings (labels, hints, placeholders).
- **DEPOSIT_PRESETS**: Existing constant array of quick-select amount values (`[50, 100, 500, 1000]`).

## Requirements

### Requirement 1: Method Tab Selector

**User Story:** As a user, I want to choose my deposit channel (Binance Pay, Bybit UID, or On-Chain), so that I can send funds through whichever platform I have access to.

#### Acceptance Criteria

1. WHEN the DepositSubScreen renders, THE DepositSubScreen SHALL display three MethodTab buttons — "Binance Pay", "Bybit UID", and "On-Chain" — inside a pill-shaped container.
2. WHEN a user taps a MethodTab, THE DepositSubScreen SHALL set `depChannelTab` to the selected tab value AND set `depGateway` to that value IF the tab is not `'On-Chain'`.
3. WHEN a user taps a MethodTab, THE DepositSubScreen SHALL reset `copiedOfficeId` to `false` AND clear any active notice.
4. WHILE a MethodTab is active, THE DepositSubScreen SHALL render that tab with amber background (`bg-[#ffb732]`), dark text (`text-[#181920]`), bold weight, and a shadow.
5. WHILE a MethodTab is inactive, THE DepositSubScreen SHALL render that tab with muted text (`text-[#a1a5b4]`) and no background fill.
6. THE DepositSubScreen SHALL display a `material-symbols-outlined` icon alongside the label for each MethodTab: `currency_exchange` for Binance Pay, `account_balance_wallet` for Bybit UID, and `link` for On-Chain.

### Requirement 2: Merchant Receiving Account Card

**User Story:** As a user, I want to see the admin's receiving account ID clearly so that I can copy it and send funds to the correct destination.

#### Acceptance Criteria

1. WHEN the DepositSubScreen renders the MerchantCard, THE MerchantCard SHALL display the PayID resolved from `platformSettings` for the active `depChannelTab` — `binancePayId` for Binance, `bybitUid` for Bybit, and a TRC20 address placeholder for On-Chain.
2. IF `platformSettings` is null OR the relevant PayID field is empty, THEN THE MerchantCard SHALL display `'—'` as the PayID value without throwing an error.
3. THE MerchantCard SHALL display a "Verified Merchant" badge with an amber border.
4. THE MerchantCard SHALL display a pulsing green status dot in the card header.
5. THE MerchantCard SHALL display a decorative QR visual (static SVG pattern with a `qr_code` icon overlay) for the active PayID.
6. WHEN a user taps the Copy button, THE MerchantCard SHALL write the active PayID to the system clipboard AND set `copiedOfficeId` to `true` for 1800ms before resetting to `false`.
7. THE MerchantCard SHALL display the company name ("Obsidian Finance Ltd") and accepted currency label ("USDT (Zero Gas Fee)" for Binance/Bybit; "USDT TRC20" for On-Chain).
8. THE MerchantCard SHALL display the hint text from `DEPOSIT_METHOD_CFG[depChannelTab].hint` in an info row at the card bottom.
9. WHEN `depChannelTab` changes, THE MerchantCard SHALL update all displayed content (PayID, label, hint, currency) to reflect the newly selected tab without a page reload.

### Requirement 3: Deposit Amount Input

**User Story:** As a user, I want to enter my deposit amount and quickly pick a preset value, so that I can submit my deposit without typing.

#### Acceptance Criteria

1. THE VerificationForm SHALL display a numeric input field for the deposit amount with a "USDT" suffix.
2. THE VerificationForm SHALL display the minimum deposit amount (`minDepositUsd`) as a right-aligned hint beside the amount field label.
3. THE VerificationForm SHALL display four quick-select chip buttons with values from `DEPOSIT_PRESETS` (`[50, 100, 500, 1000]`).
4. WHEN a user taps a preset chip, THE VerificationForm SHALL set `depAmount` to that preset value as a string.
5. WHILE a preset chip value equals `Number(depAmount)`, THE VerificationForm SHALL render that chip with an amber active style (amber background + dark text).

### Requirement 4: TxID Input and Screenshot Upload

**User Story:** As a user, I want to enter my transaction ID and upload a payment screenshot, so that the admin team can verify my deposit.

#### Acceptance Criteria

1. THE VerificationForm SHALL display a text input for the Order ID / TxID using `DEPOSIT_METHOD_CFG[depChannelTab].orderIdLabel` as the label and `DEPOSIT_METHOD_CFG[depChannelTab].orderIdPlaceholder` as the placeholder.
2. THE VerificationForm SHALL display an inline "Paste" button that, when tapped, reads from `navigator.clipboard.readText()` and populates the TxID input.
3. IF `navigator.clipboard.readText()` throws, THEN THE VerificationForm SHALL call `setNotice({ type: 'err', text: 'Clipboard access unavailable. Please paste manually.' })`.
4. THE VerificationForm SHALL display a dashed-border drop-zone for screenshot upload with a `cloud_upload` icon and file constraint labels.
5. WHEN a user selects a file through the upload drop-zone, THE VerificationForm SHALL validate that the file type is one of `image/png`, `image/jpeg`, `image/jpg`, `image/webp`, or `image/gif` AND the file size is ≤ 2,000,000 bytes.
6. IF the selected file fails validation, THEN THE VerificationForm SHALL call `setNotice({ type: 'err', text: '<reason>' })` and leave `depScreenshot` unchanged.
7. WHEN a valid file is selected, THE VerificationForm SHALL read the file as a base64 data URL and set `depScreenshot` to that value.
8. WHEN `depScreenshot` is non-empty, THE VerificationForm SHALL display a thumbnail preview of the screenshot and a remove button that clears `depScreenshot`.

### Requirement 5: Submit CTA and Validation

**User Story:** As a user, I want a prominent submit button that validates my inputs before proceeding to 2FA, so that I can't accidentally submit an incomplete form.

#### Acceptance Criteria

1. THE VerificationForm SHALL display a full-width amber rounded-xl submit button with a `send` icon and the label "Submit Deposit for Verification".
2. WHEN the submit button is tapped, THE VerificationForm SHALL invoke the existing `submitDeposit(e)` handler which performs client-side validation.
3. WHILE `depBusy` is `true`, THE VerificationForm SHALL render a loading indicator inside the submit button and disable the button.
4. THE VerificationForm SHALL display a "View Deposit History & Approval Status" text link below the submit button that invokes `openMobileHistory()`.
5. THE VerificationForm SHALL display a review-time notice informing the user that deposits are reviewed within 5–15 minutes.

### Requirement 6: Post-Submission Receipt View

**User Story:** As a user, I want to see confirmation that my deposit was submitted and understand what happens next, so that I can trust the process and track my request.

#### Acceptance Criteria

1. WHEN `submittedDepositReceipt` is non-null, THE DepositSubScreen SHALL render the SubmittedReceiptView instead of the VerificationForm.
2. THE SubmittedReceiptView SHALL display the submitted deposit amount, gateway/method, TxID (with a copy button), submission timestamp, and an "Est. Approval: 5–15 Mins" badge.
3. THE SubmittedReceiptView SHALL display a 3-step progress stepper: "Request Submitted" (green check), "Financial Team Verification" (amber spinning icon, labeled ACTIVE), "USDT Credited" (muted, pending).
4. THE SubmittedReceiptView SHALL display a "View Deposit History" primary button that calls `openMobileHistory()` AND a "Back to Wallet / Done" button that sets `submittedDepositReceipt` to `null` and navigates back.
5. WHEN the close (✕) button on the SubmittedReceiptView is tapped, THE DepositSubScreen SHALL set `submittedDepositReceipt` to `null` and return to the form view.

### Requirement 7: Navigation Header

**User Story:** As a user, I want a header with back navigation, a title, and quick access to help and history, so that I can orient myself and exit the sub-screen easily.

#### Acceptance Criteria

1. THE DepositSubScreen SHALL display a header with a back arrow button, the title "Deposit USDT", a `help_outline` icon button (shows a contextual help notice), and a `history` icon button (navigates to deposit history).
2. WHEN the back arrow is tapped, THE DepositSubScreen SHALL navigate back — calling `onNavigateTab?.('funding')` if `view === 'PAYOUT'`, otherwise setting `mobileWalletTab` to `'HOME'`.
3. WHEN the `help_outline` button is tapped, THE DepositSubScreen SHALL call `setNotice` with a brief instruction text for the deposit flow.
4. WHEN the `history` icon button is tapped, THE DepositSubScreen SHALL call `openMobileHistory()`.

### Requirement 8: Code Quality and Compilation

**User Story:** As a developer, I want the redesigned component to compile without TypeScript errors, so that the codebase remains healthy.

#### Acceptance Criteria

1. WHEN `npx tsc --noEmit` is run after the implementation, THE TypeScript compiler SHALL report zero type errors.
2. THE DepositSubScreen implementation SHALL not introduce any new npm dependencies beyond those already listed in `package.json`.
3. THE DepositSubScreen implementation SHALL preserve all existing state variables, handlers (`submitDeposit`, `executeDeposit`, `handleFileChange`, `handleCopyOfficeId`), and API calls without modification.
