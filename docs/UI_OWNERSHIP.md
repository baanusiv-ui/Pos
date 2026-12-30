# POS UI ownership

The browser application is maintained in `baanusiv-ui/Pos`. The backend
repository `baanusiv-ui/paanagam-ai-pos` owns the authoritative API, stored business
records and authorization. Do not merge its historical UI branch (#119) as an
application replacement.

Port from backend PR #119, using the current frontend components:

- `src/App.tsx`: labeled navigation, readable favorite shortcuts, 44px touch
  targets, visible pin controls, expanded/current/pressed accessibility state,
  bounded mobile drawer. Existing routes, role filtering and cashier grid retained.
- `src/ModernPosApp.tsx`: shorter Tamil/English landing copy; current verified
  Google sign-in and all authentication handlers retained.
- `src/components/LiveOperationalModules.tsx`: branded dashboard header and
  larger quick-action cards; same backend-sourced KPIs, permission gates, refresh
  and navigation callbacks.
- `src/plugins/express-cashier/InventoryImport.tsx`: scoped responsive entry
  styling and display-only draft amount summary; incomplete or unsafe amounts
  are explicitly flagged. The current signed purchase save and FIFO/finance
  posting remain server-authoritative.
- `tests/browser/frontend-ui-port.tsx`: synthetic local UI fixture, no production
  posting; Chromium checks desktop and mobile layout and draft amount behavior.

Old AuthGate/Firebase code, obsolete procurement entry routes, GST labels and
duplicate dashboard data are intentionally not imported. The backend historical
branch remains available for reference. No change to production schema, data,
prices, credentials, deployment or release controls is required for this port.
