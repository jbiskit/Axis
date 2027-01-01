# Axis desktop audit · 27 December 2026

**Release decision.** Gate automatic updates on publisher verification. Before relying on Axis for access reviews or bulk enrollment changes, address the incorrect role summaries, partial writes and draft replacement paths below. Pilot the presentation changes in the existing shell. A new database or a full visual rewrite can wait.

[Open the interactive design review](axis-coverage.html) · [Earlier portfolio design review](axis-portfolio-review.md)

Reviewed the working tree at HEAD `13f0639` including local changes. This is a source review of selected workflows in the Rust SDK, Tauri host and React desktop UI. It covers data presentation, defensive controls and failure handling. It does not certify the deployed binary, dependencies, every command or live tenant behavior. Severity reflects potential operator impact. File references use **SDK** for `crates/axis-sdk/src`, **Host** for `crates/axis-tauri/src-tauri` and **UI** for `crates/axis-tauri/ui/src`. Lines refer to this working tree.

## Highest priority

### 1 · High — Verify each update before launch

[Host updater.rs](../../crates/axis-tauri/src-tauri/src/updater.rs#L230) lines 167–173, 230–278, 293–298, 485–490. Release builds enable the updater by default. HTTPS is checked. SHA-256 verification depends on optional metadata. The executable header check confirms only the first two bytes. The staged shortcut checks existence and a version marker. Apply checks existence before swapping and launching. These checks do not establish publisher identity.

**Change.** Until signing is available, disable automatic installation in distributed builds. For the existing portable executable, verify a detached signature with an embedded trusted public key over the version, target and artifact digest. Recheck the actual staged bytes at apply time, reject a downgrade and preserve the working binary on any failure. Keep signing keys outside the repository. If moving to installer bundles, [Tauri's updater](https://v2.tauri.app/plugin/updater/) requires signatures. The current build has bundling disabled, so that change affects distribution.

**Acceptance.** Missing signature, wrong target, older version and modified staged file each leave the installed binary intact. A valid newer build updates and relaunches.

### 2 · High — Entra can give assurance without evidence

[SDK review.rs](../../crates/axis-sdk/src/review.rs#L428) lines 428–488 and [UI EntraWorkspace.tsx](../../crates/axis-tauri/ui/src/components/modules/EntraWorkspace.tsx#L758) lines 758–812, 880–895.

* The eligibility query silently drops errors. The Global admins footer counts eligible assignments for **all** roles. An unavailable eligibility source can appear as zero. The active count counts rows, even when one principal appears more than once.
* The SDK drops `templateId` from the projected role, although the UI uses it for identity. The fallback depends on an English display name. Schedule failure falls back to active assignments. Missing schedule information then qualifies as permanent.
* On a failed assignment read the tile can simultaneously display a dash and **Clear**. The header shows the policy timestamp for five sources. The attention table defaults to **All clear** on empty results unless told coverage is incomplete.

**Change.** Preserve stable role identifiers in both reads. Carry active, eligible and schedule outcomes separately. Filter to Global Administrator before counting distinct principal IDs. Label assignments separately. Only classify duration when the schedule establishes it. Use **Unknown** for missing duration and **Unavailable** for a failed read. Pass coverage into every tile and attention summary.

**Acceptance.** With one eligible Global Administrator and 16 other eligible assignments the footer shows one. With eligibility denied the footer says unavailable. With active assignments alone no permanent total is inferred. No unavailable source produces a healthy verdict.

### 3 · High — Enrollment can partly apply and report a single failure

[UI MdmUserScopePanel.tsx](../../crates/axis-tauri/ui/src/components/workbench/MdmUserScopePanel.tsx#L153) lines 153–169, [SDK readiness.rs](../../crates/axis-sdk/src/readiness.rs#L1180) lines 1180–1238 and [SDK graph.rs](../../crates/axis-sdk/src/graph.rs#L282) lines 282–340.

The policy body can be saved before included groups are reconciled. Group additions and removals are sent in one batch. [Graph allows up to 20 requests per batch and can reorder responses](https://learn.microsoft.com/en-us/graph/json-batching). The reader stops at the first error, includes the first request regardless of which failed, and treats an absent response array as empty. A single failure message cannot tell the operator which changes are live.

**Change.** Preflight the whole plan. Chunk the combined delta into batches of at most 20. Correlate every response by ID, count missing results as unverified, and re-read membership before retrying. Preserve successful changes in the result and activity record. Stop after a partial failure and present the remaining delta. Respect [Graph retry delays](https://learn.microsoft.com/en-us/graph/throttling) per throttled item.

**Acceptance.** A 21-change plan, reordered responses, a missing response and one denied removal all yield accurate applied, failed and unverified counts. Retrying leaves already successful operations alone.

### 4 · High — Background reads can replace an editor draft

[UI GraphObjectInspector.tsx](../../crates/axis-tauri/ui/src/components/workbench/GraphObjectInspector.tsx#L346) lines 346–385, 397–450, 605–616, 1082–1112. A cache hit makes the editor available while a read runs. Success unconditionally reapplies script text and metadata. Failure with a hit can be suppressed. Assignment resolution can also leave old drafts without a visible error. Session and request guards prevent obsolete requests, but a user edit during the same request is still current.

**Change.** Separate the last server value from the draft. Advance the editor only if its revision is unchanged. Otherwise offer compare, keep draft and reload. Surface failed revalidation beside the timestamp. Verify the server baseline before a write and require an explicit decision on conflict. Apply the same rule to manual refresh and assignment editing.

**Acceptance.** Reopen a cached script, type during a slow read, then finish the read successfully and with an error. Both preserve typing. Reopening another object still clears the prior draft as intended after navigation confirmation.

### 5 · High — A rerun discards review decisions before it succeeds

[UI TenantInsights.tsx](../../crates/axis-tauri/ui/src/components/TenantInsights.tsx#L114) lines 114–166. Starting account checks removes review marks for requested tenant/category pairs and licence waivers before connection checks or collection. A failure or interrupted multi-tenant run can erase in-session decisions even for tenants never reached.

**Change.** Keep the previous successful dataset and its decisions until the corresponding replacement succeeds. Reconcile by tenant, report, stable subject and finding. Retain unchanged reviews, mark changed evidence for review, and distinguish waiver expiry from collection time. If a deliberate reset is required, show the number affected first.

**Acceptance.** Run two tenants with the second disconnected. Its reviews and waivers survive. Unchanged findings remain reviewed for the successful tenant.

## Security and data handling

| Priority | Evidence and impact | Smallest useful change |
|---|---|---|
| High | SDK graph.rs 315–336, 503–504 and write_log.rs 266–294. Rejected batch messages embed a complete first request. The error string flows to JSONL separately from structured body redaction. Current MDM callers can include group identifiers and configured URLs. | Log request ID, operation, normalized path, status and sanitized message. Keep full diagnostics behind explicit inspection with redaction before serialization or export. Check a synthetic failed batch for accidental payload copies. |
| Medium | Host tauri.conf.json 24–26 sets CSP to null. capabilities/default.json gives main and popouts the same plugin permissions. build.rs uses the default build. [Tauri's capability guide](https://v2.tauri.app/security/capabilities/) describes the broad default for registered commands. This is a hardening gap, not evidence of compromise. | Inventory actual script, style, font, image and IPC requirements. Apply a restrictive [Tauri CSP](https://v2.tauri.app/security/csp/) in release, separate development exceptions, and explicitly scope custom commands and opener permissions by window. Preserve supported popout actions. Enforce access mode and tenant in Rust independently of UI controls. |
| Medium | SDK write_log.rs 258–322 ignores directory, append and parse failures. UI WriteActivityView.tsx 379 describes every write as recorded. A missing log entry can look like no activity. | Surface recording health and skipped records. Keep Graph success separate from logging failure so an operator does not resubmit a completed operation. Show date range and retention. Protect undo payloads separately from compact event metadata. Follow [OWASP logging guidance](https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html). |
| Medium | UI lib/tenantChat.ts 5–6, 54–66, AppSettingsView.tsx 164–169 and ChatPanel.tsx 102–133. Chat defaults off and settings disclose external transfer. The choice is global. The chat header emphasizes read-only access and places provider identity in a tooltip. | Show tenant, provider and outgoing data categories before sending. Scope consent to tenant and provider, expire on provider change, and enforce the choice in the host. Avoid persisting transcripts by default. |
| Medium | SDK graph.rs 799, 825–836, 937 uses different destination checks across collection helpers. Catalog indexing and readiness use the plain helper. | Centralize authenticated Graph URL validation, allow only the configured HTTPS Graph origin and apply the same paging, repeat and completion rules. Keep public resource downloads separate. No external input path or token disclosure was established. |

**Keep existing protections.** SDK session_store.rs uses the credential store for refresh tokens and checks prior tokens when replacing them. The UI resets caches and remounts the workspace on session changes. TenantDeployment.tsx has preview, pilot selection, confirmation and a stop on unverified results. The Graph client already handles throttling. Preserve these during redesign.

## Cache correctness and portfolio scope

| Path | Current behavior | Recommendation and verification |
|---|---|---|
| UI hooks/useInventory.ts 5–7, 86–165 | One-hour reuse window, 48-list target, pending read coalescing, session guard and queued post-write refresh. Expiry is checked on load. A continuously visible list has no expiry timer here. A thrown refresh replaces its rows with the empty snapshot. | Keep the hook. Track last success, last attempt, error, completeness and invalidation separately. Show age on expiry and revalidate stale visible lists on focus or reconnect. After a transient error retain same-context rows as stale. On permission loss hide restricted data. A failed read must never produce an empty-success state. |
| UI lib/inspectorCache.ts 8–81, hooks/useSession.ts 80–95, App.tsx 112 | Four maps use object keys with no time or size bound. Session clearing and workspace remounts protect normal switches. This review did not establish a cross-tenant leak. | Bound inactive detail entries and evict related drafts and statuses together. Keep drafts with unsaved changes outside eviction. For any shared or persistent cache include tenant, account or connection, mode, resource, query and schema version. Verify a late response from the previous session cannot repopulate a view. |
| UI lib/tauri.ts 1187–1200 and hooks/useInventory.ts 86–130 | Pack writes already invalidate visible inventories and clear inspectors on partial failures. Forced family refresh can fan out to other active queries. | Keep broad invalidation when effects are unknown. For ordinary writes invalidate affected list variants, object, assignments, deployment status and dependent overview counts together. Verify a write during a slow read yields one newer result. |
| UI components/TenantDashboard.tsx 203–207, 318–374, 391–397, 423–441 | The scope picker narrows displayed tenants. Inventory work uses all registered IDs and refresh reloads the signed-in tenant too. Two workers limit concurrency but a one-tenant view can still read other clients. Refresh also drops noncurrent in-memory details. | Make **Refresh scope (N)** operate on those IDs. Offer an explicit **Refresh all registered tenants** if needed. Preserve per-tenant successes and separate the latest error. Verify a one-tenant refresh makes no unrelated inventory requests. |
| UI hooks/useTenantRegistry.ts 30–73 and components/TenantPortfolio.tsx 155–166 | The registry preserves last complete device totals and a timestamp. The table uses a 24-hour age rule evaluated during render. Loaded counts can include old complete inventories. | Distinguish loaded, current, partial, failed and never run. Show old totals with their original time and exclude them from current rollups. Recompute on a date boundary or resume. Give each source its own age. |

**Cache acceptance sequence.** Open tenant A, start a slow query, switch to B, then let A finish. Repeat after a mode change, sign-out, an external edit, a denied refresh and a partial pack write. Check the list, detail, count, export and any open popout agree on tenant and freshness. Use simulated responses before a controlled tenant trial. These are proposed checks for implementation.

## UI and data presentation review

The existing graphite and cyan tokens, sortable headings and desktop navigation are worth retaining. The main visual problem is that a precise-looking value can hide an incomplete measurement. A common header, consistent evidence labels and clearly scoped actions address that across several surfaces.

| Surface and source under UI/components | Finding | Design change |
|---|---|---|
| TenantOverview.tsx 65–72, 118–128, 193–201 and SDK glance.rs 181–186, 554–586 | **High.** The Failures tile uses compliance buckets as configuration failures. The app query samples up to 12 assigned apps and returns no failure count when any exist. A dash can sit beside **Act**. The configuration row links compliance errors to profiles. Adding category counts would also double count overlapping devices. | Split device compliance errors from app installation failures. Show **Not collected** until a real app measure exists. Link each figure to the matching filtered list. Deduplicate by device ID before calling any combined value devices. |
| overview/OverviewParts.tsx 119–168, modules/DefenderOverview.tsx 134–148, modules/PurviewOverview.tsx 117–124 | Shared tiles render the state independently from value and coverage. Multiple sources share one time. Attention lists do not consistently pass the incomplete flag. | Derive text, tone, bar and action from one source outcome. Suppress the fill for unknown values. Use **No issues in 4 of 5 checks** when one source is missing. Put collection time beside the affected source. Reserve **All clear** for complete results. |
| TenantPortfolio.tsx 155–229, TenantInsights.tsx 251–261 | **Needs attention** filters rows, while **Export scope CSV** exports every scoped tenant. That wording is accurate but easy to miss. Eight columns combine counts, connection details, dates, tags, warnings and actions. | Offer **Export 4 shown** and **Export 10 in scope** with counts. Keep a stable summary row and open evidence beside it. Use a source view for connection and warning details. Preserve scope and scroll position. |
| PortfolioAlerts.tsx 24–77 and TenantInsights.tsx 214–247 | Separate connector reads and unknown states already exist. A pending source has no rows and the header carries progress. | Keep pending and unknown counts visible next to filters. Give alerts a direct path to the failed connector. Display the connector read time separately from device inventory. |
| DevicesList.tsx 252–291, 323–354, 372–427 | Compact view maps all matching devices and omits the table timestamp. The full table renders 500 at a time. An error with no rows can also show **No devices match**. | Reuse the limit in compact view. Distinguish loaded, rendered and tenant totals. Prefer error, then unavailable, then empty, then no matches. Preserve the existing keyboard-accessible device name button. |
| modules/ReviewWorkbench.tsx 319, 354–379, 435, 511–532 | Row click opens the inspector, but the name is a span and the checkbox only selects. Bulk JSON exports list rows for most kinds and fetches a transformed document for policy sets. | Use a name button like DevicesList. Keep selection independent. Label **Export list rows**, **Raw Graph JSON** and **Deployment document** according to actual contents. Keep refresh and permitted delete available in lists and inspectors. |
| devices/ConfirmActionDialog.tsx 20–43, ContextSwapDialog.tsx 22, 55 | ARIA dialog containers do not themselves move or contain focus. These components do not implement focus containment or restoration locally. | Reuse the native modal approach from TenantDeployment.tsx 44–45. Name the dialog, focus Cancel on destructive actions, support Escape when safe, and return focus to the trigger. Check [WAI modal guidance](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/). |
| TenantDeployment.tsx 117–119, 220–235 and WriteActivityView.tsx 379–413 | Deployment already separates review and confirmation. Activity exports filtered entries and includes undo evidence. | Keep scope, pilot, creates and updates adjacent to confirmation. After a partial run, link the exact successful and outstanding targets to activity. Show a sensitive-content notice before exporting bodies. |
| TenantConnections.tsx 359–385, 450–455 and SDK session_store.rs 150–156, 199–200, 266 | Sign-in slots use app client ID. The UI already explains the separate-registration constraint. Removing a connection and removing local history are different operations. | Show the account, tenant and mode being replaced before confirming. Retain the existing warning about consent. If simultaneous use of one client ID across accounts becomes required, introduce a stable connection ID and migrate credential references explicitly. |

### Working design and rollout

[Open the standalone mockup](axis-coverage.html) locally. It uses synthetic data, no network requests or external dependencies. Its fixed 24-hour rule follows the portfolio example. The scenario clock and counts are illustrative.

1. **Fleet table.** Six complete, current inventories cover 3,113 devices. Select **116 noncompliant devices** to see the four contributing tenants. The other four inventories are excluded and retain explicit statuses. Search narrows the summary. Check rows to export synthetic JSON.
2. **Source coverage.** Switch views, inspect Cove Studio and simulate a complete read, then a failed refresh. The last successful counts stay visible with their status. The drawer never changes the active tenant. Reset restores the sample.
3. **Entra example.** Switch among full evidence, missing eligibility, missing schedules and failed reads. Compare the role-specific principal count with the all-role assignment count. The labels change as evidence disappears.

Pilot the fleet table for daily work and keep source coverage as a secondary view. On wide windows keep the table visible under a side inspector. At smaller widths use a modal drawer. Use the project type and spacing tokens, tabular numbers, one primary action, visible focus, and text alongside status color. Keep Manage, Get Started and Library placement intact. Avoid separate navigation trees for different layouts.

**Prototype verification.** Headless Edge at 960 × 640 and 1320 × 880 checked horizontal fit for both tables, totals, select all and clear, gaps, search, success and failure transitions, and four Entra scenarios. The prototype uses system fonts. Production WebView2, screen readers, zoom, live Graph responses and file download completion were not exercised.

## History storage decision

Keep the credential store for tokens, the local registry for small current summaries and session memory for detailed reads. A refresh cache and an audit history have different lifetimes. Do not archive raw account responses simply to make a trend line.

If historical questions become a requirement, start with one local SQLite table for aggregate snapshots. Record tenant, source, collection time in UTC, coverage, numerator, denominator and metric version. Record failures separately from successful zeroes. Commit a complete collection transactionally. Compare only compatible definitions. Add account-level records only for a named use case with retention, access controls and tenant purge defined. Standard SQLite alone does not provide file encryption. Use OS-protected keys if sensitive payloads must persist, and include backups and exports in the protection plan.

**Delivery order.** First secure update installation and remove raw request text from durable errors. Then correct Entra and Intune counts, batch outcomes and draft preservation. Next apply the shared coverage rules and scoped refresh. Pilot the mockup before changing the shell. Revisit storage once a concrete historical report needs it.
