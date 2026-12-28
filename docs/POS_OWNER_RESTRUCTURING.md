# Owner workflow restructuring — 28 December 2026

The live Google owner purchase form uses the backend's existing signed
inventoryImport preview/confirm command, independent of commercial billing.
Only the restricted ingredient-registration route creates new zero-stock
ingredients; stock, procurement and ledger amounts are not invented.
AAL2 administration retains its original path. Preview stays read-only.
The owner screen performs one review and one commit; uncertain commits must
be reconciled from records rather than retried automatically.

Integrated the semi-finished production configuration and frontend acceptance
corrections; the backend #136 draft is a separate compatible release candidate,
not proof of live schema/function installation. Verify existing production
protection, Google owner identity, current cash mode, exact catalogue prices,
FIFO, owner finance, payment/footer layout, and hosted revisions before rollout.
No printer, UPI, receipt, or purchase-amendment enablement is part of this patch.

The modern cashier now builds the backend's CheckoutInput contract from the
live register state and current quote, including qty, modifierIds, payments
and expectedQuoteFingerprint. Cash is the sole enabled tender. The preexisting
scoped pending-order key retains the same transaction ID until an exact
receipt or read-only reconciliation confirms it. Browser-wide Web Locks
prevent competing tabs from posting/recovering the same pending order. Hold
and retrieve retain all lines; unavailable or changed items are not silently
dropped on retrieve. No live bill was created in acceptance testing.

The standalone login uses the normal local sign-out and fresh challenge on
failed Google cookie exchange. This does not reset a verified daily session.
The isolated browser fixture explicitly tests the production daily storage
choice separately from the session-only preview host.

Drawer reconciliation remains separately gated. The owner finance form can link a cash capital contribution to the precise active shift only when the backend explicitly advertises support. It requires a unique reference and note, verifies the committed ledger entry, and never silently retries as an ordinary capital entry. Signed reversals cancel the open-drawer amount without changing the historical opening balance. The current production service does not yet support this contract; no live capital was posted.
