# Design Document: Deposit USDT Sub-Flow Redesign

## Overview

Redesign the mobile deposit sub-screen rendered when `mobileWalletTab === 'DEPOSIT'` inside `WalletFundingView.tsx`. All existing state variables, API handlers, and business logic remain untouched. The change is purely visual: a new component layout replacing the JSX block while wiring to the same props and callbacks.

## Architecture

The deposit screen is currently an inline JSX block inside `WalletFundingView.tsx`. The redesign extracts it into a focused render-section (or inline helper component `DepositSubScreen`) within the same file, keeping the entire file boundary intact.

```mermaid
graph TD
    A[WalletFundingView] -->|mobileWalletTab === DEPOSIT| B[DepositSubScreen]
    B --> C[Header]
    B --> D[MethodTabs]
    B --> E[MerchantCard]
    B --> F[VerificationForm]
    B --> G[SubmittedReceipt]

    D -->|depChannelTab| E
    D -->|depChannelTab| F
    F -->|submitDeposit| A
    G -->|openMobileHistory / setSubmittedDepositReceipt| A
```

The screen is conditionally rendered:
- When `submittedDepositReceipt` is **null** → Header + MethodTabs + MerchantCard + VerificationForm
- When `submittedDepositReceipt` is **set** → Header + SubmittedReceipt (inline, no overlay)

## Sequence Diagrams

### Deposit Happy Path

```mermaid
sequenceDiagram
    participant U as User
    participant UI as DepositSubScreen
    participant SC as SecurityConfirmModal
    participant API as /api/deposits

    U->>UI: Selects method tab (Binance/Bybit/On-Chain)
    UI-->>UI: Updates depChannelTab, depGateway
    U->>UI: Copies merchant ID
    UI-->>U: Clipboard write, "Copied" flash
    U->>UI: Enters amount, TxID, uploads screenshot
    U->>UI: Taps "Submit Deposit for Verification"
    UI->>UI: submitDeposit() validates inputs
    UI-->>SC: Opens SecurityConfirmModal (pendingAction='DEPOSIT')
    U->>SC: Enters 2FA / password
    SC->>UI: executeDeposit(auth)
    UI->>API: POST /api/deposits { amount, gateway, trx_id, screenshot_data, ...auth }
    API-->>UI: 200 OK
    UI-->>UI: Sets submittedDepositReceipt, shows receipt view
```

### Screenshot Upload

```mermaid
sequenceDiagram
    participant U as User
    participant UI as VerificationForm

    U->>UI: Taps upload drop-zone
    UI-->>U: Opens file picker (image/*)
    U->>UI: Selects file
    UI->>UI: Validates type (PNG/JPG/WebP/GIF) & size (≤2MB)
    alt Invalid file
        UI-->>U: setNotice err
    else Valid file
        UI->>UI: FileReader.readAsDataURL
        UI-->>UI: setDepScreenshot(base64)
        UI-->>U: Shows thumbnail + "Remove" button
    end
```

## Components and Interfaces

### Component: DepositSubScreen (render section / inline JSX block)

**Purpose**: Renders the full deposit sub-flow for mobile, consuming props from `WalletFundingView`.

**Props consumed** (all already in scope):
```typescript
interface DepositSubScreenProps {
  // Method selection
  depChannelTab: 'Binance' | 'Bybit' | 'On-Chain';
  setDepChannelTab: (v: 'Binance' | 'Bybit' | 'On-Chain') => void;
  depGateway: 'Binance' | 'Bybit';
  setDepGateway: (v: 'Binance' | 'Bybit') => void;

  // Form state
  depAmount: string;
  setDepAmount: (v: string) => void;
  depTrxId: string;
  setDepTrxId: (v: string) => void;
  depScreenshot: string;
  setDepScreenshot: (v: string) => void;
  depBusy: boolean;

  // Platform config
  platformSettings: PlatformSettings | null;
  minDepositUsd: number;

  // Copy state
  copiedOfficeId: boolean;
  handleCopyOfficeId: (value: string) => void;

  // Actions
  submitDeposit: (e: React.FormEvent) => void;
  handleFileChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  openMobileHistory: () => void;
  setMobileWalletTab: (tab: 'HOME' | 'DEPOSIT' | 'WITHDRAW' | 'SEND') => void;
  setNotice: (n: { type: 'ok' | 'err'; text: string } | null) => void;

  // Post-submission
  submittedDepositReceipt: SubmittedDepositReceipt | null;
  setSubmittedDepositReceipt: (v: SubmittedDepositReceipt | null) => void;

  // Navigation
  view: 'ALL' | 'WALLET' | 'PAYOUT';
  onNavigateTab?: (tab: string) => void;
}
```

### Sub-component: MethodTabs

**Purpose**: 3-tab segmented control for Binance Pay / Bybit UID / On-Chain.

**Interface**:
```typescript
interface MethodTabsProps {
  value: 'Binance' | 'Bybit' | 'On-Chain';
  onChange: (v: 'Binance' | 'Bybit' | 'On-Chain') => void;
}
```

**Responsibilities**:
- Renders 3 tabs in a pill container (`bg-[#1e2029]`, `border border-[#2d303d]`, `rounded-xl`, `p-1`).
- Active tab: `bg-[#ffb732]`, `text-[#181920]`, `font-semibold`.
- Inactive tab: `text-[#a1a5b4]`.
- Each tab has a material-symbols icon + label.
- On selection: calls `onChange`, resets `copiedOfficeId`, clears error notice.

### Sub-component: MerchantCard

**Purpose**: Displays the admin receiving account for the selected method, with QR visual and copy button.

**Interface**:
```typescript
interface MerchantCardProps {
  channelTab: 'Binance' | 'Bybit' | 'On-Chain';
  payId: string;             // resolved from platformSettings
  hint: string;              // from DEPOSIT_METHOD_CFG[channelTab].hint
  copied: boolean;
  onCopy: (value: string) => void;
}
```

**Responsibilities**:
- Header row: pulsing green dot + "Merchant Receiving Account" label + amber "Verified Merchant" badge.
- QR block (left ~40% width): decorative 80×80 SVG QR pattern + amber `qr_code` Material Symbol overlay badge.
- Right info block: ID label, ID value (truncated, amber), Copy button, company name, accepted currency label.
- Bottom hint row: `info` icon + hint text.

**QR visual note**: A decorative SVG (static nested-rect pattern) is acceptable since real QR generation would require a dependency. The overlay icon clarifies it is a QR placeholder.

### Sub-component: VerificationForm

**Purpose**: Amount input, TxID input, screenshot upload, submit CTA.

**Interface**:
```typescript
interface VerificationFormProps {
  depAmount: string;
  setDepAmount: (v: string) => void;
  depTrxId: string;
  setDepTrxId: (v: string) => void;
  depScreenshot: string;
  setDepScreenshot: (v: string) => void;
  depBusy: boolean;
  minDepositUsd: number;
  channelTab: 'Binance' | 'Bybit' | 'On-Chain';
  handleFileChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  submitDeposit: (e: React.FormEvent) => void;
  setNotice: (n: { type: 'ok' | 'err'; text: string } | null) => void;
  openMobileHistory: () => void;
}
```

**Responsibilities**:
- Card with `assignment` icon + "Submit Deposit Verification" title.
- Amount field with label, min hint, number input, USDT suffix, 4 quick chips.
- TxID field with dynamic label/hint, text input, inline Paste button.
- Screenshot upload drop-zone (dashed border, `cloud_upload` icon). Shows thumbnail + ✕ when filled.
- Review time notice: amber-tinted info box "Reviewed within 5–15 minutes".
- Submit CTA: `send` icon + "Submit Deposit for Verification" label; full-width amber rounded-xl.
- History link below CTA.

### Sub-component: SubmittedReceiptView

**Purpose**: Inline post-submission state shown when `submittedDepositReceipt` is not null.

**Interface**:
```typescript
interface SubmittedReceiptViewProps {
  receipt: {
    amount: number;
    gateway: 'Binance' | 'Bybit';
    officeId: string;
    trxId: string;
    submittedAt: string;
  };
  onViewHistory: () => void;
  onDone: () => void;
}
```

**Responsibilities**:
- "PROCESSING SUBMISSION" header pill (pulsing amber dot) + ✕ close button.
- Animated hourglass + "Deposit Under Review" heading + subtitle.
- Transaction detail card: Amount (amber), Method, TxID (copy on tap), Submitted At, Est. Approval badge "5–15 Mins".
- 3-step progress stepper: Submitted ✓ (green), Verifying ↻ (amber spin), Credited ○ (muted).
- Notification advisory row.
- "View Deposit History" primary button + "Back to Wallet / Done" ghost button.

## Data Models

### SubmittedDepositReceipt (already defined in component, surfaced here for clarity)

```typescript
interface SubmittedDepositReceipt {
  amount: number;
  gateway: 'Binance' | 'Bybit';
  officeId: string;
  trxId: string;
  submittedAt: string; // ISO 8601
}
```

### DepositMethodConfig (already in DEPOSIT_METHOD_CFG, consumed read-only)

```typescript
interface DepositMethodConfig {
  processTitle: string;
  stepLabels: string[];
  idLabel: string;
  companyName: string;
  hint: string;
  orderIdLabel: string;
  orderIdHint: string;
  orderIdPlaceholder: string;
}
```

## Algorithmic Pseudocode

### Main Rendering Algorithm

```pascal
ALGORITHM renderDepositSubScreen(state)
INPUT: component state and props
OUTPUT: JSX tree

BEGIN
  IF state.submittedDepositReceipt IS NOT NULL THEN
    RETURN renderSubmittedReceiptView(state.submittedDepositReceipt)
  END IF

  channelCfg ← DEPOSIT_METHOD_CFG[state.depChannelTab]
  payId ← resolvePayId(state.depChannelTab, state.platformSettings)

  RETURN
    Header
    + MethodTabs(state.depChannelTab, onChange)
    + MerchantCard(state.depChannelTab, payId, channelCfg.hint, state.copiedOfficeId)
    + VerificationForm(state)
END

ALGORITHM resolvePayId(channelTab, platformSettings)
INPUT: channelTab, platformSettings
OUTPUT: payId string

BEGIN
  IF channelTab = 'Binance' THEN
    RETURN platformSettings.binancePayId OR '—'
  ELSE IF channelTab = 'Bybit' THEN
    RETURN platformSettings.bybitUid OR '—'
  ELSE
    RETURN platformSettings.onChainAddress OR 'TX9kQ...m7Lp4W2r'
  END IF
END
```

### File Upload Validation Algorithm

```pascal
ALGORITHM handleFileChange(file)
INPUT: File object from input[type=file]
OUTPUT: setDepScreenshot(base64) OR setNotice(err)

BEGIN
  ALLOWED_TYPES ← {image/png, image/jpeg, image/jpg, image/webp, image/gif}
  MAX_SIZE ← 2_000_000  // bytes

  IF file.type NOT IN ALLOWED_TYPES THEN
    setNotice({ type: 'err', text: 'Screenshot must be PNG, JPG, GIF, or WebP.' })
    RETURN
  END IF

  IF file.size > MAX_SIZE THEN
    setNotice({ type: 'err', text: 'Screenshot must be smaller than 2 MB.' })
    RETURN
  END IF

  reader ← new FileReader()
  reader.onload = (result) → setDepScreenshot(result)
  reader.readAsDataURL(file)
END
```

### Method Tab Change Algorithm

```pascal
ALGORITHM handleTabChange(newTab)
INPUT: 'Binance' | 'Bybit' | 'On-Chain'
OUTPUT: state updates

BEGIN
  setDepChannelTab(newTab)

  IF newTab = 'Binance' OR newTab = 'Bybit' THEN
    setDepGateway(newTab)
  END IF

  setCopiedOfficeId(false)
  setNotice(null)
END
```

## Key Functions with Formal Specifications

### resolvePayId(channelTab, platformSettings)

**Preconditions:**
- `channelTab` is one of `'Binance' | 'Bybit' | 'On-Chain'`
- `platformSettings` may be null

**Postconditions:**
- Returns a non-empty string; falls back to `'—'` or placeholder when settings unavailable
- No side effects

### handleTabChange(newTab)

**Preconditions:**
- `newTab` is one of `'Binance' | 'Bybit' | 'On-Chain'`

**Postconditions:**
- `depChannelTab === newTab`
- If `newTab !== 'On-Chain'`: `depGateway === newTab`
- `copiedOfficeId === false`
- `notice === null`

**Loop Invariants**: N/A (no loops)

### handleFileChange(file)

**Preconditions:**
- `file` is a `File` object (may be any MIME type, any size)

**Postconditions:**
- If type not in allowed set OR size > 2MB: `notice.type === 'err'`, `depScreenshot` unchanged
- Otherwise: `depScreenshot` is a valid `data:image/...;base64,...` string
- Input element value is reset to `''` to allow re-selecting same file

**Loop Invariants**: N/A

## Example Usage

```typescript
// Inside WalletFundingView, inside the mobileWalletTab === 'DEPOSIT' branch:

{mobileWalletTab === 'DEPOSIT' && (
  <DepositSubScreen
    depChannelTab={depChannelTab}
    setDepChannelTab={setDepChannelTab}
    depGateway={depGateway}
    setDepGateway={setDepGateway}
    depAmount={depAmount}
    setDepAmount={setDepAmount}
    depTrxId={depTrxId}
    setDepTrxId={setDepTrxId}
    depScreenshot={depScreenshot}
    setDepScreenshot={setDepScreenshot}
    depBusy={depBusy}
    platformSettings={platformSettings}
    minDepositUsd={minDepositUsd}
    copiedOfficeId={copiedOfficeId}
    handleCopyOfficeId={handleCopyOfficeId}
    submitDeposit={submitDeposit}
    handleFileChange={handleFileChange}
    openMobileHistory={openMobileHistory}
    setMobileWalletTab={setMobileWalletTab}
    setNotice={setNotice}
    submittedDepositReceipt={submittedDepositReceipt}
    setSubmittedDepositReceipt={setSubmittedDepositReceipt}
    view={view}
    onNavigateTab={onNavigateTab}
  />
)}
```

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — essentially, a formal statement about what the system should do.*

### Property 1: Tab state consistency

For any tab selection `t ∈ {Binance, Bybit, On-Chain}`, after `handleTabChange(t)` completes, `depChannelTab === t` AND (`t !== 'On-Chain'` implies `depGateway === t`) AND `copiedOfficeId === false`.

**Validates: Requirements 1.1, 1.2**

### Property 2: File rejection for invalid inputs

For any file `f` where `f.type ∉ {image/png, image/jpeg, image/jpg, image/webp, image/gif}` OR `f.size > 2_000_000`, after `handleFileChange(f)`, `depScreenshot` is unchanged AND `notice.type === 'err'`.

**Validates: Requirements 4.3**

### Property 3: Pay ID resolution is total

For any `channelTab ∈ {Binance, Bybit, On-Chain}` and any value of `platformSettings` (including null), `resolvePayId(channelTab, platformSettings)` returns a non-empty string.

**Validates: Requirements 2.1**

### Property 4: Submission guard — form never submits with missing required fields

For any call to `submitDeposit(e)` where `parsedDepAmount < minDepositUsd` OR `depTrxId.trim().length < 5` OR `!depScreenshot`, `pendingAction` is not set and `notice.type === 'err'`.

**Validates: Requirements 3.1, 3.2, 3.3**

### Property 5: Screenshot round-trip

For any valid image file `f` (correct type, size ≤ 2MB), after `handleFileChange(f)` completes, `depScreenshot` starts with `'data:image/'` and is a valid base64 data URL.

**Validates: Requirements 4.1, 4.2**

## Error Handling

### Error Scenario 1: Invalid file type

**Condition**: User selects a non-image file (PDF, video, etc.)
**Response**: `setNotice({ type: 'err', text: 'Screenshot must be PNG, JPG, GIF, or WebP.' })`
**Recovery**: Drop zone remains active; user can select a different file

### Error Scenario 2: File too large

**Condition**: Image file exceeds 2 MB
**Response**: `setNotice({ type: 'err', text: 'Screenshot must be smaller than 2 MB.' })`
**Recovery**: Drop zone remains active

### Error Scenario 3: Clipboard unavailable

**Condition**: `navigator.clipboard.readText()` throws (browser restriction, insecure context)
**Response**: `setNotice({ type: 'err', text: 'Clipboard access unavailable. Please paste manually.' })`
**Recovery**: User pastes manually into the TxID input

### Error Scenario 4: Missing required form fields

**Condition**: `submitDeposit()` called with amount < min, TxID too short, or no screenshot
**Response**: `setNotice({ type: 'err', text: '<specific field message>' })`; `pendingAction` stays null
**Recovery**: User corrects the field and resubmits

## Testing Strategy

### Unit Testing Approach

Test the pure utility functions in isolation:
- `resolvePayId` with all three channel tabs and null/non-null settings
- `handleTabChange` side-effect assertions via React Testing Library

### Property-Based Testing Approach

**Property Test Library**: `fast-check`

Properties 1–5 above are the target properties. Generators needed:
- `fc.constantFrom('Binance', 'Bybit', 'On-Chain')` for channel tabs
- `fc.record({ type: fc.string(), size: fc.integer() })` for file mocks
- `fc.option(fc.record({ binancePayId: fc.string(), bybitUid: fc.string() }))` for platform settings

### Integration Testing Approach

Render `WalletFundingView` with `mobileWalletTab='DEPOSIT'` and exercise the full deposit form submission through `SecurityConfirmModal` to verify the existing `executeDeposit` → `/api/deposits` path remains unbroken after the UI redesign.

## Performance Considerations

- The deposit sub-screen is a pure render of existing state; no new async operations or memoisation requirements beyond what exists.
- The decorative SVG QR is static markup — no runtime QR library execution.
- `FileReader` is already used for screenshot upload; no performance change.

## Security Considerations

- Screenshot data is already validated (type + size) before being stored as a base64 string; this validation is preserved verbatim.
- `navigator.clipboard.readText()` is only invoked on explicit user action (Paste button tap); no ambient clipboard access.
- All sensitive submit actions still route through `SecurityConfirmModal` (2FA / password check) via the existing `pendingAction` / `executeDeposit` path.

## Dependencies

- No new npm dependencies.
- Existing: React, TypeScript, Tailwind CSS, `material-symbols-outlined` icon font, `lucide-react` (used for `Loader2` in busy state), `WalletFundingView.tsx` internal state and helpers.
