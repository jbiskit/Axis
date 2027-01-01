# Assessment sources

29 December 2026 · Recommended sources for Axis · No live tenant data

**Start with Microsoft’s published settings for a general tenant review.** Add CISA controls where they cover a gap or a client chooses the stricter target. Use Microsoft’s versioned Intune baselines for managed devices. Keep local operating targets and contract terms separate from security guidance.

Each check should answer three questions. Who recommends this outcome? Which users, devices or services does the client expect it to cover? What evidence would prove it? Store the answers with a stable Axis check ID, the source URL and revision, and the version of the evaluation logic. Record any client override separately. A change in the client’s target should never rewrite a past assessment.

## Microsoft 365

[Microsoft 365 Baseline security mode](https://learn.microsoft.com/en-us/microsoft-365/baseline-security-mode/baseline-security-mode-settings?view=o365-worldwide) gives a practical starting list for Entra, Exchange Online, Teams, SharePoint, OneDrive and Microsoft 365 Apps. Review individual settings and their dependencies. Use the relevant workload’s documentation to identify the effective setting. Where Microsoft publishes a continuously updated page, record the review date and the exact expected value in the Axis release.

[CISA’s SCuBA index](https://github.com/cisagov/ScubaGear/tree/main/baselines) lists seven baselines covering Entra ID, Exchange Online, Power BI, Power Platform, [Security Suite](https://github.com/cisagov/ScubaGear/blob/main/PowerShell/ScubaGear/baselines/securitysuite.md) (including Defender and Purview), SharePoint with OneDrive, and Teams. CISA designed these policies for US federal agencies. Record whether each control is required or recommended, which licences it needs and when it applies. Let clients choose which recommendations to adopt.

Use the baseline documents in a reviewed [release such as v2.0.0](https://github.com/cisagov/ScubaGear/releases/tag/v2.0.0). Preserve the full policy ID including its version suffix. [ScubaGear](https://github.com/cisagov/ScubaGear) is CISA’s PowerShell and Rego implementation. Consult it to understand automated coverage and edge cases. A control requiring manual evidence stays open until reviewed. An Axis result should identify the code that actually ran.

### One check with two sources

Both Microsoft and [SCuBA MS.AAD.1.1v1](https://github.com/cisagov/ScubaGear/blob/v2.0.0/PowerShell/ScubaGear/baselines/aad.md#msaad11v1) call for blocking legacy authentication. Check [Entra security defaults](https://learn.microsoft.com/en-us/entra/fundamentals/security-defaults) and [Conditional Access policies](https://learn.microsoft.com/en-us/graph/api/resources/conditionalaccesspolicy?view=graph-rest-1.0). For Conditional Access, check both legacy client types, targeted users and resources, exclusions and the block action. [Report-only](https://learn.microsoft.com/en-us/entra/identity/conditional-access/policy-block-legacy-authentication) shows potential impact. It cannot prove enforcement. If access to the policy is denied, leave coverage unverified unless another verified control proves the outcome. Cite both sources on one finding when the requirements match. Evaluate different scopes separately.

## Intune and Windows

1. Choose the product and release from [Intune’s version index](https://learn.microsoft.com/en-us/intune/device-security/security-baselines/overview). Examples include Windows 25H2, Defender for Endpoint 24H1, Edge 139 and Microsoft 365 Apps 2512. Use the selected version’s [documented settings and values](https://learn.microsoft.com/en-us/intune/device-security/security-baselines/ref-windows-mdm-settings?pivots=mdm-25h2) as the target. A newer release warrants a review of changes before adoption.
2. Match those values to Graph beta [configuration policy templates](https://learn.microsoft.com/en-us/graph/api/intune-deviceconfigv2-devicemanagementconfigurationpolicytemplate-list?view=graph-rest-beta) in the [baseline family](https://learn.microsoft.com/en-us/graph/api/resources/intune-deviceconfigv2-devicemanagementconfigurationtemplatefamily?view=graph-rest-beta). Read `/beta/deviceManagement/configurationPolicyTemplates` with `templateFamily eq 'baseline'`, then [/{id}/settingTemplates](https://learn.microsoft.com/en-us/graph/api/intune-deviceconfigv2-devicemanagementconfigurationsettingtemplate-list?view=graph-rest-beta) for the chosen template. These reads need an active Intune licence and appropriate consent such as `DeviceManagementConfiguration.Read.All`.
3. Preserve [template ID, base ID, numeric version and display version](https://learn.microsoft.com/en-us/graph/api/resources/intune-deviceconfigv2-devicemanagementconfigurationpolicytemplate?view=graph-rest-beta) with setting definition IDs. The existing [Axis template list](../crates/axis-sdk/src/object_detail.rs) prefers recent versions and omits the display version from its summary. Keep the reviewed target independently so historical runs remain reproducible.
4. Compare tenant policy values, assignments and device deployment results separately. A matching profile can still be unassigned. A generic setting default alone cannot establish Microsoft’s recommendation. For Group Policy reviews, source the matching OS release from the [Security Compliance Toolkit](https://www.microsoft.com/en-us/download/details.aspx?id=55319) and verify each mapping to an Intune setting.

## Workload-specific decisions

| Area | Target and evidence |
|---|---|
| Email protection | Use Microsoft’s [recommended settings](https://learn.microsoft.com/en-us/defender-office-365/recommended-settings-for-eop-and-office365) for Standard protection and select Strict for designated high-risk recipients. Resolve [preset precedence](https://learn.microsoft.com/en-us/defender-office-365/preset-security-policies), targeting, exceptions and applicable licences before claiming coverage. |
| Purview | Ask the client which data, locations and actions require protection. Compare those requirements with [DLP policy modes and rules](https://learn.microsoft.com/en-us/purview/dlp-policy-reference). Simulation alone cannot prove blocking. Obtain retention periods from the client’s approved records schedule. |
| Windows 365 | Use the [Cloud PC baseline](https://learn.microsoft.com/en-us/intune/device-security/security-baselines/ref-windows-365-settings) for device settings. For [Enterprise administrator access](https://learn.microsoft.com/en-us/windows-365/enterprise/security-guidelines), check [localAdminEnabled and assignments](https://learn.microsoft.com/en-us/graph/api/resources/cloudpcusersetting?view=graph-rest-1.0). Policy targeting alone cannot establish actual local group membership. |
| Microsoft Secure Score | Keep the [daily score, maximum and control scores](https://learn.microsoft.com/en-us/graph/api/resources/securescore?view=graph-rest-1.0) as a separate trend. Use [control profiles](https://learn.microsoft.com/en-us/graph/api/resources/securescorecontrolprofile?view=graph-rest-1.0) for follow-up. [Microsoft accepts alternative mitigations](https://learn.microsoft.com/en-us/defender-xdr/microsoft-secure-score), so points alone cannot prove an Axis check passed. |

## Client requirements and limits

For Australian clients, map relevant checks to the selected release and level of [ASD’s Essential Eight maturity model](https://www.cyber.gov.au/publication/essential-eight-maturity-model). The [assessment guide](https://www.cyber.gov.au/publication/essential-eight-assessment-process-guide) calls for evidence beyond tenant configuration, including recovery exercises. Report which requirements have evidence and leave overall maturity to a complete assessment.

Keep CIS content out of the default catalogue. [CIS’s Product Vendor programme](https://www.cisecurity.org/cis-securesuite/pricing-and-categories/product-vendor) describes commercial licensing and certification requirements. Confirm applicable rights before integrating benchmark content.

For costs, use tenant usage and assignment data alongside contracted prices, commitments and renewal windows. For operations, label [Axis thresholds](tenant-reports.md#interpret-the-numbers) such as seven days since device sync as local review rules. Record the owner and agreed threshold. Missing prices leave savings unpriced. Incomplete or stale evidence stays visible for review.
