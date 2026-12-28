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
