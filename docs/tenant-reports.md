# Assessment and reporting

Open **Assessment** inside a client for the active tenant. In **Portfolio**, check the scope picker first. It can include every registered tenant. Axis reads saved connections for those tenants and keeps results separate.

| View | When to use it |
| --- | --- |
| **Assessments** | Run an installed baseline, a saved profile version or the standard tenant checks. |
| **Explore** | Choose from 158 Axis Core and 56 Axis rules checks. **Record counts** opens the 51 report summaries with coverage, finding counts and shortcuts to the underlying records. |
| **Findings** | Start with the criteria you were viewing. Investigate failures, review evidence gaps and see what requires manual evidence. Choose another profile or version using **Criteria**. Passing and unrun checks are available in the other views. |

Explore shares results with the built-in criteria. Each saved profile version keeps its own results. Open that version in Assessments or Findings to review its evidence. The same check can have different severity or requirements in two versions.

**Findings** and generated reports group failures caused by the same SharePoint Anyone link setting. Expand **Contributing checks** to see each verdict, threshold and documented exception. Reviewing or rerunning the finding includes all of its checks. The unfiltered assessment and its export preserve individual results. A tenant allowing new authenticated guests can still fail the stricter SCuBA check on its own.

Use **List** for priority order, **By workload** to run or collapse a workload, and **By tenant** to compare customers. You can switch layouts without losing your selection or the open inspector. The finding count includes failed checks and investigations. Incomplete evidence has its own filters.

## Run a review

1. Open **Explore** and filter by workload or purpose. In the client workspace the Intune entry opens all workloads. Entra, Defender and Purview open their own filter. Choose **All workloads** to expand it.
2. Run one report, tick several or run everything matching the filters. Changing a filter clears the selection. Shared sources are read once per connection within a batch.
3. Select a check name to inspect the result. Choose **All records** for the underlying data, including successful audit events. In **Record counts**, choose the report name or a number under **Findings** or **To verify**. Use **Inventory only** to inspect or export records outside the scope of an installation or pricing decision. Look at source warnings and collection times before drawing conclusions. A failed refresh excludes previous findings for that tenant and check.
4. Open a row for evidence. Where available, follow the link to a device, application, policy, account or event. **Open** and **Reviewed** track finding review during this session. Refreshing the check resets its marks. The counts still include reviewed findings. Each result has its own selection and drill-down, even when Microsoft conceals an ID or returns the same ID for different records.
5. Export selected rows or the filtered records to CSV or JSON. Both can contain identifying information. Use **Generate report** for an HTML summary. In Portfolio, select one customer under **Audience** before sending a client copy. Matching records and identities are opt-in. Review the preview and handle saved files as customer data.

The reports do not change tenant configuration. Data and prices remain in memory while the corresponding workspace is open. Switching sessions, leaving the workspace or closing Axis can discard the review. Save a dated export to retain evidence. In Portfolio, **Environment documentation** opens the existing as-built documents.

## Follow a bulk run

The progress bar shows the original selection, elapsed time and work processed. **Tasks** shows the same percentage when you leave the report list. In Portfolio, one check on two tenants counts twice.

Reports share evidence, so one source can advance several checks. A source that returns an error still completes its read. Results appear after each batch, including any retries. The completion message flags unavailable reads. Use the actual outcomes to judge coverage or compliance.

## Understand the criteria

In **Assessment → Criteria**, choose **Axis Core security**, **Tenant checks · Axis rules** or a version from **Assessment library**. The same choices apply inside a client and across Portfolio. Axis uses live configuration as evidence for these checks. Local policy packs, tenant exports and Settings Catalog entries cannot supply assessment criteria.

### Axis Core security v2.0.0

Open **Assessment → Assessments → Criteria → Axis Core security** inside a client or in Portfolio. Filter by workload, source, check, severity or result. Search by title, control ID or mapped source ID. Select a check to inspect its scope, source revision, access requirements and expected value. Run all 158 checks together or run the filtered or selected checks. The progress indicator counts checks and shows how many shared sources have returned.

Axis uses existing connections for reads. The profile has 103 checks with live sources, 54 requests for operator evidence and one retirement check that needs no tenant read. The 42 shared sources include Graph, Exchange Online, Purview and a local Windows DNS check for up to 50 Exchange accepted domains. No consent or remediation is part of an assessment. Running only operator checks needs no tenant data.

Axis Core evaluator 2.0.2 and Axis rules evaluator 1.0.2 use the collection date for SharePoint IDCRL. From [1 May 2026](https://techcommunity.microsoft.com/blog/microsoftmissioncriticalblog/legacy-sharepoint-authentication-idcrl-is-retiring-%E2%80%94-what-to-do-before-may-1-202/4499131), BSM-AUTH-10 returns **Not applicable** on a complete settings read. Sharing defaults keeps the raw flag as inventory only. Earlier snapshots retain the configuration check. Entra legacy client controls are evaluated separately.

| Baseline | What is covered |
| --- | --- |
| CISA SCuBA · ScubaGear v2.0.0 | 92 policy IDs across Entra ID (34), Exchange Online (12), Security Suite including Defender and Purview (24), SharePoint and OneDrive (8) and Teams (14). The reference shows the published SHALL or SHOULD and revision. Axis prioritises findings independently. |
| Microsoft 365 Baseline security mode | 47 entries across authentication, applications, files and room devices. Enrollment MFA appears twice. Shared requirements link to both sources and count once. Two cross-service settings involve Power Platform. Axis has no dedicated Power BI or Power Platform policy connection, so the separate SCuBA baselines for those products are outside this release. |
| Microsoft Intune security baselines | Nine product profiles compare 1,183 top-level setting defaults including dependencies. The same setting can occur in multiple profiles. Choose the profiles relevant to the deployment. HoloLens Standard and Advanced are alternatives. |
| Microsoft email and collaboration protection | Eight configuration checks compare up to 119 parameters across policy families. Each applicable policy instance is compared separately. Standard and Strict recommendations can differ. Confirm recipient scope, overrides, priority and licences before changing anything. |

The 11 original controls retain their IDs and criteria. Their evidence limits still apply.

| Controls | Question | Evidence limits |
| --- | --- | --- |
| AX-ENT-01 | Is legacy authentication blocked? | Confirm security defaults or unrestricted, enabled Conditional Access blocks covering both legacy client types. Multiple policies can provide coverage. Report-only policies cannot enforce a block. Unresolved targeting or exclusions require investigation. |
| AX-ENT-02 | Can reported administrators use MFA? | Registration data shows capability. Enforcement and phishing resistance require separate proof. |
| AX-ENT-03 to 06 | Can ordinary users register apps? Is admin consent routed for review? How much directory access do guests get and who can invite them? | Tenant defaults and reviewer configuration leave individual role grants, review activity and existing guest access outside the check. |
| AX-INT-01 | What happens to devices with no assigned compliance policy? | The tenant default is independent of how many devices are visible. |
| AX-INT-02 and 03 | Do Windows devices report encryption and compliance? | Axis accepts status from Intune devices checked in within 30 days. Missing inventory, stale check-ins and unknown states cannot establish a pass. |
| AX-EXO-01 | Do outbound spam policies block automatic external forwarding? | Axis requires explicit Off across the policies, including the default. Automatic by itself leaves the effective behaviour uncertain. |
| AX-SPO-01 | Can SharePoint sites allow anonymous links? | The tenant sharing ceiling alone cannot establish access to a particular file. |

**Assessed** counts passed and failed checks. **Manual evidence** identifies exactly what an operator needs to inspect. **Verify evidence** means collection succeeded but the information cannot establish the result. **Unable to assess** means a required read failed. **Not run** and **Not applicable** are distinct. Marking a row reviewed never changes its outcome. A reported difference does not establish a breach, and a pass only covers the stated scope. The profile provides no overall certification.

Open **Setting comparisons** to search definitions or filter by status. Intune distinguishes conflicting, scoped, unassigned and missing values. A value in an unassigned policy cannot establish protection. A missing Microsoft template can mean the product is absent or managed another way. Confirm applicability, assignment filters and device deployment before drawing conclusions. DNS records use the local resolver. Timeouts, SPF redirects and unresolved parent policies need independent verification.

Each new read replaces the selected tenant and control results, including when it fails. HTML shows workload counts, mixed runs and expandable setting details. CSV and evidence JSON preserve run IDs, revisions and source links. **Setting comparisons CSV** gives one row per setting and policy comparison. Evidence JSON and optional matching records can contain account names, devices, domains and service errors. Save a dated copy before rerunning if you need the prior snapshot.

See the [assessment model](design/assessment-model.md), [coverage and sources](axis-core-coverage-sources.md), [current release](../crates/axis-tauri/ui/src/lib/axisCore/release.ts) and [original controls](../crates/axis-tauri/ui/src/lib/axisCoreV1.ts).

### Keeping assessments up to date

**Run** refreshes evidence for the selected tenants and checks. It uses the criteria installed with Axis. Microsoft and CISA can revise their guidance independently. Axis does not monitor those pages or import new rules during a scan.

For a baseline update, a maintainer compares the [published sources](axis-core-coverage-sources.md) with the pinned versions, reviews the expected values and evidence requirements, updates the affected control revisions and ships a new profile with an Axis update. Changes to the evaluation logic also have an evaluator version.

Open a check and expand **Source and evidence** to see the guidance review date and evaluator. Check the source references and control revision when comparing runs. Before updating or rerunning, export a dated snapshot if you need the old results. Clear the filters and selection and use **Run all** for a fresh snapshot of the whole profile.

### Curating an assessment

1. Open **Portfolio → Library → Assessment library → + New profile**. Start with Axis Core, Axis rules, both sets, an empty selection or a copy of a saved profile. Copies retain settings and leave tenant exceptions with the original profile.
2. In **Checks**, use **List** or **By workload**. Filter by purpose and tick individual rows, a workload or all matching checks. For example, add **Inactive licences** and **Service health** alongside a Core check. Axis rules use the severity of each finding by default. You can override it for a profile. Evidence gaps remain unrated. **Adjustable thresholds** shows the Core checks that also accept a numeric limit.
3. Use **Exceptions** to record a reason, owner and expiry for one tenant and check. An exception is active through the expiry date in UTC. It annotates the finding and leaves its outcome and priority intact. The matching tenant's exports can include the note and owner. Keep sensitive details out of these fields.
4. Choose **Save version**, enter a change summary, then **Open in Assessment**. Confirm the tenant scope and run the checks. Use **Versions** to reopen an earlier version or **Restore as draft** to base a new version on it. Saving never overwrites previous versions.

Axis Core 2.0.0 has eight adjustable limits. Two set the maximum age of device evidence for encryption and compliance. Two limit application password and certificate lifetimes. Two set Global Administrator limits for the headcount and narrower-role checks. The last two set anonymous link expiry and guest reauthentication requirements for SharePoint. These change the evidence you must verify manually. Saving a profile never changes a tenant setting.

**Review a baseline update.** When an Axis update includes a newer Core release, open **Updates** on a saved profile. Compare changed requirements and references, check removals and select any additions. **Adopt in draft** stages the new release. Review your settings and exceptions, then save a new version. You can keep running any previous version. Neither installing an update nor running a check upgrades a saved profile.

Profiles, change summaries and exception notes are stored locally in Axis on this device. The latest assessment results are held in memory separately. Export results before rerunning or closing Axis to keep an audit record.

### Build a custom check

1. Open **Portfolio → Library → Assessment library** and choose a profile. Select **+ New custom check**. From **All checks**, name a profile first.
2. Use **Blank or example** to try a starting point or choose **Start blank**. Choose one read-only evidence source and a purpose. The editor shows the required access. The live preview uses fictional records and makes no tenant requests.
3. Set the **Scope**. A record must match every scope filter. Leave the scope empty to evaluate all returned records. Under **Pass a record when**, choose **All conditions match** or **Any condition matches**. Text matching ignores case. Time thresholds use elapsed 24-hour days at collection, including fractional days.
4. Set **Allowed failures** as a whole number of records or a percentage. A result exactly at the limit is within tolerance. For example, the Microsoft 365 seat example accepts products with at least 85% utilisation or at most five unused seats. Two of five sample products fail. Allowing 40% passes the check, while 39% fails it.
5. Choose the severity of a confirmed failure. Write the impact and recommended remediation, then select **Add to draft → Save version**. Select **Open in Assessment** and confirm your tenant scope before running. Remediation appears as guidance. Axis makes no changes to the tenant.

Use **Custom checks** to edit, duplicate, exclude or remove definitions. Clearing a checkbox skips that check while retaining its definition. Removing it also removes its draft exceptions. Earlier versions remain available. Review exception justifications after changing a check. Profile names, conditions, guidance and exceptions may appear in exports, so avoid secrets and unnecessary personal details.

The sources cover Entra authentication registration, user sign-in activity, Conditional Access policies, application credentials, Microsoft 365 products and licensed users, SharePoint settings, Exchange outbound spam policies, Defender incidents and Intune managed devices. Memory and storage conditions require an individual hardware read per managed device. A large estate may take longer to assess.

**Verify evidence** means some required values were missing or the response was incomplete. A confirmed failure can still exceed the allowance even if all unknown records would pass. A populated response with no matching records returns **Not applicable**. An empty collection needs verification. A failed source read returns **Unable to assess**.

### Run a subset for this session

In **Portfolio → Assessment**, choose the tenant scope and **Axis Core security**. Filter by workload or source, or search for control IDs. Use **Run filtered** or tick individual rows and choose **Run selected**.

For example, choose **Device encryption** under **Tenant checks** to see which devices report encryption enabled. Use **Policy packs → Deployment comparison** separately to compare local policy files with deployed policies.

## Act on findings

Reports show the highest priority in the selected tenant scope. **Recommendation** describes the suggested next step. Select **View guidance** to read the business impact and remediation. **Run check** collects updated evidence. Neither control changes the tenant.

For **Device encryption**, select the unencrypted count to see devices reporting encryption off. The unreported count opens a separate list of devices with unknown status. Click outside the evidence window, choose **Close** or press Escape to return to the assessment.

Open a report for individual records, sorted by severity and then confidence. The severity filter on the catalogue matches the highest rating per report. The filter inside a report matches individual records.

| Axis priority | Meaning | Example |
| --- | --- | --- |
| P1 · Critical | Escalate active harm through incident response | A confirmed compromised identity |
| P2 · High | Address material access or service exposure promptly | Permanent privileged access or an expired connector |
| P3 · Medium | Plan corrective work with the owner | A user lacks a permitted MFA method |
| P4 · Low | Validate intent during routine maintenance | A staged report-only policy |
| Unrated | Obtain missing evidence before deciding | No device results, missing prices or a blocked read |

These are Axis triage defaults. Confidence describes how well the evidence supports the proposed step. A directly observed condition usually has high confidence. An inference that depends on usage, ownership or effective scope has medium confidence. Inconclusive evidence has low confidence and remains unrated. A passed, inapplicable or unrun check has no severity. Counts across reports can overlap. For example, several findings can concern one administrator.

Generated HTML summarises actions by tenant and report. Only opt in to record details when the recipient needs identities. Record exports include the priority, severity, confidence, action, business impact and recommended remediation. A source priority or severity is kept separately from the Axis rating.

### Interpreting signing and DLP results

**DKIM signing** joins Exchange signing configurations to accepted domains, including domains with no configuration. Axis checks for an enabled, valid configuration and a [published selector key](https://learn.microsoft.com/en-us/defender-office-365/email-authentication-dkim-configure). Open **All records** to compare signing status with DNS. Confirm which domains actually send mail. A DNS timeout, a domain past the 50-domain lookup limit or an unmatched configuration needs verification.

**DLP enforcement** shows each policy’s deployment status. When a policy is successfully distributed in enforcement mode, open **Tenant DLP rule coverage** to inspect the four Axis Core checks for sensitive data types, locations, blocking and user notifications. This row covers [rules across policies](https://learn.microsoft.com/en-us/purview/dlp-policy-reference) and counts as one report record. Missing rule evidence prevents a pass even if deployment succeeded.

Both reports request this evidence when run individually. In **All checks**, the detailed Core checks and the report summaries can describe the same underlying gap.

### Conditional Access exceptions

For high-risk users, high-risk sign-ins and device code flow, the report-only count includes only block policies matching the required population, resources and [policy conditions](https://learn.microsoft.com/en-us/graph/api/resources/conditionalaccessconditionset?view=graph-rest-1.0). A legacy-client block does not count toward those checks. A matching report-only policy cannot satisfy an enforcement requirement.

An exclusion takes precedence for [that policy](https://learn.microsoft.com/en-us/entra/identity/conditional-access/concept-conditional-access-users-groups). Check effective coverage across **all** policies and preserve [emergency access](https://learn.microsoft.com/en-us/entra/identity/role-based-access-control/security-emergency-access). A [report-only policy](https://learn.microsoft.com/en-us/entra/identity/conditional-access/concept-conditional-access-report-only) simulates decisions. Its exclusions affect the simulation. The [Graph policy](https://learn.microsoft.com/en-us/graph/api/resources/conditionalaccesspolicy?view=graph-rest-1.0) does not supply a per-exclusion business justification.

1. Go to **Assessment → Explore → Conditional Access posture → All records**. Select a policy with exclusions and select the target in **Exclusions**. Axis shows an ID when it cannot resolve a name. A group is one configured target, regardless of membership.
2. Optionally select **Record reason**. Describe the dependency or compensating control, add an owner and review date if known, then select **Save in workspace**. A due date flags the note when opened. No background reminder is scheduled.
3. Use **Save reasons file** to keep that policy’s notes beyond the workspace. The JSON contains identifiers and notes in plain text. Store it privately, omit secrets and use **Load reasons file** on the same tenant and policy version. Conflicting or stale files are rejected. Confirm group membership separately, since membership can change without a policy edit.

Notes are local context for the next audit. They do not change Microsoft Entra, lower priority, or appear in standard CSV, JSON or HTML exports.

## Catalogue

| Workload | Reports |
|---|---|
| Microsoft 365 | Blocked & licensed, Inactive licences, Overlapping licences, Licence optimisation, Subscription capacity, Subscription lifecycle, Licence assignment errors, Service health |
| Copilot | Copilot adoption |
| Exchange | Mailbox capacity, External forwarding, DKIM signing |
| SharePoint | SharePoint storage, SharePoint external sharing, Sharing defaults |
| OneDrive | OneDrive storage, OneDrive external sharing |
| Teams | Teams activity |
| Entra | MFA capability, Inactive accounts, Guest access, Synced privileged users, Standing privileged roles, Credential expiry, Conditional Access posture, Identity risk, Directory device activity, Sign-in events, Directory changes |
| Intune | Device posture, Unassigned configuration, Policy deployment, Compliance deployment, App deployment, Windows updates, Enrollment and connectors, Intune changes |
| Defender | Secure Score actions, Endpoint health, Incident review, Anti-phishing, Safe Links, Safe Attachments |
| Purview | DLP enforcement, Label publishing, Sensitivity label coverage, Purview audit searches, Retention actions |
| Windows 365 | Cloud PC lifecycle, Cloud PC provisioning, Cloud PC local admins |

## Interpret the numbers

- **Reporting** counts tenants that returned the required sources. A dash means a count is unavailable. **Partial** means coverage is incomplete. Check for scope, licence, role, consent, source limits or missing optional data. A **Complete** report applies only to the visible population and rules evaluated.
- **Findings** count affected records. **To verify** holds inconclusive records. When several rows share a gap, the report summarises what is known and offers one next step per tenant. Expand it or open an affected record for details. **Inventory only** records contribute no findings, passes, verification tasks or savings. A check containing only inventory is **Not applicable**. The same person or device can appear in multiple checks. A finding warrants investigation. A passed check cannot certify regulatory compliance.
- **Licence costs** use monthly contracted unit prices. Open **Seat prices** in a priced report, enter the three-letter currency code for each tenant and leave missing prices blank. Zero means a free product. Totals show only priced rows and annualise at 12 months. Scenarios overlap. Do not add estimates across reports or currencies. Review commitments, retention, prerequisites, quotas, group assignment and business use before removing a seat.
- **Subscription capacity** shows all inventory. A positive price contributes to estimated idle cost only for an enabled user SKU with matching [non-trial subscription quantities](https://learn.microsoft.com/en-us/graph/api/resources/companysubscription?view=graph-rest-1.0). Company, mixed-trial and unverified allocations are excluded. Axis also recognises Power Automate Free, Copilot Studio Viral Trial, Power Apps for Developer and Microsoft 365 E5 Developer by [product code](https://learn.microsoft.com/en-us/entra/identity/users/licensing-service-plan-reference). Confirm billing for other products before entering a price. Subscription lifecycle flags transitions within 60 days, which can differ from cancellation deadlines.
- **Licence optimisation** compares enabled [user features](https://learn.microsoft.com/en-us/graph/api/resources/serviceplaninfo?view=graph-rest-1.0). Disabled features and company-wide services are excluded. Unresolved user features prevent a comparison. Accounts with only recognised developer, free or trial products stay in inventory until you enter a valid price for one of those assignments. Mixed or unverified products still require evidence. Review company-wide dependencies separately before switching products.
- **Usage** requests 90 days. Checks use the report refresh date. Axis treats usage aged 14 days or more as uncertain. Masked, duplicate or missing identities cannot establish inactivity. When usage cannot be matched, **Inactive licences** shows the [last successful Entra sign-in](https://learn.microsoft.com/en-us/graph/api/resources/signinactivity?view=graph-rest-1.0) by directory user ID where available. These sign-ins can be non-interactive. Sign-in evidence alone stays under **To verify** and contributes no estimated cost. **Inactive accounts** distinguishes attempted access from a successful sign-in. Storage reports retain quota usage and active file counts when the activity date is missing. Undated storage and Teams activity cannot establish 90 days of inactivity.
- **App deployment** checks Intune device counters against assignment intent. An app with five zero counters is inventory only when a complete, matching assignment read confirms it is unassigned or available only. Any failed installs still count. Missing, truncated or ambiguous assignment evidence leaves zero-result apps under **To verify**. Required assignments with no results share a coverage check. Compare visible Intune devices with Entra management flags and verify targeting. Neither inventory establishes how many devices should have installed an app.
- **Security** uses separate evidence for registered MFA methods, capability, policy settings and sign-in outcomes. Inactive member, guest and directory-device checks use 90 days. Pending guest invitations and expiring credentials use 30 days. Intune device sync uses seven days. Mailbox and storage pressure starts at 85% or a reported mailbox warning limit.
- **Mail and data protection** reviews visible policies. When a Purview list leaves distribution pending or unknown, Axis checks the policy by GUID and shows the source and original status. Built-in Safe Attachments protection uses its linked built-in rule. An inconclusive match stays unverified. System-controlled forwarding requires checking effective rule scope and mail flow. Validate recipient targeting, priority, exceptions, distribution and effective access. Sharing counts indicate past activity. Secure Score actions show matched controls. Defender endpoint health covers up to 500 devices seen by the 30-day hunting query.
- **Windows 365** uses the Graph beta inventory for lifecycle and version 1.0 for policy checks. Confirm actual utilisation with the service owner before resizing. The sizing API needs write-capable access.

## Audit scope

| Report | Evidence and limits |
|---|---|
| Sign-in events | Latest 1,000 events from the last 24 hours. Check error codes, interactive state, client type and correlation ID. |
| Directory changes | Latest 500 entries from seven days. Shows actor, target and changed field names where returned. |
| Intune changes | Up to 250 entries from 30 days. Use **Open event** for the corresponding Write activity entry. |
| Purview audit searches | Lists existing searches. Choose a completed search and select **Read audit events** to inspect up to 1,000 records. Search filters, service limits and audit retention apply. Export events separately. Axis excludes raw audit payloads and client IPs. |
| Retention actions | Shows configured label actions for review. Check the applicable holds and workload policies separately. |

## Access

Discovery keeps its fixed Graph permissions. For a Read-only or Read & Write connection, use **Tenants → Edit permissions** and request only the sources needed. Existing sign-ins are unchanged. Additional consent, roles and product licensing can be required.

For Read-only app registrations, **Copy manifest** includes identity risk, Defender incidents, SharePoint settings, service health and Purview audit searches across all services. **Add to sign-in** selects those permissions for the sign-in and registration script. Use **Copy selected only** for a narrower manifest, including when using a service-specific audit permission. Windows 365 and usage reports remain optional.

| Evidence | Optional delegated access |
|---|---|
| Microsoft 365 usage and Copilot | **Mailbox and usage reports** requests `Reports.Read.All`. Discovery already requests it. A supported reporting role is required. |
| Entra identity risk | `IdentityRiskyUser.Read.All` |
| Defender incidents | `SecurityIncident.Read.All` |
| SharePoint sharing defaults | `SharePointTenantSettings.Read.All` |
| Microsoft 365 service health | `ServiceHealth.Read.All` |
| Windows 365 | `CloudPC.Read.All` |
| Purview audit | Prefer a service-specific permission such as `AuditLogsQuery-Exchange.Read.All` in extra scopes. The optional all-services switch requests `AuditLogsQuery.Read.All`. A Purview audit role is also required. |

Exchange and Purview policy checks use the corresponding administrative service on a matching app registration. Discovery and Graph-only connections cannot supply these tokens. Named Exchange mailbox capacity and archive reads require Exchange access. Directory, Intune and Defender checks also depend on the signed-in user's visibility.

See [research and source references](tenant-report-research.md) for Microsoft's reporting definitions, permissions and collection limits.
