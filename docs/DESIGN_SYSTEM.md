# Paanagam POS — DESIGN SYSTEM

> Documentation baseline, 2026-12-09. Inspected main at `365f0b70d5b5a4b7a93c79714576aa355d83fffd`. Descriptions are repository observations and target rules, not production certification. Unverified implementation details remain open.

## Existing visual tokens
`src/index.css`: canvas #FAF6F0, primary #6B1D2F, secondary #1E4D3B, accent #D99B26; dark-mode tokens; Plus Jakarta Sans/Noto Sans Tamil, Playfair headings, JetBrains Mono tabular amounts.

## Required interaction conventions
Reuse components and token definitions. Keep readable type and contrast, visible focus, semantic labels, keyboard access, responsive layouts, clear loading/empty/error/success/disabled states. Use text and icons, not color alone. Preserve localized text and avoid clipping. Exact component sizing and breakpoints are determined by existing CSS; audit before introducing new tokens.

## Local billing entry
Press F2 to focus menu search. Enter adds the only visible match or a unique exact SKU or barcode within the active filters. Configurable items still open their options. Select a line quantity and type 1–9999, then press Enter or leave the field to apply. Escape cancels. Use minus to remove the last unit. Mobile Cash & Print records a cash sale and requests printing. Choose Review for other tenders.
## Live cashier entry
Use F2 to select search. Enter adds a unique visible result or a unique exact SKU, barcode or slot. Enter 1 then OK on the keypad for slot 01, or type 01 directly. Select the quantity to enter 1–999. Enter or leaving the field applies the edit. Escape and invalid values restore the previous quantity. On phones, Review jumps to the bill and Collect cash stays at the bottom. The same shift, pending payment and preview restrictions apply on every screen.

## Owner workspace entry
Use the shared workspace styles for keyboard focus and mobile touch targets. Owner editors use labelled fields and grouped actions. Numeric fields request whole-number or decimal keyboards according to their units. Supplier filtering is local to the displayed records. Cancel resets the supplier draft without posting a change.
