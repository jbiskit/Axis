# Axis as a multi-tenant operations console

Research and product recommendations · 16 December 2026

**Start with the question an engineer is trying to answer.** For example, which customers configure a particular BitLocker setting, which policies set it, and where do assignments overlap? An operator should be able to investigate that question before choosing a policy pack or signing into a customer workspace.

## What the alternatives teach us

| Product and primary evidence | Useful workflow | Implication for Axis |
|---|---|---|
| [Microsoft 365 admin center](https://learn.microsoft.com/en-us/microsoft-365/admin/multi-tenant/configure-multi-tenant?view=o365-worldwide) | Microsoft's preview compares two tenants at a time and supports baseline assignment, property-level drift review and selected corrections. Partner relationships can supply customer-specific values. | Compare across three or more clients, preserving the source policy, assignment context, local exceptions and proposed result. Support direct customer relationships as well as a future partner connection. |
| [Microsoft 365 Lighthouse](https://learn.microsoft.com/en-us/microsoft-365/lighthouse/m365-lighthouse-deployment-insights-overview?view=o365-worldwide) | Deployment insights identify regressions, dismissed tasks, excluded users and licensing gaps across clients. | Prioritise new regressions and affected users. Separate data collection failures, unsupported features, exemptions and gaps in actual protection. |
| [CIPP standards](https://docs.cipp.app/user-documentation/tenant/standards), [alignment](https://docs.cipp.app/user-documentation/tenant/standards/alignment) and [tenant groups](https://docs.cipp.app/user-documentation/tenant/administration/tenants/groups) | Documented standards support different reporting and remediation modes, targeting precedence and licence-aware alignment. CIPP also documents a newer Baselines feature flag. | Start in observation mode. Resolve client overrides before group and global defaults. Require an explicit choice for competing group rules. Display what was evaluated alongside any percentage. |
| [Inforcer management](https://www.inforcer.com/365-manager/multi-tenant-management) and [assessments](https://www.inforcer.com/365-manager/tenant-reports-and-assessments) | Tag-based scoping, assignment monitoring and operational alerts sit alongside branded assessments with recommended actions. | Keep one scope across views. Let engineers export evidence from the same findings a customer sees. Separate tag filters from access control. |
| [CoreView Reconcile](https://help.coreview.com/en_US/configuration-manager-saas-reconcile-actions/configuration-manager-saas-reconcile-actions-for-changes) and [skipped configurations](https://help.coreview.com/en_US/configuration-manager-saas-reconcile-skipped-configurations) | Compare configurations, select a direction, confirm changes, and surface objects the service could not read. | Make each proposed change explicit. Never infer that a failed read means an object is missing. Preserve a before-state and re-read after applying. |
| [Augmentt](https://www.augmentt.com/augmentt-platform/) | Links assessment findings to cross-client fixes, change attribution and client reviews. | Put ownership, remediation, change history and customer evidence beside each finding. Keep service recommendations separate from technical scores. |

This is documentation research, including vendor descriptions. It does not establish comparative performance or the reliability of authenticated workflows.

## The workflow to build

1. **Choose scope once.** All registered clients, a tag, or an explicit selection. Show included clients, connection type, read time and partial results on every view. Freeze the target list when a plan is approved.
2. **See what needs attention.** Rank loss of visibility, expiring connectors, failed deployments, conflicts, and regression from the last verified state. Every number should open its supporting rows. Calculate device rates from counts and show how many tenants supplied usable data.
3. **Compare by setting.** Group by definition ID and platform. Display official labels, values, source policies, assignments and exclusions. Distinguish different values across customers from conflicting effective values for overlapping groups within one tenant. A missing observation is inconclusive when the read was partial.
4. **Establish intent.** Adopt a reviewed tenant setting or versioned pack as the desired value, then bind it to a group. Allow a client exception with owner, reason and expiry. Until intent exists, label differences as differences. A majority value cannot establish compliance.
5. **Reconcile before deploying.** For equivalent settings under a different name, offer to link the existing policy. For partial overlap, show shared and unique settings and affected targets. Prefer a narrow change that preserves unrelated settings. Require review for ambiguous identity, unsupported types, group mapping failures or conflicting assignment scopes.
6. **Prove the outcome.** Show proposed additions, changes, removals and affected assignments. Pilot one tenant, verify results independently, then release approved remaining changes. Store attempts, failures, post-change evidence and an undo reference. Keep a separate view for operations awaiting device check-in.
7. **Report.** An MSP report compares customers and lists unknowns. A client report contains only that customer's evidence, movement since last period, accepted exceptions and agreed actions. Never mix customers in a client export.

### Example acceptance scenario

Use three isolated lab tenants. A has encryption configured under a different policy name. B has the setting twice with different values and distinct groups. C denies policy reads. Searching the setting should find the equivalent policy in A, show both policies and targets in B, and display a permission failure in C. No default creation should be offered for any of these. Resolve B's group overlap before proposing an edit. Restore access to C, repeat discovery, and offer a creation only if a complete scan confirms the gap. Verify that a B-only report contains no A or C data.

## Where to invest

| Sequence | Deliverable | Decision gate |
|---|---|---|
| 1. Read across clients | Live overview, health evidence, settings comparison, assignment visibility, per-client as-built and cross-client evidence exports | An engineer can investigate the example without switching workspaces. |
| 2. Manage intent | Stable policy links, per-setting desired values, revision history, group mappings, exceptions, scoped approvals | A renamed equivalent never leads to a duplicate, and applying one change preserves unrelated settings. |
| 3. Make it repeatable | Durable run history, per-tenant queue, retry and verification, before-state snapshots, scheduled reports | A partial outage can be resumed without writing successful items twice. |
| 4. Operate as a team | Optional always-on worker, operator identities, per-client permissions, audit retention, PSA/webhook routing | A revoked connection or operator cannot read or change restricted customer data. |

Keep Axis desktop and the existing Rust SDK as the interactive client and execution library. Use the existing local registry for discovery. Store detailed observations only when retention is configured, separately from client containers, with explicit controls for sensitive values and customer isolation. A shared unattended service requires a separate trust and permission design. A local Windows profile with saved sessions is suitable for a single operator pilot.

### Microsoft integration decisions

- [Graph Tenant Configuration Management](https://learn.microsoft.com/en-us/graph/api/resources/unified-tenant-configuration-management-api-overview?view=graph-rest-1.0) is a candidate for selective native monitoring. The documented limits are 30 monitors per tenant, a six-hour interval and 800 monitored resource evaluations per day. With four cycles, 200 distinct resources consume that quota. Updating a monitor baseline clears prior results and drifts, so retain independent evidence before changes.
- Map [supported Intune resources](https://learn.microsoft.com/en-us/graph/utcm-intune-resources) against actual Axis objects and permissions in lab tenants. Validate nested settings, mappings and exclusions before adopting native monitoring. Keep direct reads for unsupported families and operator-triggered refreshes.
- The Microsoft admin center preview has relationship and workload permission prerequisites. Evaluate GDAP separately from [Graph application permissions](https://learn.microsoft.com/en-us/graph/auth-v2-service), which require administrator consent. Inventory delegated-only operations before promising unattended actions. Keep unattended write access separately approved and narrow.
- Follow [Graph throttling guidance](https://learn.microsoft.com/en-us/graph/throttling). Bound concurrency per tenant, respect Retry-After and share recent reads across views. Avoid an expensive full report scan at startup.

**Defer** broad automatic enforcement, a hosted portal and threat response until the comparison, exception and verification workflow is reliable. These are product recommendations, not claims about features already shipped.
