# How Axis should assess a client

**Axis Core v2.0.0 · 29 December 2026**

A **baseline** is a versioned set of expectations. An **assessment** is one read-only evaluation of a particular baseline against a named client, scope and time window. A **report** presents those results for an operator or a client. Several reports can use the same evidence.

## What Axis does today

| Choice in Assessment | Where the expectation comes from | Where the evidence comes from |
| --- | --- | --- |
| Axis Core security v2.0.0 | The [reviewed security profile](../../crates/axis-tauri/ui/src/lib/axisCore/release.ts) defines 158 checks including the original 11. [Coverage and sources](../axis-core-coverage-sources.md) describes the release boundaries. | Shared reads from Microsoft Graph, Exchange Online, Purview and DNS. Operator evidence stays separate from automatically evaluated outcomes. |
| A saved profile version | The [Assessment library](../../crates/axis-tauri/ui/src/lib/assessmentProfiles.ts) pins the Core release, the [Axis rules version](../../crates/axis-tauri/ui/src/lib/tenantChecks.ts) when used, custom definitions, selected control IDs, severity and supported threshold overrides. | Runs are isolated by tenant and saved version. A tenant-specific exception records owner, reason and expiry without changing the outcome. |
| A custom check | The profile author defines scope, requirements, tolerated failures, severity, impact and remediation. A stable control ID follows the check across profile versions. | The [evaluator](../../crates/axis-tauri/ui/src/lib/customChecks.ts) uses typed comparisons over a single [supported evidence source](../../crates/axis-tauri/ui/src/lib/customCheckSources.ts). The preview supplies fictional records. The runner uses the same comparisons on read-only tenant data. |
| Tenant checks · Axis rules | Five [inventory checks](../../crates/axis-tauri/ui/src/lib/assessment.ts) and 51 [report definitions](../../crates/axis-tauri/ui/src/lib/reportCatalog.ts). The actual thresholds and matching logic live in the [account](../../crates/axis-tauri/ui/src/lib/tenantReports.ts) and [workload](../../crates/axis-tauri/ui/src/lib/workloadFindings.ts) evaluators. | Tenant inventory and [report reads](../../crates/axis-sdk/src/tenant_reports.rs) from Microsoft Graph, usage reports, Exchange and Purview. Local prices and selected features inform cost models. |

The inspector and assessment exports identify criteria and evidence separately. Requirements come from built-in releases and saved profile definitions. Custom checks cannot supply scripts, Graph request paths or arbitrary fields. A live Intune policy can provide evidence for a published check. Policy packs, Settings Catalog entries and tenant exports stay in the configuration and deployment tools.

## Which standard to adopt

Start with **Axis Core** and filter by the workload or source the client has adopted. Keep source revisions and expected values in a reviewed release of Axis. The same profile and evaluator versions apply across tenants in a run. Matching source requirements share an outcome only if the target population and required setting agree. Profile releases have independent result keys.

| Question | Recommended source | How to use it |
| --- | --- | --- |
| Is the tenant configured securely? | [Microsoft 365 Baseline security mode](https://learn.microsoft.com/en-us/microsoft-365/baseline-security-mode/baseline-security-mode-settings?view=o365-worldwide), workload guidance and selected [CISA SCuBA controls](https://github.com/cisagov/ScubaGear/tree/main/baselines) | Adopt each rule deliberately. Preserve its reference, version, licence requirements, scope and any checks that need human evidence. |
| Are devices configured and covered? | A specific [Intune security baseline release](https://learn.microsoft.com/en-us/intune/device-security/security-baselines/overview) per product and platform, plus approved client policies | Compare configured settings, effective targeting and deployment separately. A template label or service default cannot prove enforcement. |
| Does the client meet its commitments? | Client-approved standards, contracts and optional mappings such as the [ASD Essential Eight](https://www.cyber.gov.au/publication/essential-eight-maturity-model) | Show which requirements have evidence, and which require interviews, endpoint checks or recovery exercises. Leave overall maturity unassigned until the full assessment is complete. |
| Where can we save money or improve operations? | Tenant usage, contracted prices, renewal terms and client-approved service thresholds | Keep cost opportunities and operational observations separate from security compliance. A missing price cannot support a savings claim. |

The [source guide](../assessment-sources.md) covers individual workloads, exact reference links and content licensing. Treat Microsoft Secure Score as a dated signal. Keep a known-good tenant export available for drift comparison only until its settings have been reviewed and approved as client requirements.

## How to build a repeatable assessment

1. **Select a profile and scope.** Use stable control IDs independent of display names. Pin the profile revision, source document or release, control ID, expected value, operator, applicability rule, evaluator version and evidence freshness limit. Show required reads and any manual evidence before running. Keep one tenant’s selections and prices isolated from every other tenant.
2. **Resolve requirements.** A client can set a stricter threshold. If two sources agree on outcome and population, evaluate once and display both references. If scopes or values differ, keep separate results. An approved client exception cannot change a framework result. Flag unresolved conflicts before evaluating.
3. **Collect once.** Group reads by tenant, authorised connection, source and time window. Never reuse another tenant’s evidence. Store collection time, completeness, limitations and evidence references with the result. Allow manual evidence with an owner, date and expiry for controls that APIs cannot establish.
4. **Evaluate and explain.** Show expected and observed values, affected population, evidence source, severity, confidence, business impact and action. Preserve the existing outcomes. A failed read is **Unable to assess**. Partial evidence is **Verify evidence** unless an actual problem is already established. Reserve **Not applicable** for a justified scope decision. Require positive, complete evidence for **Passed**.
5. **Record exceptions separately.** Attach the control, tenant, affected objects, justification, compensating control, approver, owner and expiry. Keep the technical finding visible. Reopen on expiry or a material scope or baseline change. Current [Conditional Access notes](../tenant-reports.md#conditional-access-exceptions) are optional review context and do not constitute formal approval.
6. **Publish a snapshot.** Record the run ID, profile revision, tenant, assessment time and source windows. Default to aggregate output. Include identifiers only in authorised evidence exports. Preserve the original snapshot when a baseline changes. Compare like-for-like results, separating client drift from new requirements or improved evidence.

## Worked example

A client wants legacy authentication blocked. Microsoft lists this in [Baseline security mode](https://learn.microsoft.com/en-us/microsoft-365/baseline-security-mode/baseline-security-mode-settings?view=o365-worldwide). The [SCuBA Entra baseline](https://github.com/cisagov/ScubaGear/blob/v2.0.0/PowerShell/ScubaGear/baselines/aad.md#msaad11v1) identifies it as **MS.AAD.1.1v1**. Evaluate the actual user, application and client-type coverage across enabled controls. A [report-only policy](https://learn.microsoft.com/en-us/entra/identity/conditional-access/concept-conditional-access-report-only) cannot prove blocking.

Suppose 99 of 100 in-scope identities are covered and the remaining service account has a documented exception. If complete evidence confirms a gap, show **Failed · 99/100 covered · 1 accepted exception** with the owner and expiry. If another enabled control demonstrably covers that account, it counts as covered. If membership or overlapping controls cannot be resolved, show **Verify evidence** for that account. The exclusion alone cannot settle the result.

## What the client should see

Show coverage and findings separately. For 100 applicable controls with 72 passes, 8 confirmed failures and 20 unresolved checks, report **80 of 100 assessed**, **72 passed**, **8 failed**, **20 unresolved**. If showing a pass rate, label it **72/80 assessed (90%)** and display coverage alongside. Never average tenant percentages or count the same control twice because two frameworks reference it.

## Maintaining a release

The [first release](../../crates/axis-tauri/ui/src/lib/axisCoreV1.ts) pins the Axis criteria, evaluator, ScubaGear release and dated Microsoft references. Microsoft Learn links open living pages. The release records the reviewed document date and the precise interpretation that Axis applied. No scan downloads rules.

When an expectation, scope, evidence requirement or evaluator changes, keep the control ID for the same requirement, bump its revision and issue a new profile version. Record evaluator changes separately. Preserve published snapshots and compare like revisions. An editorial title change should never create a different control.

Register each new release alongside previously supported releases. Preserve their evaluators and control definitions so a saved version can still run with the criteria it used before the update. The library compares the pinned release with the latest installed release. New checks require explicit selection. Adoption creates a draft and takes effect only when the user saves a new version.

[Create and run a profile](../tenant-reports.md#curating-an-assessment) for a client or portfolio. Version history is local to this installation. Axis keeps the latest results in memory, keyed by tenant, built-in release or saved profile version, and control. Export a snapshot to retain historical evidence.
