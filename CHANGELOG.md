# Changelog

Notable user-facing changes to Axis are recorded here.

## [Unreleased]

Add release notes here before preparing the next version.

## [0.1.15] - 2026-12-15

### Added

- Device conflicts show contributing policies and their configured values. Review the impact before aligning values, removing settings or excluding groups across multiple policies.
- Policy sets open on their members. Search, add or remove members in bulk and open supported policies for editing. JSON imports check for missing, duplicate or ambiguous members before creating a set.
- Search configured settings by name, category, value or Graph ID in Settings Catalog and template-backed policies.
- Bulk assignment updates add missing targets by default. Choose **Update existing assignments** to change matching targets, **Replace a group** to move assignments while keeping their settings, or **Replace all assignments** to overwrite or clear the selected lists. Review shows each policy's changes before saving.
- Hovering a named location in a Conditional Access policy's inspector (Conditions → Locations) or in the network column of the policy viewer shows its details. For an IP location that's its ranges and whether it's trusted. For a country location it's the countries, whether unknown countries are included, and the lookup method. Long lists scroll.

### Changed

- Overview loads independent sections together. The title-bar search loads tenant lists on demand, shares results with the corresponding screens and skips unrelated lists for a `type:` filter.
- The device list requests up to 501 rows at once to show the first 500 and indicate when more are available. Bulk scope-tag previews read four objects at a time and stop queuing reads when closed.
- Object inspectors, comparisons, restore lookups and exports overlap independent reads. Axis reuses Graph connections and spaces out related requests when Graph asks it to wait. If Graph requests a delay longer than two minutes, Axis asks you to retry later. A stalled Graph GET times out after two minutes.
- Client snapshots reuse complete object details from the pack when building the report. The saved HTML and Markdown stay in the snapshot folder. The desktop receives their paths, counts and warnings.

### Fixed

- Bulk policy set exports include their members so they can be imported into another tenant.
- Bulk setting removals and edits check the complete list against the policy's setting count, preventing false HTTP 502 errors when Graph reports only the first page's size.
- Assignment edits, copies and restores now read every page and stop if any target, filter or schedule cannot be preserved. Missing assignments leave existing targeting alone. Only an explicit empty list can clear assignments during restore. Older snapshots at a former collection limit may need to be exported again.
- Snapshots, live comparisons and restore lookups now cover the full inventory, including scripts. Axis reports unavailable families and avoids treating unread objects as missing.
- Restore checks for existing compliance policies, Group Policy configurations, Windows Update profiles and endpoint security intents. It blocks ambiguous matches and rechecks the reviewed ID before updating. Group Policy and endpoint security intents support creation only. Restoring update ring settings leaves pause and rollback actions alone.
- Compare and Apply now use the same object keys for Autopilot and Group Policy, treat both halves of a remediation script as one change and report unresolved selections.
- A failed Group Policy definition or assignment step now shows the affected object and a retry for that step. A partial write no longer counts as applied.
- Undo checks all pages of assignments for changes and refuses to restore an incomplete history entry.
- Win32 uploads now use the exact package reviewed for each version and dependency. Axis stops if it changed or disappeared. If an older folder contains multiple packages, attach the intended file to select it.
- Settings Catalog saves now apply edits, additions and removals in one validated update, preserving untouched settings and group rows.
- Overview and Intune health reports now read beyond 5,000 records and flag incomplete results instead of presenting them as tenant totals.
- Signing out or switching sessions clears search, device, inventory and inspector data. Delayed responses from the previous session can no longer refill those views.

## [0.1.14] - 2026-12-08

Add release notes here before preparing the next version.

### Changed

- **Conditional Access policies are created and edited in a step-through wizard**, like the Get Started wizards. It follows the Entra portal's layout: Basics, Users, Target resources, Network, Conditions, Grant, Session and Review. Any step can be opened from the step bar. **New policy** on the Policies list opens it blank. A new policy can start from a Microsoft template or pasted JSON. **Edit policy** in a policy's inspector opens the same wizard on that policy. Review shows the policy in plain English, any problems, the state (Report-only, On or Off) and the exact Graph request. **Create** sends a POST, and **Save changes** sends a PATCH. If the save fails, the wizard stays on Review and shows the error. Bulk editing, JSON import, templates and the drafts table are under **Import / bulk**, and a draft's **Edit** opens the wizard.
- The wizard covers settings the old builder didn't have: guest and external user types with external tenants, workload identities, authentication contexts, a resource filter, insider risk, excluded device platforms, a device filter, authentication flows, terms of use, Conditional Access App Control, which sign-ins the sign-in frequency applies to, continuous access evaluation, resilience defaults and token protection.

- When Graph rejects a write, the error now includes the details Graph gives under the generic message, such as which property of a Conditional Access policy it refused.
- In the wizard, users, groups, directory roles and resources are picked from a dropdown with a search box and a checkbox per item. What's picked shows as a compact list under it.

### Added

- Conditional Access policies can be deleted from the list and the inspector.
- **Tenant chat can reach Amazon Bedrock through an AWS profile or SSO sign-in.** Choose **Amazon Bedrock (AWS profile / SSO)** and name a profile from `~/.aws/config`. Axis gets that profile's keys from the AWS CLI v2 for each question, through the standard credential chain, and signs the Bedrock requests itself. Only the profile name and region are stored, and the region defaults to the profile's own. For an SSO profile, run `aws sso login` first. When the sign-in has expired, the panel shows the AWS CLI's error.
- **Change sign-in** in the tenant chat panel switches to another sign-in method while the current one still works. A saved key or AWS profile is used ahead of the `ant auth login` sign-in until it is removed.
- **New trusted location…** on the wizard's Network step creates an IP ranges named location. It is marked as trusted by default, and it is added to the policy's included or excluded locations.
## [0.1.13] - 2026-12-08

Add release notes here before preparing the next version.

### Added

- **Compare and merge Settings Catalog policies:** select two or more and click **Compare**. A side-by-side table shows each setting's value in every policy, marked Same, Different or Only in some. **Only differences** is on by default. Where values differ, click the value to keep. The merge can create a new, unassigned policy or update one of the selected policies. When updating, that policy keeps its other settings, name and assignments, and the other policies are left as they are. Policies built from a template (such as endpoint security) can be compared but not merged. **Delete original policies after merging** deletes all or some of the selected policies once the merge is saved, after a second click to confirm. The policy being merged into is never offered. The compare window can be resized from its corner, or maximized. The pack library's **Combine and merge** uses the same table.
- **Bulk rename:** select policies in a list and click **Rename** to find and replace text in their names. A preview table shows each current and new name before anything is saved, with the found text in red and its replacement in green. **Match case** is off by default. A name that would be left empty is skipped.
- The policy or object open in the inspector is now highlighted in its list: tinted, bold and with an accent bar. Before, review pages such as assignment filters, Purview and Defender didn't highlight it at all.
- **Assignment filters** can be created, changed and deleted from **Manage > Tenant admin > Filters**. **New** starts blank or from a copy of an existing filter. The inspector edits the name, description and rule. Rules are built from expressions chained with And or Or. Each expression picks a property, an operator and a value. The properties, operators and fixed values are the ones Microsoft Learn lists for the filter's platform. **Rule syntax** shows the rule as text. A rule with nested groups opens there, because the builder can't show it. A filter's platform and whether it filters managed devices or managed apps can't be changed after it is created, as in the Intune portal. **Import JSON** takes an exported filter.
- **Tenant chat** answers questions about the signed-in tenant. It is off until you turn on **Settings > Tenant chat**, which adds a chat button to the title bar. It sits beside any page, collapses without losing the conversation, and pops out into its own window. It uses Claude, Claude Opus 5.5 by default, through the Anthropic API or Amazon Bedrock. Paste an Anthropic API key, or an Amazon Bedrock API key. A short-term Bedrock key carries its own region. A long-term key works in any region, so you pick the one to call. The model and the effort level can be chosen in the panel, and both choices are remembered. Opus, Sonnet, Haiku and Fable are listed, and **Other…** takes any model ID. On Bedrock, inference profiles with a geo prefix, such as `au.anthropic.claude-opus-5-5`, are called through Bedrock Runtime, and plain `anthropic.` model IDs through the Claude in Amazon Bedrock endpoint. Keys are kept in the OS keychain and can be removed from the panel. Without a key, it uses the Anthropic Console sign-in from `ant auth login`. The model can only read: it looks things up with Graph GET requests, Intune report reads, Defender advanced hunting, the Axis review lists and Conditional Access coverage, using the current sign-in. Answers lead with the result and show lists as tables, and the model points out what looks wrong and where in Axis to fix it. It knows where Intune and Entra objects live in Graph, runs independent lookups at the same time, and follows Graph paging when an answer needs every page. Devices, Settings Catalog and compliance policies, apps, app protection policies, scripts and Autopilot devices and profiles named in an answer are links that open the object in Axis. Tool calls appear in the panel while they run, and each answer keeps the list of calls it made, with their input and the result. Answers come back sooner: the conversation so far is read from the prompt cache on each step, and large tool results are cut down to what the model needs. Your questions and the tenant data those tools read are sent to Anthropic, or to Amazon Bedrock when you use a Bedrock key.
- Tenant packs now carry assignment filters under `assignment-filters/`. Restore and Compare handle them like other objects, and filters are restored before the policies and apps that use them. When a restore brings back assignments, any filter on them is pointed at the matching filter in the target tenant.
- **Policy sets** can be created, changed and deleted from **Manage > Policy sets**, which now lists them. **New** takes a name, description, scope tags and items picked from the tenant's apps, app configuration policies, app protection policies, device configuration profiles, device compliance policies, device limit restrictions, Windows Autopilot deployment profiles, enrollment status pages and Settings catalog policies. Apps carry an intent. The inspector edits the name, description and items, and the Assignments tab assigns the set to included and excluded groups. Select several sets to delete them together. **Import JSON** creates a set from an Axis pack file or a Graph export.
- Tenant packs now carry policy sets under `policy-sets/`, with their items and assignments. Restore runs them after everything else and matches each item to the object of the same type and name in the target tenant. A set whose items can't all be found isn't restored, and the error names the missing ones.
## [0.1.12] - 2026-12-07

### Added

- **Get Started > Remote Help** sets up Remote Help in one run. It turns Remote Help on for the tenant, and sets whether unenrolled devices are allowed and whether chat is turned off. It adds the Remote Help app for Windows from the Enterprise App Catalog, with the catalog's own install commands and detection rule. If the tenant already has the app, it isn't added again. A new app can be assigned as required to a group. Helpers can be given an existing Remote Help role, such as Help Desk Operator, or a new custom role with the Remote Help permissions. Before anything is written, a review lists each Graph call and its body. If a call fails, the review stays open with Graph's error, and **Retry** continues from that call. The page warns when no subscription in the tenant has the Remote Help service plan.
- **Defender for Office** policies can be created, changed and deleted from Axis: anti-phishing, anti-spam (inbound and outbound), anti-malware, Safe Links, Safe Attachments, quarantine policies and the Tenant Allow/Block List. Global settings can be changed, DKIM can be set up for a domain and its keys rotated, and preset policies can be turned on or off and pointed at other users, groups and domains.
- Defender for Office policies are laid out like the Defender portal, following Microsoft Learn: the portal's names, its wording for each choice, and its order. A setting that depends on another, such as a quarantine policy or a redirect address, appears only once that setting calls for it. Settings and choices the portal doesn't offer are kept under **PowerShell only**. Under each name is its Exchange PowerShell parameter, which links to Microsoft Learn. Before anything is sent, a review lists the exact Exchange Online PowerShell calls in order.
- Choosing who a Defender for Office policy applies to works like assignments: each user, group or domain is included or excluded. Users and groups are found by name as you type. Groups are the tenant's mail-enabled groups with assigned membership: Microsoft 365, distribution and mail-enabled security groups. Domains come from the tenant's verified domains, with a filter, **Select all** and **Select all filtered**.
- Users to protect from impersonation, in anti-phishing policies, are found by name and saved with their display name, which Exchange requires. Someone outside the directory is typed as `Display name;email`.
- Defender for Office list settings show their current entries one per row, with Remove. That covers users and domains to protect, trusted senders and domains, allowed and blocked senders, and file types. Type or paste entries to add them, or use Edit as text to change many at once.
- Quarantine policies are laid out as in the Defender portal, when editing and when creating one. Recipient message access is Limited access, or Set specific access (Advanced) with a release action preference and additional actions. Quarantine notification is Enable, then whether to include messages from blocked sender addresses.
- Built-in quarantine policies no longer share one id, which made them open each other's details.
- Defender for Office values are checked against Microsoft Learn's syntax before anything is sent: email addresses, domains, users to protect, language and country codes, file types, X-header text and length limits. Choices Learn doesn't list for a setting aren't offered, and settings Learn marks as deprecated or for internal Microsoft use are left out. If Exchange refuses a save, the review stays open with the reason. When Exchange gives only an exception type, its full response is shown with it.
- **New** starts a Defender for Office policy blank, from Microsoft's Standard or Strict values, or as a copy of an existing policy. **Import JSON** creates policies from Axis exports, one object or an exported list. Lists turn policies on or off and delete them in bulk.
- Policy Packs carry Defender for Office policies in a `defender-for-office` folder. Tenant export and client container snapshots write them, compare shows which differ, and apply creates missing ones and updates settings. Updating from a pack changes settings only: who a policy applies to, its priority and whether it's on stay as the tenant has them.
- **Purview** policies can be created, changed and deleted from Axis: DLP policies with their rules, sensitivity labels (labels, label groups and sublabels), label policies, adaptive scopes and DSPM collection policies. Insider risk policies can be copied, imported and deleted. Their settings are shown read-only, because Microsoft Learn doesn't document the insider risk cmdlets.
- Purview has a page for each: DLP policies, Sensitivity labels, Label policies, Retention labels, Adaptive scopes, Insider risk policies and DSPM collection policies. Policies that DSPM for AI created are marked.
- Purview settings are grouped as in the portal, with settings not yet in use under **More**. Under each name is its Security & Compliance PowerShell parameter, which links to Microsoft Learn; parameters Learn doesn't describe are marked. Before anything is sent, a review lists the exact PowerShell calls in order. Warnings the service returns are shown after a save, and if it refuses one, the review stays open with its response.
- DLP rules are edited inside their policy: add or remove rules, turn several on or off at once, and set conditions, exceptions, actions, notifications and alerts. Sensitive information types are picked by name, with instance counts and confidence. Grouped conditions and advanced rules are edited as JSON.
- **New** starts a Purview object blank or as a copy of an existing one. New DLP policies start in test mode. A sensitivity label can be a label, a label group, or a sublabel in a group. **Import JSON** creates objects from Axis exports, and renames ones whose names are taken. Lists turn DLP, insider risk and collection policies on or off and delete objects in bulk.
- Policy Packs carry Purview objects in a `purview` folder. Applying a pack creates adaptive scopes first, then label groups before their sublabels, and labels before the policies that publish them. For Purview, updating from a pack also aligns locations and DLP rules.

### Changed

- Defender for Office and Purview changes are listed in Write activity by cmdlet. They can't be undone from Axis.
- Retention policies and retention label policies aren't written from Axis. Microsoft now requires a search-only PowerShell session for them, which only its own PowerShell module can open.
- Applying a kit or pack changes, restoring a snapshot and Undo are blocked in Read-only mode.
## [0.1.11] - 2026-11-20

### Added

- **Conditional Access › Viewer** maps every policy as a lane of gates (users, apps, network, device and client, risk) leading to its outcome, with a plain-English sentence for each policy and a "How to interpret" tip. Trace a sign-in to see which gates pass, where each policy stops, and what the matching policies add up to: blocks, the grants that must all pass, and session controls.
- The Viewer traces a sign-in two ways: a what-if run through Microsoft's evaluator, with searchable user and app pickers that show names instead of ids, or a real sign-in picked from the sign-in logs. A logged sign-in can be re-run as a what-if.
- **Conditional Access › New / import** creates policies in bulk. Build one with the **Policy builder** form (users, groups and roles, target apps or user actions, conditions, grant and session controls), import JSON exported from Axis, the Entra portal or Graph, or start from Microsoft's templates. Drafts can be edited in the builder or as JSON, checked for duplicate names and ids that must exist in the tenant, and created together or one at a time.
- New Conditional Access policies are created Report-only unless you choose otherwise. The builder has an **Exclude me** button and warns when you aren't excluded, and templates exclude the signed-in admin as the portal does.
- **Groups › Import / export** exports groups with their dynamic user and device rules as raw Graph JSON or CSV, and imports JSON or CSV to create many groups at once. Drafts show the group type, rule and processing state (On or Paused), and flag duplicate names, missing rules, and rules that don't match the group type. CSV and JSON templates can be downloaded from the page.

### Changed

- Adding settings to a Settings Catalog policy uses the setting picker: tick several settings and add them in one go, each with its default value. Escape closes the picker.
- Sign-in in Admin mode requests one more permission, `Policy.ReadWrite.ConditionalAccess`, to create Conditional Access policies. Each tenant is asked to consent again, and the app registration manifest Axis generates includes it.
## [0.1.10] - 2026-11-17

### Added

- **Users** sits beside Groups in Intune, and Entra has a **Directory** section with Users and Groups. Search across every column, filter by type, account state, source, and department, and pick one or more licences in the licence filter.
- **Dynamic rules** under Tools builds a dynamic group from a user or a device. Pick one, tick the attributes, licences, and features to match, and choose whether all or any must match. The rule can be edited before the group is created.
- Licences and features show the names Microsoft uses in the admin portals, such as "Microsoft Intune", instead of their codes. Axis downloads Microsoft's licensing name list once per session and shows the codes if the download fails.
- Update rings have a **Device status** tab with the devices each ring reaches and their state.
- A **Debug tools** setting under Settings › Troubleshooting shows raw settings, template references, and raw template payloads. They are hidden by default.

### Changed

- The Intune, Entra, Purview, and Defender overviews have a new layout: headline numbers, a list of items that need attention, and share bars.
- Switching modules returns to the page you last had open in that module.
- The inspector no longer shows platform chips, the duplicate banner, or the metadata grid at the top. Empty Settings tabs are hidden.
## [0.1.9] - 2026-11-16

### Added

- **Defender** sits in the sidebar as its own module. It shows Secure Score, Defender for Endpoint device inventory, and endpoint security policies. Secure Score lists only scored controls, so its totals match the portal. Endpoint security policies show whether Intune or Defender security settings management delivers them.
- Defender reviews Exchange Online Protection and Defender for Office 365 policies: anti-phishing, anti-spam, anti-malware, Safe Links, Safe Attachments, preset policies, quarantine, the tenant allow/block list, and DKIM. Axis only reads them. This needs your own app registration with the Office 365 Exchange Online delegated permission `Exchange.Manage` and admin consent.
- Scope tags can be added to or removed from one or many Intune objects from the bulk bar, the row menu, and the inspector header. Each object keeps its other tags, and Default stays when no tag is left.
- Entra reviews **User registration** (MFA registration) and the **Authentication methods** policy.
- Entra lists **Role assignments** (active and eligible), **PIM role settings**, **Custom roles**, **Authentication strengths**, **Conditional Access templates** with the policies made from each, **Tenant settings**, and **App credentials**. App credentials lists every client secret and certificate on app registrations and the SAML signing certificates on enterprise apps, with their expiry. Without Entra ID P2, eligible role assignments are not shown.
- Intune has a **Tenant admin** area: Roles with their assignments, Connectors, Assignment filters, Device categories, Notification templates, Company Portal branding, and Terms and conditions.
- **App configuration** lists app configuration policies for managed devices and managed apps.
- Endpoint security **Assignment failures** shows device error, conflict, and success counts for each policy, failures first.
- Windows Update **Deployment status** shows the feature, quality, and driver update alerts, with the number of devices reporting errors.

### Changed

- Sign-in requests two more read permissions: `SecurityEvents.Read.All` and `ThreatHunting.Read.All`. Each tenant is asked to consent again, and the app registration manifest Axis generates includes them.
- Purview sensitivity labels come from Security & Compliance, so every label and label group is listed, not only those published to the signed-in account. Parent and child labels show as a tree.
- The interface has a new look: graphite neutrals with one accent colour in both themes, and IBM Plex type.
- Module tabs (Intune, Entra, Purview, Defender) sit in the title bar. One sidebar shows the active module, with Settings at its foot. The sidebar can be hidden.
- Policies and Apps list each family or app type once. Platform chips in the page header narrow the list. Entries for one platform only carry a platform tag. Enrollment keeps its per-platform sections.
- The inspector appears only when an item is selected. Drag its edge to resize it, double-click the edge to reset, or expand it to full width.
- Review tables wrap long values, scroll with the header fixed, and open the inspector only for a selected row.

### Fixed

- Defender device inventory checks for a Defender for Endpoint licence before it runs the hunting query.
## [0.1.8] - 2026-10-15

### Added

- **Entra** and **Purview** sit in the sidebar as their own modules, beside the Intune areas. Their pages are read-only reviews of what Microsoft Graph returns.
- A **Conditional Access overview** shows policy counts by state and review checks: all-users policies with no exclusions, whether legacy authentication is blocked, references that no longer resolve, the retiring approved client app grant, and named locations no policy uses. Each check lists the policies it found, and each one opens in the inspector.
- **User coverage** on the Conditional Access overview counts the enabled accounts each policy reaches after nested groups, role holders, and exclusions. It also lists the accounts that no enabled policy, or no enabled MFA policy, covers. App and condition scoping is not factored in.
- Conditional Access policies and named locations name the users, groups, roles, apps, and locations they reference. The inspector lays a policy out as Assignments, Conditions, and Access controls.
- Purview lists sensitivity labels and retention labels with their settings. Sensitivity labels are the ones published to the signed-in account. DLP, label policies, and retention policies are not available through Microsoft Graph.
- The environment report has Entra and Purview chapters. Entra opens with the Conditional Access overview, including user coverage, and each policy card states the users in scope. Entra user coverage can be switched off for a faster report.
- **Write activity** records every Graph write Axis makes on this device, with the object's state before and after. A write can be undone while the object still matches what Axis wrote.
- Bulk edits, and assignment changes that remove, rewrite, or broaden targets, open a review before anything is saved.
- **What if** takes a device or user, resolves the groups it belongs to, and shows which tenant objects would apply.
- Windows Update rings and feature update profiles can be created and edited. Ring pause and uninstall actions preview what will change first.
- **Autopilot enrolment script** generates a Windows Autopilot enrolment script for a device: hardware hash collection, online registration or CSV export, group tag, and optional Entra group membership.
- **Groups** lists every Entra group with how it gets its members, and creates groups.
- Title bar search finds devices, policies, apps, scripts, Autopilot devices and profiles, Windows Update, and app protection policies. `type:` narrows the results.
- **Tenant health** on the Overview grades the certificates, tokens, and connectors Intune depends on. Expiry within 30 days, or no sync for 7 days, is flagged.
- The Settings Catalog setting picker shows where a setting is already used: which policies set it, to what value, and who they are assigned to.
- **Settings**, opened from the gear beside your name, holds the theme, update checks, and write state tracking.
- When Microsoft Graph throttles Axis, the title bar shows that requests are being retried.

### Changed

- Sign-in requests four more read permissions: `InformationProtectionPolicy.Read`, `RecordsManagement.Read.All`, `RoleManagement.Read.Directory`, and `Application.Read.All`. Each tenant is asked to consent again, and an admin must grant them where admin consent is required. The app registration manifest Axis generates includes them.
- Sign-in opens the system browser and returns to `http://localhost`. Device-code sign-in is gone. Microsoft Graph and a customer app registration both still work, and the refresh token stays in Credential Manager.
- The sign-in screen lists each app that already has a saved credential, grouped by tenant. Each group is named with the organization and its default domain. A tenant can keep a read-only registration and a read-and-write registration side by side. Sign out keeps the saved credentials.
- Swapping context on an app registration switches to the other saved registration for that tenant. If that registration is not saved, Axis says so and offers Microsoft Graph sign-in or a new registration for the other access mode. Microsoft Graph still requests the new scopes.
- Environment report setup is a short sequence: who the report is for, which chapters, platforms, and areas to include, then generate. An area is either everything in that area or a list you choose.
- An Apps section in the environment report draws the dependency and supersedence graph for the apps in that section. Each app card lists what it requires, which apps it is a dependency for, and any supersedence. Markdown includes the same lines and a Mermaid diagram. Those labels include the app version.
- The dependency viewer shows each app's version on the graph node and in the relationship lines.
- A live tenant app can supersede another Win32 app, or be superseded by one. Uninstall previous turns the link into a replace. Update leaves the older app in place.
- A new local catalog app gets two PowerShell detection scripts. `detection.ps1` checks the uninstall registry for the app name and a version greater than or equal to the catalog version. `detection-name.ps1` checks the name only. Copying a version updates `$version` in `detection.ps1`.
- Checked local catalog versions can be deleted. Axis removes those package folders, removes an empty vendor or application folder left behind, and drops dependency links that pointed at them. Intune is left unchanged.
- A new client container is created as a subfolder named for that client. Snapshots and local applications are stored in that subfolder. The folder you pick stays the parent.
- The local app catalog lists the Global Folder and the open tenant catalog together. New tenant app and New global app sit on those panes. Copies and deletes stay in the catalog the application belongs to.
- Get Started is a nav heading for wizards and starter kits. The Autopilot wizard lives there. It creates the deployment profile, the group assignment, and, for Hybrid, the domain join profile. The Intune Connector for Active Directory stays an advisory to finish on a server.
- Get Started includes a Readiness check for automatic enrollment, CNAME validation, and device platform restrictions. A user check tests the Some groups for automatic enrollment, the device limit that applies, and an Intune license. Results are summary cards, group chips, and short tables.
- Get Started assigns include and exclude groups the same way other objects do. A new dynamic device group can still take an optional Order ID, and the membership rule then also requires `[OrderID]:` to match that value.
- Autopilot profile create checks the name before calling Graph. Intune rejects characters such as a hyphen with an empty DeviceEnrollmentFE 400. Invalid profile names and device name templates are marked on the field.
- Get Started creates an Enrollment Status Page and assigns the same include and exclude groups as the Autopilot deployment profile.

### Fixed

- Contents links in an environment report preview stay inside the document. Following one no longer replaces the preview or leaves the report page.
- The Enrollment Status Page list loads without a type filter. Graph rewrites that filter into an enum literal the Intune onboarding service rejects.
- A readiness user check counts enrolled devices by user principal name. Filtering managed devices by user id is rejected by Intune.
- A readiness user check fails when a device platform restriction that applies to that user blocks MDM enrollment. A higher-priority block wins over the default allow.
- A readiness user check opens with a result: whether that user can enroll, and which checks decided it.
- Creating an Enrollment Status Page keeps block device setup retry off. The portal create that succeeds uses that value, and turning it on is rejected by the onboarding service.
- Enrollment Status Page assignment keeps include groups. Exclude groups are left off that assignment.
- An Enrollment Status Page can block on all assigned apps or on apps you select. The app list uses the Intune portal filter, and Win32 apps show their display version.
- Hybrid Autopilot deployment profiles leave out the device name template and Self-deploying mode. The computer name is set on the domain join profile, and the deployment mode stays user-driven.
- The Hybrid domain join profile asks for a computer name prefix. The rest of the 15-character name is random, matching the Intune portal.
## [0.1.7] - 2026-10-02

### Added

- **Local catalog** for Win32 packages, arranged as vendor / application / version. Create an app with type-ahead from existing vendors and names, edit the Intune package config, and preview the description as Markdown.
- Catalog status is a faint wash: amber when only the source is present, green when the package is ready, and red when required Intune fields are missing. Empty controls in that section are marked the same way.
- Upload a `.intunewin` to a new app, replace content on a match, or overwrite the app. A dependency chain uploads from the end and can be marked so Intune installs each dependency first.
- **Tasks** in the title bar shows upload progress from any page. A dependency chain is one job, with a percent for the whole chain and for each package.
- Tenant **Apps** lists by platform and type, with a Win32 editor (identity, install and uninstall, requirements, detection) and Store / WinGet create and edit, including icons.
- **Dependencies** on a tenant app: add or remove a Win32 dependency, choose whether Intune installs it automatically, and open a graph of the chain. Names include the app version. Deleting a linked app states which dependency or supersedence link will be removed and clears it first.
- Autopilot deployment profiles list **Assigned devices**, with search, filters, and bulk group tag.
- Compare & restore can also write the snapshot’s assignments back onto accepted objects.

### Changed

- App settings stay on Overview. Dependencies is a pane with the other app settings, and apps no longer have a separate Settings tab.
- **Policy Packs** and **Local catalog** live under Library. Windows Store opens the Store app list. Upload progress is the title-bar Tasks control.
- On/off choices use the pill toggle, including automatic update checks and remediation assignment options. Assignment filters are omitted for objects that do not support them.

### Fixed

- Uploading a chain where A depends on B and B depends on C marks both links. The deeper link is written first, and the reverse copy of a link is not written back.
- WinGet apps stay on the Store list. They no longer appear in the Win32 tenant list.
- The delete confirmation names the dependency in the correct direction: the app being deleted is a dependency for the app that requires it.
## [0.1.6] - 2026-09-24

### Added

- **Enrollment** navigation and Windows enrolment work: platform restrictions and device limits (create, edit, assignments), plus Autopilot **Devices** (search/filters, bulk group tag, delete, Sync with 10-minute cooldown) and **Deployment profiles** (structured Overview, create/edit with locked join/mode/device type, Language (Region) search).
- **Packs & kits** workspace to open local packs, manage kits, and apply kit selections.
- **Client containers / workspaces**: scoped client work with snapshots, restore, and pack diff against a snapshot.
- Sign-in modes that support **read-only** Graph scopes alongside write sessions.
- Endpoint Security: Graph template **Create** picker by blade family, **Profile** column on lists, and clearer defaults in settings editors.
- Workspace **Write activity** (Intune audit timeline) and a selectable platform-first **Environment report** (HTML + Markdown), including broader enrollment coverage.
- Templates / Baselines: bulk **Import to Intune**, **Combine and merge** for Settings Catalog exports, collapsible pack panels, and native **Add local folder**.

### Changed

- **Baselines** keep built-in ASD hard baselines; local/GitHub packs live under **Templates**.
- Settings Catalog and Endpoint Security editors: boolean toggles, monospace editors for large/XML payloads, and inspector drafts that survive tab switches (leave prompts when discarding).
- Overview recent activity uses the Intune audit log.
- Linux-oriented release/dev packaging support.

### Fixed

- Endpoint Security Create no longer lists duplicate Graph template versions; required choice dependents are sent correctly on save.
- Double-click to re-edit values on template-backed Endpoint Security policies.
- Templates/Baselines inspect and scroll layout fixes for pack panels and local folder add.
## [0.1.5] - 2026-09-02

### Added

- Custom packs from a local folder or GitHub repo. Layout is platform-first (`windows/` in the public template for now) with policies, scripts, compliance, Endpoint Security, Windows Update, and Autopilot under each OS.
- Pack `baselines/` JSON that **selects** pack files (`includes`) instead of duplicating policies. Device compare expands catalog paths from that list.
- Two Windows samples in the pack template from [OpenIntuneBaseline](https://github.com/SkipToTheEndpoint/OpenIntuneBaseline) (BitLocker catalog policy and Auto Timezone script; GPL-3.0).
- Public pack template at [jbiskit/axis-pack-template](https://github.com/jbiskit/axis-pack-template).
- Tenant pack export from **Baselines → Export tenant pack** (Save As a folder): writes Settings Catalog, scripts, compliance, Endpoint Security, Group Policy, Windows Update, and Autopilot into the pack folder layout, plus baseline JSON that selects those files for later import and device compare.
- Save As on inspector Export (Graph JSON to a file), and bulk export of checked list rows (one Save As JSON, or a folder of JSON files).
- Settings Catalog **Import** from the tenant list: Open one or more JSON files, edit names (default is the file name), and apply one assignment list to every created policy.
- Remove a setting from an existing freeform Settings Catalog policy (Intune still requires at least one setting).
- Scripts, remediations, and compliance scripts **Import** from `.ps1` / `.sh` / JSON (including pack `@axis-pack` headers). Detect/remediate pairs from a tenant pack export are merged.
- Script inspector Basics and Settings match Intune remediations: name, description, publisher, logged-on credentials, signature check, and 64-bit PowerShell (version is read-only). Create uses the same labels.

### Changed

- Newly added Settings Catalog settings are staged with a green row until Save to Graph.
- Policy, script, and device list headers stay pinned while the table or card list scrolls. Inspector titles, Save, and tabs stay pinned the same way.
- Double-click a Settings Catalog value to edit it in that same column. Several values can be changed, then saved together.
- Settings Catalog descriptions stay collapsed in the editor and expand only when you click them.
- Script Basics and Settings use a labeled two-column form instead of a loose field cluster.
- GitHub packs that point at a repo root honor `axis-pack.json` and list each platform folder as its own category. Device compare can use catalog files or a baseline selection. Built-in ASD E8 still uses its explicit Blueprint path.
- The GitHub repository is [jbiskit/Axis](https://github.com/jbiskit/Axis) (formerly `policy-axis`). In-app update checks use that name.
- Inspector, bulk, and tenant pack exports omit Graph assignments.

### Fixed

- Catalog search in a policy inspector no longer clones the full local index on every keystroke, and live Graph search stops after a small page of hits instead of paging the whole catalog.
- Policy inspector Add setting search imports its result row component, so finishing a query no longer shows “SettingSearchHit is not defined”.
- Settings Catalog import no longer loops while loading assignment filters, so group search works and Import does not crash the window.
- After import, Axis no longer opens the new policy and refreshes the list at the same time, which could leave Refresh stuck and crash the window.
## [0.1.4] - 2026-08-30

### Added

- Create classic device compliance policies from the Device compliance list (platform, starter settings, and actions for noncompliance).
- A structured compliance settings editor: portal labels and info bubbles, collapsible groups, parent/child lock (password, passcode, firewall, threat level), and Intune character-set labels for password complexity.
- Device status on a compliance policy: overview counts, per-device and per-user state, and a per-setting breakdown that uses Intune’s Generate report cached report (same as the portal).
- Bulk delete from the selection bar, and a delete control on the open inspector.
- Refresh all from a page or list header (right-click), plus refresh of the active inspector tab.

### Changed

- Open in Intune for classic compliance policies opens the live policy overview blade (platform and policy type included).
- Setting names prefer official Microsoft copy: Graph definitions when present, Intune portal resources when Graph has values but no labels, and inferred titles only as a last resort.

### Fixed

- The Assigned column, Assigned filter, and inspector overview for compliance policies now follow Graph assignments. Classic `deviceCompliancePolicy` has no `isAssigned` property.
- Opening a compliance policy no longer fails on actions for noncompliance. Graph does not support GET `scheduledActionsForRule`; Axis loads them with `$expand` on the policy.
- Expanded compliance settings can be scrolled when they grow past the inspector.
- Right-click delete on policies and scripts works again. Closing or deleting an object also closes its document tab.
- Inspector tab refresh no longer starts a tab drag from a right-click.
## [0.1.3] - 2026-08-29

### Added

- Metadata editing for names and descriptions on supported Graph objects.
- A duplication pane for changing names, descriptions, and assignment choices.
- Managed baseline imports into new Settings Catalog policies.

### Changed

- Script, compliance-script, and remediation tabs now persist independently.
- Policy navigation cards were removed from the overview in favor of sidebar navigation.
- Baseline sources reload automatically after configuration changes.

### Fixed

- Baseline source identifier and private-token matching.
- Group Policy duplication, including definition values.
- Assignment draft update loops and duplicated-object refresh behavior.
