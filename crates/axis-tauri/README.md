# Axis Desktop (Tauri)

Tauri desktop shell for **Axis**. Graph calls run in Rust (`axis-sdk` crate). Access Axis by running the built binary or `cargo tauri dev` — not a localhost website. Windows is the primary release target; Linux dev builds are supported via `./scripts/dev.sh` (see repo-root README).

## Prerequisites

- **Rust** 1.77.2+ (`rust-version` in `src-tauri/Cargo.toml`) and **cargo** — install via [rustup](https://rustup.rs/) and run `rustup default stable`
- **Node.js** 24.x and **npm** (see repo-root `.nvmrc`)
- **Tauri CLI 2** — `cargo install tauri-cli --version "^2"` (matches `tauri` 2 in this crate)
- **WebView2** — included on Windows 11; on Windows 10 install the [Evergreen WebView2 runtime](https://developer.microsoft.com/microsoft-edge/webview2/)

Full setup (rustup, Tauri CLI, `npm install`): run `./scripts/setup.sh` from the repo root, or see **Setup** in the [repo-root README](../../README.md).

## Project layout

```
Cargo.toml                          # workspace root (repo)
crates/
  axis-sdk/                         # Rust SDK: browser sign-in + Graph
  axis-tauri/
    src-tauri/                      # Tauri backend + tauri.conf.json
    ui/                             # Vite + React + TypeScript frontend
pack-template/                      # Axis pack layout (also published as jbiskit/axis-pack-template)
```

Packs: **Baselines → Manage sources**, or **Export tenant pack** to write this tenant into the pack folders. See the repo-root README **Baseline packs** section.

## Install (UI)

If you have not run `./scripts/setup.sh`, install UI dependencies manually:

```bash
cd crates/axis-tauri/ui
npm install
```

That path is `crates/axis-tauri/ui` relative to the repo root. `cargo tauri` does not substitute for this install.

## Run (development)

Run **`cargo tauri` from this crate folder (`crates\axis-tauri`)**. Do **not** `cd` into `src-tauri`. Do **not** run from the repo root.

```bash
cd crates/axis-tauri
cargo tauri dev
```

On Linux, use `./scripts/dev.sh` from the repo root. The shell includes `tauri-plugin-wayland-nvidia-quirk` for Wayland + NVIDIA; see repo-root README for fallbacks.

`tauri.conf.json` lives under **`src-tauri/`**. Tauri 2 finds it from this folder: it looks for `tauri.conf.json` in the current directory, then in **`src-tauri/`**. You invoke the CLI here; internally it uses `src-tauri` as the Rust app directory.

This will:

1. Run `beforeDevCommand` from `tauri.conf.json`: `npm run dev --prefix ../ui`, which starts the desktop frontend in `crates/axis-tauri/ui`.
2. Compile the Rust workspace (`axis-sdk` + `axis`).
3. Open the Axis desktop window. Vite listens on port 5173 for that WebView during development only.

First run may take several minutes while Cargo downloads and compiles dependencies.

## Build (release)

Same cwd as dev — **`crates\axis-tauri`**, not `src-tauri`:

```powershell
cd crates/axis-tauri
cargo tauri build
```

This produces a **portable executable you run**, not an installer. `tauri.conf.json` has `"bundle": { "active": false }`, so `cargo tauri build` does not emit NSIS/MSI.

This crate is a workspace member of the **repo-root** `Cargo.toml`, so the binary lands under the workspace `target/` directory, **not** `src-tauri/target/`:

`target/release/axis.exe` (repo root)

The desktop window is titled **Axis** (`productName` in `tauri.conf.json`). The Cargo package name — and therefore the `.exe` filename — is `axis`. Run that file directly; do not look for a setup wizard.

**WebView2** is still required on the machine that runs the exe (included on Windows 11; install the [Evergreen WebView2 runtime](https://developer.microsoft.com/microsoft-edge/webview2/) on Windows 10).

`beforeBuildCommand` is `npm run build --prefix ../ui` (UI at `crates/axis-tauri/ui`).

To build Windows installers instead, set `"bundle": { "active": true, "targets": "all" }` in `src-tauri/tauri.conf.json` and run `cargo tauri build` again (artifacts then appear under `target/release/bundle/` at the repo root).

## Updates

Release `axis.exe` checks GitHub Releases for `jbiskit/Axis` on launch (`cargo tauri dev` does not). If a newer tag is published with an `axis.exe` asset, Axis prompts to download, then to quit and relaunch into that file. Sign-in stays in Windows Credential Manager.

Windows x64 builds embed the Ed25519 public key in [update-public-key.txt](src-tauri/update-public-key.txt). Distribute the first trusted build manually. Older installations cannot authenticate that first update.

- GitHub Actions uses the repository secret `AXIS_UPDATE_PRIVATE_KEY` (PKCS#8 PEM) only for the signing step. The variable `AXIS_UPDATE_PUBLIC_KEY` must match the pinned public JWK `x` value. A push to main with subject `release: X.Y.Z` builds, checks, signs and publishes. Manual dispatch builds without signing or publishing.
- Local Windows publishing uses the current user's DPAPI-protected key at `%USERPROFILE%\.axis-release\jbiskit-Axis-ed25519.dpapi`. An explicit `AXIS_UPDATE_KEY_FILE` can point to a protected PEM outside the checkout. Keep a secure recovery copy in the team's secret store. GitHub cannot return the secret and copying the encrypted file alone to another account is insufficient.
- Publish a newer X.Y.Z release with `axis.exe`, `axis.exe.sha256` and `axis.exe.sig`. Both publishing paths call `node scripts/sign-update.mjs X.Y.Z` and refuse mismatched keys. The signature covers the product, Windows x64 target, version and SHA-256 digest. Custom feeds must serve the binary signature at the executable URL with `.sig` appended to its path. Axis rechecks the installed bytes before launch.

| Variable | Purpose |
|----------|---------|
| `AXIS_UPDATER` | `0` disables checks. `1` enables them in debug builds. |
| `AXIS_UPDATE_FEED_URL` | HTTPS JSON feed (`version`, `url` or `platforms.windows-x86_64.url`, optional `notes` / `sha256`) instead of GitHub. |
| `AXIS_UPDATE_GITHUB_REPO` | `owner/repo` if the default repository is wrong. |

The folder that contains `axis.exe` must be writable. Axis cannot overwrite a running `.exe` in place: it stages `axis.exe.new`, swaps on relaunch, and removes `axis.exe.bak` on the next start.

## Portfolio

Axis opens in **Portfolio** (`#/portfolio`), with or without a saved session. **Overview** starts with all registered tenants. If there are none, Axis opens **Tenants** so you can add or import one.

Choose **Open tenant** or **Switch tenant** to search names, tags, domains and accounts. A saved connection opens the customer workspace with its module tabs and sidebar. A connection that needs renewal opens the sign-in wizard.

Use **Back to Portfolio** at the top left of any tenant workspace to return to your last Portfolio tab, filters and tenant selection. **Resume** returns to the last page in the active tenant. Signing out clears the selection and filters.

**Overview** reads inventory with saved connections. Open **All tenants** to search by name, domain, tenant ID or tag. **Only** immediately focuses one tenant. For a group, filter the list, use **Only matches** to exclude other tenants, then choose **Apply**. Choose **Selected** in the filter to check your selection. Escape cancels changes and Ctrl+Enter applies them.

On **Tenants**, open a card to enter its workspace. Use the checkboxes to manage tags or choose a destination for selected tenants. Changing the directory filter clears the checkboxes. The applied scope carries across Portfolio until you change it.

On **Overview**, choose **Needs attention** to narrow the table. Select a device count to see the matching records from that inventory. Select a device to inspect its details or open its tenant workspace. Select a conflict count for the contributing policies, or a connector entry for expiry, sync and read details. **Export scope CSV** includes all tenants in scope.

**Alerts** shows connector, certificate and token problems across the tenants in scope. The sidebar badge counts confirmed failures. Filter by **Broken** to see those failures, **Warnings** for risks such as approaching expiry or stale sync, and **Unverified** for checks Axis could not complete. Unconfigured connectors are excluded. Select a tenant to inspect its checks and refresh just that tenant. **Refresh connectors** on the Alerts page checks the whole scope without reading device inventory.

In **Compare settings**, read the tenants in scope, then search for a setting, value or policy. Use the filters to distinguish variation between customers from multiple values inside one customer. Expand a policy for assignments and a link to the tenant workspace. Check **Assessment** for a comparison against an expected configuration.

### Assessment

Choose **Tenant checks** as the source and select a check such as **Device check-in** to run just that check for the tenants in scope. Leave **All checks** selected and clear filters to **Run all**. Tick requirements or individual rows to run a mixed selection. The button count includes each check for each tenant. Device and policy checks can also show results from an earlier inventory read.

Group checks by **Requirement** or **Tenant**. Select **3 Failed** to expand a group to just those three results. Select the count again to clear it. The group's **Run** button uses the matching rows, narrowed to any ticked rows in that group.

Select an **Observed** value to inspect the evidence within Assessment. For **Blocked & licensed**, the side panel shows the matching users, sign-in names and licences from that collection. Unverified records appear separately.

For device check-in, compliance and encryption, each observed count opens the matching devices from that collection without another Graph request. The seven-day check-in cutoff stays fixed at collection time. Search or select a device to inspect the captured fields. Use **Rerun check** for fresh results for that tenant and check. An explicit run takes precedence over the general inventory until you rerun it or leave Portfolio.

Choose **All records** on an account requirement to review findings, see source warnings, enter seat prices or export records. **Licence optimisation** needs prices to calculate savings. Within the workspace, refreshing account records preserves manual feature choices and reviews for unchanged evidence. Failed reads are excluded from totals. Assessment check marks still belong to a particular collection.

### Evaluate a policy pack

1. In **Policy packs → Define pack**, choose a local Library source or browse to an Axis pack folder. To author a pack, open **Library → Policy Packs** from a tenant workspace.
2. Name the selection and save the policies to evaluate. Axis stores the name, folder and selected keys locally. Changes to source files are picked up on the next evaluation. New policies can be included through **Edit policies**.
3. Choose the tenants in scope, check their connections and select **Evaluate**. The comparison reads live policy settings and excludes Intune assignments. Inspect matched, different, missing and held items. Possible overlaps and incomplete comparisons are held for review.
4. Select a result count to see that tenant’s matching rows. Filter or select rows to export results. To deploy, check missing or different policies and select **Review deployment**. Verify again with Read & Write connections, select the proposed changes and explicitly confirm. Evaluate again after deployment to refresh the comparison.

### Generate report

- **Assessment results** previews the current selection or last run. Choose a check, a built-in assessment or the active profile version and filter by outcome. The preview uses existing results and shows collection times. Turn on **Include matching records and identities** only when recipients should see those details. **Save HTML** creates a printable local report covering the tenants shown.
- **Environment documentation** reads live data and generates a separate as-built document for each selected tenant. Save each document as HTML or Markdown.

Detailed reports, prices and evaluation results are held in memory. Export results you want to keep before leaving Portfolio.

### Global apps and policy explanations

- **Portfolio → App catalogue** uses the Global Folder, even while signed out. Prepare Win32 packages and versions there. Open the target tenant and choose **Library → Local application catalog → Global** for upload.
- Open **Axis settings → AI** from Portfolio or a tenant workspace. Turn on **Enable AI** to use Tenant chat and policy explanations. Manage API keys, AWS profiles, Anthropic CLI sign-in, chat model and effort here. The OS keychain holds saved credentials. Switching chat connections starts a fresh conversation.
- Tenant chat supports Anthropic and Amazon Bedrock. Choose **Use for chat** to switch to another saved connection. Questions and read-only lookup results go to the active chat provider.
- **Explain policy** uses the chat connection by default. To use OpenAI for explanations only, choose **Add key** beside **OpenAI API key**, then **Save and use**. Removing that key returns explanations to the chat connection.
- In a supported policy inspector, **Explain policy** immediately sends filtered settings and anonymous targeting counts from the last loaded policy to the configured provider. It returns a short explanation of purpose, scope and impact. Unsaved changes, chat history and live lookups are excluded. Verify actual targeting and enforcement separately.

## App and policy status in a tenant

Open an app in **Manage**. The app list shows the installed, failed and pending device counts when Intune has a summary. **Overview** also shows devices where the app is not installed or not applicable. Select **Failed** to open the matching reports, including the user, version, error and last report time. Switch to **Users** for the per-user breakdown. Use **Refresh** to request current results from Intune.

Settings Catalog, Endpoint Security configuration policies, administrative templates, classic configurations, update rings and compliance policies show results on **Overview**. Select a result count to filter **Device status**. The **Settings** and **Assignments** tabs still contain the editors. Policies without a deployment report show their available details and targeting.

The lists and Overview use device summaries. Axis reuses app and configuration reports for up to an hour in the signed-in session. **Refresh** requests a new read. The app and configuration detail tables count individual check-ins, which can include multiple users on one device. Axis flags differences between those counts and the device summary. A missing summary or failed read is shown separately from a reported zero.

## Auth

Open **Portfolio → Tenants**. If you're working in a tenant, choose **Back to Portfolio** first.

1. Select **Add tenant** and choose **Discovery**, **Read-only**, or **Read & Write**. Discovery includes mailbox and usage reports. The other modes offer these reports as an option.
2. Choose an app registration or Microsoft Graph. For a new registration, choose **Copy registration script**. Paste it into [Azure Cloud Shell](https://learn.microsoft.com/en-us/azure/cloud-shell/overview) in **PowerShell** in the customer's browser window. Check the displayed account and directory before typing `CREATE`. Review API permissions and grant admin consent in Entra, then enter the application (client) ID in Axis. You can also expand **Set up manually in Entra**.
3. Select **Copy sign-in URL** and paste it into the right browser profile on this computer, or select **Sign in with Microsoft** to open the default browser. Leave Axis open. You can copy the same URL again while waiting. After browser sign-in, review the directory ID, account, application, and access level. Confirm to save the connection. Cancelling before confirmation discards the pending connection in Axis.
4. Choose **Stay in Tenants** to continue working in Portfolio or **Open tenant** to enter the workspace.

Use **Sign in** on a tenant row to choose a saved account, renew it, or add another connection. For the active tenant use **Connections**. **Import saved tenants** adds known directories to Portfolio. Older sign-ins without a directory ID can be verified through **Saved sign-ins → Renew**.

### Edit permissions for a saved tenant

1. In **Portfolio → Tenants**, select **Edit permissions** on the tenant row. If several connections are saved, choose the account and application. Pick an access level and adjust reporting and extra Graph scopes. Discovery has a fixed permission set.
2. Choose **Copy manifest** for the `requiredResourceAccess` block. For a Read-only app registration this includes five additional delegated reads for identity risk, Defender incidents, SharePoint settings, service health and all-service Purview audit searches. Choose **Add to sign-in** to request these when signing in, or **Copy selected only** for just the selected permissions. Merge the block into the Entra manifest, keeping unrelated API entries and permissions. Add any custom scopes flagged by Axis separately.

   Alternatively, select **Continue → Copy update script** and paste it into the customer's Azure Cloud Shell PowerShell session. The script uses the selected permissions, checks the tenant and application IDs and shows the differences against the live registration. Type `UPDATE` to apply them. It preserves other APIs, application roles, and delegated scopes outside the previous Axis request. For the shared Microsoft Graph client, change the scopes requested at sign-in directly.
3. [Review admin consent and existing grants in Entra](https://learn.microsoft.com/en-us/entra/identity-platform/howto-update-permissions). Changing requested permissions does not revoke a prior grant. Sign in again, check the permissions Microsoft returned, then confirm in Axis. Updating the active connection reloads that session.

Both scripts use the existing Cloud Shell account. Axis only copies the script. Cancelling the wizard leaves any changes already made in Entra in place.

### Connection storage and sign-in settings

Each application ID holds one saved connection. Use separate app registrations to keep multiple tenants or access levels side by side. The Microsoft Graph option uses a shared client ID, so it can hold one connection. Removing a tenant from the registry leaves its saved sign-ins intact. Removing a saved sign-in leaves its tenant in Portfolio.

Microsoft sign-in uses the system browser (authorization code + PKCE, reply on `http://localhost`). The public client is Microsoft Graph Command Line Tools (`14d82eec-204b-4c2f-b7e8-296a70dab67e`) or a customer app registration. Entra can return scopes already granted for that client.

| Variable | Purpose |
|----------|---------|
| `AXIS_DEVICE_CODE_CLIENT_ID` | Public client when the sign-in choice is Microsoft Graph. If unset, Graph CLI. |
| `AXIS_AZURE_TENANT_ID` | Limit sign-in to a tenant (default: `organizations`) |

Each app keeps its own **refresh token** in the OS credential store (`com.axis.desktop`, one entry per client ID, using Windows Credential Manager via keyring). **Sign out** leaves those entries in place and returns to **Portfolio → Tenants**. The access token stays in process memory and is refreshed as needed. Overview reads granted scopes from its `scp` claim. LAPS/BitLocker *reveal* uses Read scopes (`DeviceLocalCredential.Read.All`, `BitlockerKey.Read.All`) outside Discovery.

On startup and sign-out, Axis also deletes leftover Credential Manager entries under `dev.policyforge.desktop` and `com.policyforge.desktop`.

## What is live on desktop

Nav items marked **planned** in `ui/src/lib/nav.ts` are not implemented yet. Inventory and overview load from live Graph (or show empty/error) — there is no demo tenant.

| Area | Status |
|------|--------|
| Browser sign-in, token refresh, session restore via keyring | Live |
| Overview (glance: org, devices, inventory families, conflicts, audit) | Live Graph |
| Devices list + detail, remote actions, LAPS / BitLocker | Live |
| Scripts / compliance scripts / remediations | Live (Graph list + inspector; editors limited) |
| Settings Catalog workbench, settings search, ADMX Studio | Live (create/edit coverage varies by surface) |
| Compliance, Endpoint Security, Windows Update, Autopilot / enrollment | Live list + Graph inspector |
| Tenant / store apps, app protection | Live list + inspector |
| Baselines (including ASD Blueprint / E8 GitHub references) | Live |
| Write activity, environment report, local app catalog / IntuneWin packaging | Not in this desktop pass |
