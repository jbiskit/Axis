# Which parts of Axis Portfolio earn their place?

19 December 2026 · Product review of the local desktop working tree, including uncommitted multi-tenant work

**Keep Portfolio. Give an engineer a reason to open each result.** Its strongest uses are finding an issue across clients, checking a customer against an agreed configuration, and preparing a change or a handover. A cross-client table earns its space when it saves opening each tenant to make the same decision.

The weakest parts turn ordinary differences into work. One spare licence, a mailbox with missing quota data and a standing admin assignment can each add one to the same total. Fixing the most urgent problem might barely move the number. Reviewing rows can lower it without changing a single tenant.

This review follows the [original operator questions](axis-multi-tenant-strategy.md), the [Portfolio destinations](../crates/axis-tauri/ui/src/components/TenantPortfolio.tsx) and their data sources. The recommendations assume an engineer working on demand across clients. They leave tenant entry, switching and the desktop architecture alone. Value judgments are based on the decisions the product supports. Usage frequency and customer demand remain unmeasured.

## What deserves the first screen?

| Priority | Example, using illustrative data | Decision and destination |
|---|---|---|
| Immediate | A customer’s Apple push certificate expires in 6 days | Open the connector evidence, confirm the renewal owner and arrange renewal. |
| Immediate | 4 devices report encryption off, 12 have no reading | Open the four devices to investigate. Check the other twelve separately for missing evidence. |
| Visibility | Inventory succeeded for 9 of 10 clients. Mailbox data is available for 6. | Reconnect the failed source or retry it. Keep the other results usable. |
| Agreed standard | The expected Defender setting exists, but its policy has no assignments | Inspect targeting before proposing another policy. |
| Planned work | 8 disabled accounts still have licences | Review the account list with the client before renewal or offboarding. |

These examples use fictional customers. Keep urgent items, unknowns and planned reviews separate. Give each a tenant, collection time, affected object or count, and a route to the supporting records. Only describe something as new, resolved or regressed when two comparable observations exist.

## Overview, Tenants and Review

| Current feature | What is the engineer trying to decide? | Value and recommendation |
|---|---|---|
| Overview tenant table | Where should I start? | **Keep.** Lead with failed reads, expiring dependencies and concrete exceptions. Retain last successful read, customer identity, tags and workspace access. Alphabetical rows and unrelated totals require the engineer to discover priorities. |
| Managed devices and compliance | How much of the estate was actually checked? | **Keep as context.** Axis correctly weights the fleet rate by device counts from complete inventories. Show noncompliant and unevaluated states alongside reporting coverage. The useful click is the affected device list. |
| Mean Secure Score | Which customer needs investigation? | **Remove the mean.** Two customers at 40% and 90% give the same mean as two at 65%. Keep dated customer scores with the underlying recommendations. Only the active tenant currently has a direct score link. |
| Deployment matches | Has a particular pack been reproduced? | **Move to that pack’s run.** This is the selected pack’s object comparison, including held items in the denominator. Selecting another pack clears the comparison. It cannot measure ongoing protection. |
| Open account findings, Account reviews and Potential savings | What needs intervention or a commercial review? | **Drop the combined count.** Show specific exceptions with units and source coverage. Keep cost scenarios inside Licensing. Different currencies already stay separate. |
| Tenants, saved sign-ins and access | Can I read or change this customer with the intended account? | **Keep.** Import, connect, renew, inspect permissions and open the customer. Preserve the distinction between removing a local registry entry and removing a saved sign-in. Surface the source that failed even when device inventory succeeded. |
| Tags, filters, bulk selection and Scope | Which clients are included in this report or change? | **Keep one explicit selection.** Review counts hidden selections and still includes them in actions. With no checks, moving from a filtered Review to comparison through the menu can use all tenants. Overview resets scope. Show exact targets before running, including hidden ones. Keep registry management with Tenants. |
| Review → Inventory | Which customers have unhealthy devices? | **Merge into Overview.** These cards repeat device counts and can show a previous complete snapshot. Preserve timestamps, selection and failure details. |
| Review → Account reviews | Which customers have exceptions in these four reports? | **Merge into Reports.** Keep clickable per-customer counts and the ability to run a subset. A second directory with a different counting rule adds work. |

Axis evidence comes from the [overview calculations](../crates/axis-tauri/ui/src/components/TenantPortfolio.tsx#L185), [scope transitions](../crates/axis-tauri/ui/src/components/TenantDashboard.tsx#L212), [inventory refresh](../crates/axis-tauri/ui/src/components/TenantDashboard.tsx#L317), [review cards](../crates/axis-tauri/ui/src/components/TenantDashboard.tsx#L511) and [connection dialog](../crates/axis-tauri/ui/src/components/TenantConnections.tsx).

**Market comparison.** [CIPP’s dashboard](https://docs.cipp.app/user-documentation/dashboard) prioritises errors, expiring relationships and pending decisions, and makes stale collection visible. [Inforcer](https://www.inforcer.com/365-manager/multi-tenant-management) describes alerts for certificate expiries and drops in Secure Score, and accepts customer deviations. Axis already collects useful connector evidence. Moving that evidence up is a smaller and more valuable first step than building continuous monitoring.

## Devices and operational health

| Current feature | Decision | Value and recommendation |
|---|---|---|
| Stale devices, compliance and encryption | Which devices need investigation? | **Keep and connect to the records.** Stale includes missing sync dates and uses seven days. Encryption counts reporting devices only. Label both populations. The current Details action opens Settings comparison for one tenant. The [existing tenant device list](../crates/axis-tauri/ui/src/components/DevicesList.tsx#L39) already recognises these conditions. |
| Certificate, token and connector health | What will interrupt enrolment or management? | **Promote.** The SDK already grades expiry within 30 days and stale sync or heartbeat after seven days. Sort actionable issues across tenants by actual date or last contact. Separate a failed read from an unhealthy connector. |
| Conflicts | Which reported Intune problem should I investigate? | **Keep.** Show the reported policy, affected check-ins and a route to the policy or device evidence. The summary counts more than the preview may list. Check-ins do not establish a count of unique devices. |
| Catalog policies and other inventory counts | What exists in this environment? | **Keep in inventory and documentation.** A count is useful for discovery and handover. It says little about whether a control works. |
| App failures | Which app failed, on which devices? | **Remove the metric until measured.** The SDK reads up to 12 assigned apps. It returns zero for an empty list and no failure count when it finds apps. The table and overview CSV cannot answer this question. |

See the [operational table and export](../crates/axis-tauri/ui/src/components/TenantInsights.tsx#L41), [device and conflict aggregation](../crates/axis-sdk/src/glance.rs#L169), [app failure source](../crates/axis-sdk/src/glance.rs#L530) and [connector checks](../crates/axis-sdk/src/tenant_health.rs#L14).

**Market comparison.** [Lighthouse](https://learn.microsoft.com/en-us/microsoft-365/lighthouse/m365-lighthouse-device-compliance-page-overview?view=o365-worldwide) takes a failing setting to the tenants and devices involved, then offers sync or further investigation. [Intune](https://learn.microsoft.com/en-us/intune/app-management/monitor-assignments) exposes installation results and [connector status](https://learn.microsoft.com/en-us/intune/governance/tenant-status). Axis can save time by pointing directly to the same problem across customers, even where the corrective action stays in the tenant.

## Compare settings, Assessment and Policy packs

An engineer can legitimately get three different answers for the same control. Consider a Settings Catalog policy that matches the pack by name and content, should target all devices and is currently unassigned. Assume a complete read and no other policies setting that value.

| Question | Axis result in this example | What to do |
|---|---|---|
| Where is the setting configured? | Compare settings shows the value, policy and Unassigned. | Inspect the source policy. |
| Does it meet our requirement? | An applicable Axis Core or saved profile check can report a gap in assignment coverage. | Inspect the evidence and confirm the intended targets with the customer. |
| Would the deployment change the policy content? | Deployment comparison returns Matched because Intune assignments are excluded. | Do not recreate the policy. Investigate assignment separately. |
| Did the devices receive it? | None of those three results establishes application. | Check reporting devices and per-setting outcomes. |

That distinction is worth retaining. Present the answers together for the same policy when available. An engineer should be able to see **“Settings match. No assignments. Device application unknown.”** without reconciling three screens.

| Feature | Actual purpose and limits | Recommendation |
|---|---|---|
| Review → Compare settings | Look up a setting, value or policy across customers. Axis groups by platform and definition in the configuration policy index. The “Different values” filter pools all policy values, including within one tenant. “Not observed everywhere” also includes incomplete reads. | **Keep as targeted search.** Begin with a setting or policy question. Split differences between tenants, multiple sources within one tenant, and unavailable evidence. Keep assignments and selected JSON. Only call something a device conflict with supporting evidence. |
| Assessment → built-in checks | Quickly review encryption, compliance, stale check-ins, policy presence, conflicts, synced privileged assignments and blocked licensed accounts. A single compliance policy can pass the presence check regardless of targeting. | **Merge into the relevant health and account results.** Retain an on-demand onboarding checklist if used for handover. Label presence as inventory. Keep incomplete and unrun checks visible. |
| Assessment → saved profile | Select and version built-in checks with client thresholds, severity and documented exceptions. | Keep the approved criteria separate from the policies being evaluated. |
| Assessment evidence, review and export | Inspect individual conditions and export CSV or JSON. Marking a row reviewed records acknowledgement in memory against a particular result. | **Keep evidence.** Distinguish an acknowledgement from a customer exception. Preserve the selected setting or policy when opening evidence. Today the handoff carries tenant and destination only. |
| Policy packs → define, edit and inspect | Save a named selection of item keys referencing a local source folder and inspect its active conditions. Removing a definition leaves the files. | **Keep as a saved selection in Pack library.** Make the source, selection and revision obvious. A saved selection follows the source files. |
| Deployment comparison and policy results | Match identities and compare object content. Missing, different, matched and held are planning states. A compatible renamed catalog policy with overlapping settings can be held. Unsupported objects and read failures can also be held. | **Keep for change preparation.** Separate equivalent content, partial overlap, unsupported types and collection errors. Each calls for a different decision. Explain why an assessment can pass while a deployment is held. |
| Review deployment | Recheck selected candidates with writable connections, review creates and updates, confirm and inspect results. The flow checks pack revision and live identity and excludes Intune assignments. | **Keep the safeguards.** State what will remain unassigned and what existing targets an update may affect. Follow a write with a separate configuration check, then device verification where relevant. |
| Pack library, items and kits | Browse local or GitHub sources, inspect artifacts and maintain kits. Portfolio kit editing omits the tenant Apply action. | **Keep one library entry.** Offer deployment planning where the source supports it. Preserve kit files and saved selections as distinct formats until compatibility is established. |
| App catalogue | Prepare reusable Win32 packages in the Global Folder. Upload happens in a tenant. | **Keep as a shared utility.** Its current value is reusing package work. Cross-customer app rollout is a separate product decision. |

Axis evidence includes the [matrix filters](../crates/axis-tauri/ui/src/components/TenantSettingMatrix.tsx#L45), [indexed policy source](../crates/axis-sdk/src/setting_usage.rs#L161), [built-in checks](../crates/axis-tauri/ui/src/lib/assessment.ts), [assessment UI](../crates/axis-tauri/ui/src/components/AssessmentWorkspace.tsx), [evidence collection](../crates/axis-tauri/ui/src/components/TenantInsights.tsx) and [saved profiles](../crates/axis-tauri/ui/src/lib/assessmentProfiles.ts). Deployment uses [saved selections](../crates/axis-tauri/ui/src/lib/portfolioPacks.ts), [overlap detection](../crates/axis-sdk/src/pack_restore.rs#L1403), [policy results](../crates/axis-tauri/ui/src/components/TenantPacks.tsx#L178) and [confirmation](../crates/axis-tauri/ui/src/components/TenantDeployment.tsx#L52). Libraries use [pack sources](../crates/axis-tauri/ui/src/components/packs/PortfolioLibrary.tsx), [kits](../crates/axis-tauri/ui/src/components/PacksKitsView.tsx#L774) and [the global catalogue](../crates/axis-tauri/ui/src/components/LocalCatalogView.tsx#L327).

### How comparable products handle the decision

| Product | Relevant workflow | Implication for Axis |
|---|---|---|
| [Microsoft 365 admin center preview](https://learn.microsoft.com/en-us/microsoft-365/admin/multi-tenant/configure-multi-tenant) | Compare selected resources between exactly two tenants. Assign a baseline separately to monitor drift and inspect selected fixes. | Keep ad hoc comparison separate from compliance. Searching one setting across many clients has a clearer use than opening every value by default. |
| [CIPP Standards and Drift](https://docs.cipp.app/user-documentation/tenant/standards) | Standards support reporting, alerting or remediation where available, with different behaviour for drift and an optional Baselines feature. | A useful read-only result can stand alone. Never infer permission or intent to deploy from a failed check. |
| [Inforcer](https://www.inforcer.com/365-manager/multi-tenant-management) and [Lighthouse](https://learn.microsoft.com/en-us/microsoft-365/lighthouse/m365-lighthouse-deployment-insights-overview?view=o365-worldwide) | Inforcer describes accepted client deviations and monitoring assignment changes. Lighthouse separates regressions, dismissed tasks, excluded users and licensing gaps. | Preserve the reason a customer differs. Show who is affected. A percentage hides too much. |
| [CoreView Reconcile](https://help.coreview.com/configuration-manager-saas-reconcile-actions/configuration-manager-saas-reconcile-actions-for-changes) | Offers actions by comparison status and a separate review and confirmation step. | Keep the deliberate deployment preview. A missing identity alone is insufficient reason to create a second object. |
| [Robopack](https://docs.robopack.com/docs/features/multi-tenant/) and [Patch My PC](https://patchmypc.com/product/msp/) | Robopack supports tenant-specific app parameters and group targeting across tenants. Patch My PC markets bulk deployment through App Sets. | Only pursue this category if customer-specific app configuration and rollout are recurring jobs. A folder browser already solves preparation. |

## Reports, Open findings and Documentation

**The counts describe different populations.** [Report groups](../crates/axis-tauri/ui/src/components/TenantReports.tsx#L19) distinguish records, findings and highlighted findings. [Overview](../crates/axis-tauri/ui/src/components/TenantPortfolio.tsx#L195) also subtracts reviewed items for its open total. The following examples are independent illustrations of the code paths.

| Input | What Axis can show today | What an engineer needs |
|---|---|---|
| One standing direct privileged assignment, one time-bound and one uncertain, all on synced users | Review shows 1 standing. The report has 3 findings before acknowledgement. | Show 1 standing, 1 time-bound and 1 to verify. Keep the filter when opening a count. |
| One mailbox at 90% and another with missing usage | Review highlights 1. Open findings can include both. | Show 1 near quota and 1 unknown. Only the first has evidence of capacity pressure. |
| One enabled SKU with 1 spare seat and another with 0 spare | The spare seat triggers a finding. Fully allocated does not. | Show availability for both. Flag shortages against a stated requirement, such as onboarding three people, or review surplus at renewal. |
| All core licensing data loaded, no prices entered | Licensing can be ready without generating any cost comparisons. | Say “Awaiting prices” and give priced-account coverage. Zero computed alternatives tells us nothing about potential savings here. |

| Feature | Useful decision | Verdict and closest comparison |
|---|---|---|
| Reports hub and account report status | Can I rely on these results? | **Keep.** One collection supplies five reports. Retain per-source errors, retry, reconnect and timestamps. Explain which optional data is missing. The common header shows device inventory even on account reports. A successful device read says nothing about mailbox availability. [CIPP](https://docs.cipp.app/user-documentation/dashboard) explicitly shows collection freshness. |
| Open findings | What remains to be checked during this review? | **Keep as a filter, retire as a separate queue.** It covers the five account reports. It omits device, connector and pack issues. Refresh clears review marks for the affected customers, and Assessment keeps separate marks. [CIPP’s scripted alerts](https://docs.cipp.app/user-documentation/dashboard) show first seen and last confirmed, with snoozed and resolved states. Axis should only promise tracking if decisions survive a fresh read. |
| Blocked users | Was offboarding completed, or is there a reason to retain these licences? | **Keep.** Sign-in disabled plus assigned products is an understandable check. Show group versus direct assignment, activity and mailbox evidence. Confirm the reason with the owner before reclaiming anything. [CoreView](https://help.coreview.com/en_US/out-of-the-box-playbook-library/playbooks-out-of-the-box-license-management-policies) offers this same targeted check. |
| Licensing | Could this enabled user be served more cheaply? | **Keep as an optional scenario tool.** Manually entered prices last for the workspace. Axis compares one or two priced products in that tenant by service plan IDs. Optional modelling can waive Teams or desktop apps using matched 90-day evidence. Show assumptions, unpriced accounts and limitations on rights, prerequisites and quotas. Keep estimated savings out of operational totals. [CoreView](https://help.coreview.com/licenses/understanding-the-optimization-center) starts from specific product and workload activity. |
| Subscriptions | Can we allocate the next seats, or should we review a renewal? | **Keep the inventory, remove the generic finding rule.** Show enabled, assigned and available units, product status and unknowns. Contract terms determine whether an unused seat can reduce costs. [CIPP](https://docs.cipp.app/user-documentation/dashboard) presents assigned and available counts as inventory. |
| Mailboxes | Who is approaching a mail interruption? | **Keep.** Prioritise send/receive blocks, send blocks and actual warning quotas over the 85% heuristic. Show free space and source date. Archive usage is a separate on-demand read outside Discovery. [CoreView](https://help.coreview.com/out-of-the-box-playbook-library/exchange-management-policies) distinguishes quota conditions and shared mailbox cases. |
| Admin roles | Which synced identities hold standing direct privileged assignments? | **Keep this precise check and name it accordingly.** Separate time-bound and uncertain results. Activated assignments are excluded and group principals are not expanded. A clean result cannot clear all admins. [CoreView](https://help.coreview.com/en_US/administrative-roles) distinguishes permanent and eligible roles and also documents group coverage limits. |
| Documentation | What was configured when we took over this client? | **Keep batch generation of individual as-built documents.** HTML and Markdown, generation time and warnings are useful for handover. Call these technical snapshots. A client review needs agreed expectations, changes, outstanding risks and decisions, as illustrated by [Inforcer](https://www.inforcer.com/365-manager/tenant-reports-and-assessments). |
| Overview, account, assessment, policy and setting exports | What evidence can I take to a ticket, spreadsheet or customer? | **Keep, with explicit audience.** The overview CSV uses operational metrics even from Documentation. It can contain multiple customers. Label internal scope, timestamp and missing sources. Keep customer documents separate. Selected evidence and filtered exports should state which rows are included. |

See [the collected sources](../crates/axis-sdk/src/tenant_reports.rs#L68), [report rules and pricing](../crates/axis-tauri/ui/src/lib/tenantReports.ts#L72), [report actions](../crates/axis-tauri/ui/src/components/TenantReports.tsx#L136), [refresh behaviour](../crates/axis-tauri/ui/src/components/TenantInsights.tsx#L104), [report status](../crates/axis-tauri/ui/src/components/ReportHub.tsx#L60), [document generation](../crates/axis-tauri/src-tauri/src/commands.rs#L836) and [environment report coverage](../crates/axis-sdk/src/environment_report.rs#L94).

## Recommended order of work

1. **Make the numbers trustworthy.** Remove App failures, Mean Secure Score and the mixed findings total from the summary. Align each count with what opens. Separate unread, stale, unpriced and unverified from known exceptions. Keep selected customers visible through each action.
2. **Make one operational investigation work end to end.** Start with expiring certificates and unencrypted devices. From Overview reach the specific connector or affected devices in the correct tenant, then refresh and verify the result. Reuse the existing tenant workbenches.
3. **Make one standards investigation work end to end.** Pick a pack and show condition, matching policy, assignment coverage and proposed content change together. Preserve held items, explicit selection and confirmation. A missing assignment should lead to an assignment review.
4. **Consolidate repetition.** Move useful Review actions into Tenants, Overview and Reports. Make Open findings a report filter and Policy packs a library selection. Preserve saved data and existing entry points while changing presentation.

Before investing in historical dashboards, ticket management, persistent pricing or automated enforcement, observe an engineer doing a morning health check, a baseline review and a renewal review. For each, record whether they identified the right customer, the affected object, the uncertainty and the next action without reconstructing the answer elsewhere. If a report never changes a decision, demote it to an export or remove it.

## Appendix · What operators can do in comparable products

Public vendor documentation reviewed on 19 December 2026. These examples describe specific reports and their limits. No authenticated product trials or customer interviews were conducted.

| Operator question | Documented workflow | Limit that affects the decision |
|---|---|---|
| Which clients need attention this morning? | [CIPP’s dashboard](https://docs.cipp.app/user-documentation/dashboard) ranks tenants by delegation status and errors. Open expiring relationships or the logbook from the totals. | CIPP flags tenants when any cached data is more than 48 hours old. It also identifies tenants that have never synced. |
| Which licences merit a review? | [CoreView’s Optimization Center](https://help.coreview.com/licenses/understanding-the-optimization-center) filters by product and service usage, for example E5 users with no SharePoint activity for 90 days. | The primary licence count excludes standalone add-ons. Low usage of one service alone cannot establish savings on the whole subscription. |
| Who holds administrative access? | [CoreView’s administrative roles report](https://help.coreview.com/security-reports/administrative-roles) shows role scope, permanent and eligible assignments, and activation dates for active eligible roles. | The report refreshes daily and omits roles inherited through groups. A complete access review needs group evidence too. |
| Which devices fail the same setting? | [Lighthouse device compliance](https://learn.microsoft.com/en-us/microsoft-365/lighthouse/m365-lighthouse-device-compliance-page-overview?view=o365-worldwide) opens a failing setting, then the affected tenants and devices. Operators can request a sync or export the rows. | Lighthouse counts tenants with missing licences separately and distinguishes devices in grace from those awaiting evaluation. |
| What belongs in a client review? | [Inforcer](https://www.inforcer.com/365-manager/tenant-reports-and-assessments) supports scheduled, branded assessments with corrective steps. [Lighthouse](https://learn.microsoft.com/en-us/microsoft-365/lighthouse/m365-lighthouse-create-customer-report?view=o365-worldwide) exports a single client’s security posture, licence opportunities and partner activity to PDF. | Lighthouse refreshes report data weekly. A PDF created today can predate a recent fix. |
| How does the service desk keep client records current? | [Liongard](https://docs.liongard.com/docs/sync-framework-overview) maps selected Microsoft 365 licence fields into IT Glue, Hudu or ConnectWise PSA and can keep a record for each licence. | Data comes from the latest inspection. Operators archive or deactivate obsolete records in the destination. |
