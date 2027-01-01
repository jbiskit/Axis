# Axis and Inforcer feature parity

16 December 2026 · Axis working tree based on `13f0639`, including local edits · Public product documentation and static code review

**Prioritise managing a baseline across many clients.** Axis has much of the machinery for an engineer working in one tenant. The largest gap is keeping many tenants aligned while the desktop is closed. Adding every missing editor first would still leave that workflow manual.

## What counts as parity

Use [365 Manager](https://www.inforcer.com/platform) as the main target. Track [Inforcer TDR](https://www.inforcer.com/tdr) as a separate product decision. The comparison uses advertised capabilities. I did not access a licensed portal, run Axis, or perform live tenant writes. A gap means I found no comparable end-to-end path in the reviewed code. The priorities and acceptance criteria below are recommendations.

## Recommended delivery order

| Priority | Workflow and vendor evidence | Axis today | Implementation needed |
|---|---|---|---|
| 1 | [Manage clients together](https://www.inforcer.com/365-manager/multi-tenant-management) | Saved sign-ins, a current session, tenant-bound client folders, read-only controls | Register tenants and consent status, tag tenants and policies, scope operator roles by tag, and provide a searchable multi-select client list with health, last successful scan and access failures. |
| 1 | [Automatic backup and recovery](https://www.inforcer.com/365-manager/policy-backup-and-restore) | Local snapshots, stale reminders, two-way comparisons, selective add/update and a local write log with guarded undo | Capture on enrolment and tenant open, retain versioned history across operators, and show property and assignment changes including changes outside Axis. Restore a deleted object or selected settings without reverting unrelated edits. Surface incomplete reads. |
| 1 | [Shared baselines](https://www.inforcer.com/365-manager/shared-baselines) | Local and remote sources, Essential Eight references, packs, kits and manual comparison | Publish immutable revisions, assign modules to clients or tags, pin versions, record approved deviations and review upstream changes. Maintain content by framework, licence and maturity level. |
| 2 | [One-to-many deployment](https://www.inforcer.com/365-manager/multi-tenant-management) | Compare one pack to one signed-in tenant, preview and apply changes, restore assignments and filters | Generate a plan per tenant, resolve references, summarise impact across clients, approve a pilot, queue remaining targets and retry failed steps independently. Include policy impact explanations and validate AI summaries against the actual diff. |
| 2 | [Drift and notifications](https://www.inforcer.com/365-manager/multi-tenant-management) | On-demand drift, health checks, credential expiry and Secure Score data | Schedule scans, distinguish baseline violations from recent changes, include assignment-only drift, certificate expiry, app registrations and score changes. Route deduplicated incidents to Teams, webhooks and PSA tickets with recovery updates. |
| 2 | [Assessments and reporting](https://www.inforcer.com/365-manager/tenant-reports-and-assessments) | Configurable environment reports, compliance data, policy health and Conditional Access analysis | Make checks reusable and configurable, map evidence to framework versions, show pass, fail, unknown and exempt results, add remediation guidance, trends, branding and scheduled exports. Start with Essential Eight and CIS. |
| 3 | [User and group administration](https://www.inforcer.com/365-manager/group-and-user-management) | Directory review, group creation, membership changes and bulk group tooling | Add reusable group deployment across tenants, user onboarding, licence changes, password and MFA resets, scheduled offboarding, session revocation and shared mailbox conversion. Record partial completion per user. |
| 3 | [Application lifecycle](https://www.inforcer.com/365-manager/intune-app-management) | Global and client catalogs, Win32 packaging and upload, dependencies, supersedence and Store tools | Provide a maintained, tested package feed, tenant-specific install parameters, a common approval and targeting workflow, update rollout and version compliance reporting. Budget for ongoing package validation. |
| 4 | [Copilot readiness](https://www.inforcer.com/365-manager/copilot-readiness-assessments) and [Copilot Manager](https://www.inforcer.com/365-manager/copilot-manager) | Existing Purview and identity data can supply some checks | Assess oversharing, labels, DLP and access. Add adoption trends, unused licences, shadow AI application and user risk views, and customer reports. Establish telemetry and licence requirements before promising coverage. |
| Separate | [Threat detection and response](https://www.inforcer.com/tdr) | Posture, sign-in and device views plus administrative actions | Continuous event collection, detection and correlation, human SOC review, incident timelines, controlled containment, ticketing and post-incident hardening. Decide whether to integrate a provider or operate a staffed service. |

### First release milestone

Keep Tauri as the operator interface. Reuse the Rust SDK in a background worker that can run on an always-on customer or MSP host. A hosted service is another deployment option. Interactive sign-ins are useful for a desktop pilot. Check unattended authentication and permissions separately for Graph, Exchange and Purview before committing to a hosting model.

1. **Prove read-only monitoring.** Enrol three test tenants and assign one versioned kit containing a Settings Catalog policy, a compliance policy and a script. Capture a snapshot per tenant. Close Axis and change one assignment outside the app. The next scan must identify the affected tenant, setting or target, and send one notification. A tenant that denies access must show unknown coverage and retain its last good snapshot.
2. **Prove controlled deployment.** Preview a revision across those tenants. Resolve groups and filters per tenant. Block ambiguous mappings and stale plans. Apply to one pilot, verify by reading back, then release to the remaining clients. Rerunning the job should skip completed items. Restrict each operator to authorised clients and log the actor, revision and result.
3. **Prove recovery and reporting.** Recover a deleted policy and roll back a changed setting while preserving a later unrelated edit. Show alignment before and after, including exceptions, unresolved findings and the evidence behind each result. Generate a client-specific report.
4. **Expand coverage in parallel once the workflow works.** Start with Conditional Access and its dependencies, then Intune app policies and ESP, then Exchange, SharePoint and Teams. Validate each new family through the same workflow. Treat reviewed plans, approval gates and exception expiry as Axis design choices.

Keep shared job history and encrypted snapshots separate from local client containers. Closing a container must stop writes to that folder. Make background enrolment explicit and revocable. Place tenant objects under Manage, reusable content under Library and enrolment wizards under Get Started. Preserve bulk selection, raw JSON, refresh and deletion where supported.

## Policy coverage ledger

The [coverage page](https://www.inforcer.com/microsoft-365-policy-coverage) defines support across snapshot, comparison, deployment, restoration and removal. Its [published feed](https://25566532.fs1.hubspotusercontent-eu1.net/hubfs/25566532/policy-list.json) was last modified 14 December 2026 UTC. The 63 entries include 58 supported families and five in testing. Product groupings follow the feed, including mail protection families split between Exchange and Defender.

| Evidence in Axis | Families | Interpretation |
|---|---:|---|
| Pack | 19 | A corresponding export and restore path exists. Verify the listed details, comparison, deletion and cross-tenant behaviour. |
| Partial | 19 | Some relevant inventory, editing or restore functionality exists. A complete pack workflow was not established. |
| Gap | 20 | No dedicated equivalent identified for the named control. Generic inventory or a related policy does not establish support. |

These are engineering triage counts. They do not measure percentage parity. A single tenant-settings family may contain many controls. For each row record the supported fields, editions, platforms, permission model and results for all five operations. Treat protected defaults and singleton settings as explicit exceptions where removal is unavailable.

| Product | Inforcer family | Axis | Next implementation or verification |
|---|---|---|---|
| Exchange Online | Anti-Malware Policies | Pack | Check paired rules and default-policy restrictions. |
| Exchange Online | External Sender Tagging | Gap | Add external sender settings and exceptions. |
| Exchange Online | Journal Rules | Gap | Add journal rules and destination mapping. |
| Exchange Online | Mail Flow Rules | Gap | Add transport rules with ordering and dependencies. |
| Exchange Online | Mail Flow Settings | Gap | Add organisation-wide transport settings. |
| Exchange Online | Organization Config | Gap | Add Exchange organisation configuration with field-level updates. |
| Exchange Online | Spam Policy (Inbound) | Pack | Check paired rules, lists and default handling. |
| Exchange Online | Spam Policy (Outbound) | Pack | Check paired rules, lists and default handling. |
| Exchange Online | Unified Audit Logging | Gap | Add audit logging configuration and verify effective state. |
| 365 Admin | Self-Service Licensing | Gap | Add product-level self-service controls. |
| Defender for Endpoint | Custom Indicators | Gap | Add indicator management separately from device inventory. |
| Defender for Office 365 | Anti-Phishing Policies | Pack | Check rule targeting, exceptions and priority. |
| Defender for Office 365 | Default Quarantine Policy | Partial | Separate default selection and mutable settings from protected built-ins. |
| Defender for Office 365 | Quarantine Policies | Pack | Verify custom permissions and references from other mail policies. |
| Defender for Office 365 | Safe Attachments | Pack | Resolve policy references and rule priorities. |
| Defender for Office 365 | Safe Links | Pack | Resolve policy references and rule priorities. |
| Defender XDR | Custom Detection Rules | Gap | Add custom detection rule management. |
| Entra ID | Certificate-based Authentication | Partial | Check authentication method reader coverage and add certificate policy configuration. |
| Entra ID | Conditional Access - Authentication Strengths | Partial | Extend strength inventory to custom definitions and map built-ins. |
| Entra ID | Conditional Access - Named Locations | Partial | Export locations and resolve references before dependent policies. |
| Entra ID | Conditional Access - Policies | Partial | Reuse CA editor and coverage analysis. Map groups, roles, apps, locations and strengths before activation. |
| Entra ID | Entra Tenant Settings | Partial | Map the tenant settings reader against individual controls and add scoped updates. |
| Entra ID | Organization Settings | Gap | Inventory organisation-wide controls separately from directory policy objects. |
| Entra ID | Password Expiration Policy | Gap | Add per-domain expiration configuration. |
| Entra ID | Password Protection | Gap | Add directory password protection settings. |
| Entra ID | System-preferred Multifactor Authentication | Gap | Add tenant-wide policy controls. User registration flags alone are insufficient. |
| Intune | Android Store Apps | Partial | Extend app inventory to store metadata, deployment and targets. |
| Intune | App Configuration Policies (Managed Apps) | Partial | Extend targeted managed app configuration inventory to payloads and assignments. |
| Intune | App Configuration Policies (Managed Devices) | Partial | Extend mobile app configuration inventory to payloads and assignments. |
| Intune | App Control for Business — Managed Installer | Gap | Add managed installer configuration independently of general endpoint policies. |
| Intune | Configuration Profiles | Pack | Check template versions, nested settings and endpoint security across platforms. |
| Intune | Detection & Remediation Scripts | Pack | Verify both scripts and per-assignment schedules. |
| Intune | Device Compliance Policies | Pack | Verify platform-specific fields, actions and assignments. |
| Intune | Device Configuration Policies | Partial | Extend classic device configuration editing into packs. Check custom profiles and certificates separately. |
| Intune | Driver Update Profiles | Pack | Check approval state and device targets. |
| Intune | Enrollment Status Page (ESP) | Partial | Connect ESP creation and enrolment restore to automatic snapshot enumeration. |
| Intune | Feature Update Profiles | Pack | Check target release and deployment timing. |
| Intune | Intune Roles | Partial | Extend role inventory to custom permissions, scopes and bindings. |
| Intune | Intune Tenant Settings | Partial | Consolidate existing admin controls and map each supported tenant setting. |
| Intune | iOS Store Apps | Partial | Extend app inventory to store metadata, deployment and targets. |
| Intune | Managed App Protection Policies | Partial | Extend protection policy inventory into writable packs for each platform. |
| Intune | Microsoft 365 Apps | Partial | Extend suite inventory to product selection, channel and deployment. |
| Intune | Platform Scripts (Windows) | Pack | Check content and execution context. |
| Intune | Scope Tags | Partial | Extend object tagging to portable tag definitions and references. |
| Intune | Security Baselines | Partial | Identify supported baseline templates and handle version upgrades explicitly. |
| Intune | Shell Scripts (macOS) | Pack | Check script bytes, schedule and run context. |
| Intune | Windows Autopilot Deployment Profiles | Pack | Verify profile type and target groups after restore. |
| Intune | Windows Quality Updates | Pack | Check expedited update options and assignments. |
| Intune | Windows Store Apps | Partial | Reuse Store creation and update. Add portable app definitions and targets. |
| Purview | Data Loss Prevention Policies | Pack | Verify policy rules, locations and exceptions. |
| Purview | Insider Risk Management Settings | Gap | Add tenant-wide Insider Risk settings separately from existing policies. |
| Purview | Label Publishing Policies | Pack | Verify label ID resolution, publication scope and exclusions. |
| Purview | Sensitivity Labels | Pack | Verify hierarchy and protection dependencies. |
| Teams | Teams Events Policies | Gap | Add event policy settings and assignments. |
| Teams | Teams Meeting Policies | Gap | Add meeting policy settings and assignments. |
| SharePoint Online | SharePoint Settings | Gap | Add SharePoint and OneDrive tenant sharing and access settings. |
| Windows 365 | Cloud PC Provisioning Policies | Gap | Add provisioning profiles with image and network mapping. |
| Windows 365 | Cloud PC User Settings | Gap | Add user settings and assignments. |

**Excluded from the target while in testing** — Device Clean-up Rules, Microsoft 365 Group Settings, Authentication Policy, External Access Policies, External Access Organization Settings.

## Axis evidence

- [Authentication](../crates/axis-sdk/src/auth.rs) and [client containers](../crates/axis-sdk/src/client_container.rs) show saved sessions, tenant boundaries and snapshot reminders.
- [Drift UI](../crates/axis-tauri/ui/src/components/packs/PackDriftView.tsx), [pack export](../crates/axis-sdk/src/pack_export.rs), [restore](../crates/axis-sdk/src/pack_restore.rs), [snapshot diff](../crates/axis-sdk/src/pack_diff.rs) and [write log](../crates/axis-sdk/src/write_log.rs) establish the current change workflow. In particular, ESP has enrolment restore handling but is absent from the standard export family list.
- [Exchange and Purview pack kinds](../crates/axis-sdk/src/exchange_write.rs) identify portable mail and compliance policies and restrictions on built-ins.
- [Review queries](../crates/axis-sdk/src/review.rs), [inventory](../crates/axis-sdk/src/inventory.rs) and [desktop commands](../crates/axis-tauri/src-tauri/src/commands.rs) distinguish listings, editors and actions from pack support.
- [Environment report](../crates/axis-sdk/src/environment_report.rs), [tenant health](../crates/axis-sdk/src/tenant_health.rs), [Essential Eight sources](../crates/axis-sdk/src/e8_baselines.rs) and [app catalog](../crates/axis-sdk/src/app_catalog.rs) provide starting points for assessments and packaging.
