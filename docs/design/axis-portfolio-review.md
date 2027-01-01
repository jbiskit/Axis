# Axis desktop design review · 17 December 2026

## Recommendation

Keep the graphite and cyan palette, IBM Plex type and compact desktop controls from [round one](axis-redesign.html). Use a common workspace frame for Portfolio and tenant management. Give Portfolio a short navigation rail and keep each page’s scope, actions, results and inspector in predictable places. Pilot this on Assessment before moving navigation across the app.

The highest-value change is to keep the operator’s place while they inspect evidence. The next is to make it obvious which tenant and which dataset a number or action refers to.

## Evidence

I inspected Overview, Assessment, an open finding, the first-use Policy packs page, Reports and Documentation in the running Windows app. The window was about 1320 × 910 including its title bar. The observations below refer to that size. Tenant navigation, shared components and density settings were reviewed in source. The narrower layouts and dark theme are proposals. No user timing study was conducted.

| Priority | Observed behaviour | Proposed change | How to judge it |
| --- | --- | --- | --- |
| First | The first assessment row started around y=466. Opening evidence moved it to about y=635 and put the seventh result below the fold. | Move evidence into a sibling inspector. Retain row selection, focus and scroll position. | Open three consecutive findings. The selected row stays at the same vertical position and Escape restores focus. |
| First | Overview showed zero open findings while Assessment had one failure. The first number counted account reviews only. Policy matches also refer to deployment comparisons. | Label the measures **Open account findings**, **Failed checks** and **Deployment matches**. Include scope, source freshness and the denominator where it matters. | Following a number opens a list with that count and the same scope. Missing evidence never becomes zero. |
| First | Resume tenant, Switch tenant and the assessment scope picker sit near each other. Each changes a different part of the experience. | Put **Portfolio** or the active tenant identity in a fixed position. Label the portfolio filter **Scope**. Require an explicit **Open tenant** action to enter management. | Filtering, viewing packs and inspecting evidence never change the active tenant. Returning restores the previous list. |
| Next | Six equal tiles, four showing zero in the observed run, consume nearly two row heights. The heading and source selector both say Tenant checks. | Keep one title, put the source beside it, and move counts into a compact filter strip. Keep unavailable, not run and not applicable distinguishable. | On a 960 × 700 window, title, source, status, search and at least six compact results fit before scrolling. |
| Next | Inventory and account refresh sit in different rows. Running account reports can clear review marks. An empty selection still shows a disabled review action. | Show a source-specific action and collection time together. Explain reset behaviour at the action. Replace the search toolbar with a bulk bar only during selection. | The operator can identify which data will update, what will reset, and which rows an export includes. |
| Next | Policy packs introduces deployment matching before there is a pack. Reports uses a second navigation row. Documentation puts the primary generate action among secondary exports. | Give the shared library a permanent destination. Offer **Deployment comparison** only after selecting a pack. Keep report families together and put one primary action in the header. | A first-time user can open a local pack, inspect it and return without entering a tenant. One selected tenant gets singular action copy. |

## Two directions to compare

**Workspace** uses a persistent rail and a right-hand inspector. It works well for moving between tenants, packs and findings while retaining evidence. It costs horizontal space. At the app minimum width use an icon rail with accessible names, then overlay the inspector if the table would lose its result column.

**Matrix** keeps horizontal navigation and puts tenants in columns. The unit of selection is still a tenant and check pair. This is useful for spotting the same failure across several clients. A docked lower detail pane preserves column width. With many tenants, pin the setting column and offer a tenant subset. For long evidence or one tenant, the workspace list is easier to read.

Start with Workspace. If cross-client review is frequent, retain Matrix as a view inside Assessment using the same filtered data, evidence and selection keys. Avoid maintaining two shells.

## Shared interface rules

1. **Context first.** A fixed identity area states Portfolio or tenant. Portfolio scope is a filter with a count. Tenant management shows the tenant name and access mode. Keep platform chips inside the page header. Keep shared packs and the app catalogue in Library.
2. **One title and one primary action.** Align the page title, source and action. Put refresh next to the data it refreshes. Keep export and overflow secondary. Keep deletion visibly separate and preserve JSON, refresh and delete on Graph surfaces.
3. **Make density predictable.** Use the existing 4, 8, 12, 16 and 24 px spacing steps. Aim for 13–14 px working text, 12 px metadata, 22 px page titles, 32 px controls and 40 px single-line rows. Compact mode can trim padding before shrinking labels. Let long names wrap and align numerical columns with tabular figures.
4. **Use colour consistently.** Cyan indicates focus, navigation or selection. Pair failed, review, passed and unavailable states with distinct symbols and text. Neutral styling belongs to uncollected results. Do not give an arbitrary first metric the strongest fill.
5. **Separate focus from selection.** Selecting a name opens detail. A checkbox adds a row to bulk work. Show a selected count and explicit action scope. Select-all acts on filtered results. Changing scope must never silently include hidden rows. Use BooleanToggle for on/off settings only.
6. **Preserve the evidence chain.** Show expected, observed, applied scope, contributing policies, source time and next step. Keep technical identifiers and raw JSON one disclosure away. Show original values alongside normalised meaning for inverted ADMX rules. A reviewed failure still counts as failed.
7. **Handle incomplete data deliberately.** Distinguish a missing policy, an unreadable source and an assessment that has never run. Preserve per-source timestamps. A successful configuration comparison does not prove device application.

## Delivery sequence

- **First pass** — Update labels in TenantPortfolio and ReportHub. Recompose AssessmentWorkspace with PageHeader, the existing split workspace pattern and a reusable selection toolbar. Keep the assessment engine, Graph reads and routing unchanged.
- **Second pass** — Reuse that composition for TenantReports, TenantSettingMatrix and TenantPacks. Keep the library under Portfolio, including item and kit routes. Preserve tenant-specific imports and deployment safeguards.
- **Shell decision** — Compare the rail and tab designs at 1320 × 880 and 960 × 700, in both densities and themes. Verify keyboard order, visible focus, long tenant names, zero tenants, missing permissions, a large pack and a mixed multi-tenant selection. Then decide whether the rail should replace PortfolioNav.

### Files to start with

[Theme tokens](../../crates/axis-tauri/ui/src/styles/tokens.css) · [Density](../../crates/axis-tauri/ui/src/styles/density.css) · [Portfolio styles](../../crates/axis-tauri/ui/src/styles/tenants.css) · [Page chrome](../../crates/axis-tauri/ui/src/components/ui/PageChrome.tsx) · [Portfolio](../../crates/axis-tauri/ui/src/components/TenantPortfolio.tsx) · [Assessment](../../crates/axis-tauri/ui/src/components/AssessmentWorkspace.tsx) · [Tenant shell](../../crates/axis-tauri/ui/src/components/AppShell.tsx)
