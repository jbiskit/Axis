import type { SessionMode, StoredSignIn } from "../types/glance";
import { assessmentManifestPermissions, reportPermissions } from "./reportPermissions";
import { isAppRegistrationClientId } from "./loginPrefs";

/**
 * Delegated Microsoft Graph permission ids (type Scope).
 * Keep the names in step with `base_scopes` / `write_scopes` in auth.rs.
 * Ids are the delegated column from Microsoft's Graph permissions reference.
 */
const GRAPH_APP_ID = "00000003-0000-0000-c000-000000000000";

const READ_SCOPE_IDS = {
  "User.Read": "e1fe6dd8-ba31-4d61-89e7-88639da4683d",
  "Organization.Read.All": "4908d5b9-3fb2-4b1e-9336-1888b7937185",
  "Device.Read.All": "951183d1-1a61-466f-a6d1-1fde911bfd95",
  "User.Read.All": "a154be20-db9c-4678-8ab7-66f6cc099a59",
  "GroupMember.Read.All": "bc024368-1153-4739-b217-4326f2e966d0",
  "Group.Read.All": "5f8c59db-677d-491f-a6b8-5f174b11ec1d",
  "Policy.Read.All": "572fea84-0151-49b2-9301-11cb16974376",
  "AuditLog.Read.All": "e4c9e354-4dc5-45b8-9e7c-e1393b0b1a20",
  "InformationProtectionPolicy.Read": "4ad84827-5578-4e18-ad7a-86530b12f884",
  "RecordsManagement.Read.All": "07f995eb-fc67-4522-ad66-2b8ca8ea3efd",
  "SecurityEvents.Read.All": "64733abd-851e-478a-bffb-e47a14b18235",
  "ThreatHunting.Read.All": "b152eca8-ea73-4a48-8c98-1a6742673d99",
  "RoleManagement.Read.Directory": "741c54c3-0c1e-44a1-818b-3f97ab4e8c83",
  "Application.Read.All": "c79f8feb-a9db-4090-85f9-90d820caa0eb",
  "DeviceManagementConfiguration.Read.All": "f1493658-876a-4c87-8fa7-edb559b3476a",
  "DeviceManagementApps.Read.All": "4edf5f54-4666-44af-9de9-0144fb4b6e8c",
  "DeviceManagementRBAC.Read.All": "49f0cc30-024c-4dfd-ab3e-82e137ee5431",
  "DeviceManagementServiceConfig.Read.All": "8696daa5-bce5-4b2e-83f9-51b6defc4e1e",
  "DeviceManagementScripts.Read.All": "d32381d8-ee89-4220-9c83-b672aa68d404",
  "DeviceManagementManagedDevices.Read.All": "314874da-47d6-4978-88dc-cf0d37f0bb82",
} as const;

const RECOVERY_SCOPE_IDS = {
  "BitlockerKey.Read.All": "b27a61ec-b99c-4d6a-b126-c4375d08ae30",
  "DeviceLocalCredential.Read.All": "280b3b69-0437-44b1-bc20-3b2fca1ee3e9",
} as const;

const WRITE_SCOPE_IDS = {
  "DeviceManagementConfiguration.ReadWrite.All": "0883f392-0a7a-443d-8c76-16a6d39c7b63",
  "DeviceManagementApps.ReadWrite.All": "7b3f05d5-f68c-4b8d-8c59-a2ecd12f24af",
  "DeviceManagementServiceConfig.ReadWrite.All": "662ed50a-ac44-4eef-ad86-62eed9be2a29",
  "DeviceManagementScripts.ReadWrite.All": "8b9d79d0-ad75-4566-8619-f7500ecfcebe",
  "DeviceManagementManagedDevices.ReadWrite.All": "44642bfe-8385-4adc-8fc6-fe3cb2c375c3",
  "DeviceManagementManagedDevices.PrivilegedOperations.All": "3404d2bf-2b13-457e-a330-c24615765193",
  "DeviceManagementRBAC.ReadWrite.All": "0c5e8a55-87a6-4556-93ab-adc52c4d862d",
  "Group.ReadWrite.All": "4e46008b-f24c-477d-8fff-7bb4ec7aafe0",
  "Policy.ReadWrite.DeviceConfiguration": "40b534c3-9552-4550-901b-23879c90bcf9",
  "Policy.ReadWrite.MobilityManagement": "a8ead177-1889-4546-9387-f25e658e2a79",
  "Policy.ReadWrite.ConditionalAccess": "ad902697-1014-4ef5-81ef-2b4301988e8c",
} as const;

export const AUTOPATCH_SCOPE = {
  read: "WindowsUpdates.Read.All",
  admin: "WindowsUpdates.ReadWrite.All",
};

const AUTOPATCH_IDS = {
  read: "e09fef2d-bf5e-4439-affa-7c48d23bb1c2",
  admin: "11776c0c-6138-4db3-a668-ee621bea2555",
};

type Permission = { name: string; id: string };
type SavedAccess = Pick<StoredSignIn, "mode" | "extraScopes">;

const knownPermissions = Object.entries({
  ...READ_SCOPE_IDS,
  ...RECOVERY_SCOPE_IDS,
  ...WRITE_SCOPE_IDS,
  [AUTOPATCH_SCOPE.read]: AUTOPATCH_IDS.read,
  [AUTOPATCH_SCOPE.admin]: AUTOPATCH_IDS.admin,
  "Reports.Read.All": "02e97553-ed7b-43d0-ab3c-f8bace0d040c",
}).map(([name, id]) => ({ name, id })).concat(reportPermissions.map(({ name, id }) => ({ name, id })));

function requestedPermissions(mode: SessionMode, extras: string[]): Permission[] {
  const updateMode = mode === "admin" ? "admin" : "read";
  const ids: Record<string, string> = {
    ...READ_SCOPE_IDS,
    ...(mode === "discovery" ? {} : RECOVERY_SCOPE_IDS),
    ...(mode === "admin" ? WRITE_SCOPE_IDS : {}),
    [AUTOPATCH_SCOPE[updateMode]]: AUTOPATCH_IDS[updateMode],
  };
  const names = mode === "discovery" ? ["Reports.Read.All"] : extras
    .map(s => s.replace(/^https:\/\/graph\.microsoft\.com\//i, ""))
    .filter(s => s && !/^(openid|profile|offline_access|email|\.default)$/i.test(s));
  const permissions = Object.entries(ids).map(([name, id]) => ({ name, id }));
  for (const name of names) {
    if (permissions.some(scope => scope.name.toLowerCase() === name.toLowerCase())) continue;
    // The script resolves additional delegated scopes from the directory's Graph service principal.
    permissions.push(knownPermissions.find(scope => scope.name.toLowerCase() === name.toLowerCase()) ?? { name, id: "" });
  }
  return permissions;
}

export function permissionChanges(previous: SavedAccess | undefined, mode: SessionMode, extras: string[]) {
  const before = previous ? requestedPermissions(previous.mode, previous.extraScopes) : [];
  const requested = requestedPermissions(mode, extras);
  const difference = (left: Permission[], right: Permission[]) => left.filter(a =>
    !right.some(b => a.name.toLowerCase() === b.name.toLowerCase()));
  return { requested, added: difference(requested, before), removed: difference(before, requested) };
}

/** Manifest defaults must not expand the saved sign-in request or the registration script. */
export function requiredResourceAccessJson(
  mode: SessionMode, usageReports = false, extras: string[] = [], includeAssessmentReads = true,
): string {
  const names = [...extras];
  if (usageReports) names.push("Reports.Read.All");
  if (mode === "read" && includeAssessmentReads) names.push(...assessmentManifestPermissions.map(p => p.name));
  const scopes = requestedPermissions(mode, names);
  const value = JSON.stringify([{
    resourceAppId: GRAPH_APP_ID,
    resourceAccess: scopes.filter(scope => scope.id).map(({ id }) => ({ id, type: "Scope" })),
  }], null, "\t");
  return `"requiredResourceAccess": ${value}`;
}

/** Paste as one block in Azure Cloud Shell (PowerShell). Axis never runs this script. */
export function registrationScript(mode: SessionMode, extras: string[], tenantId?: string, existing?: StoredSignIn): string {
  const expectedTenant = existing?.tenantId ?? tenantId ?? "";
  if (existing && (!expectedTenant || existing.graphCommandLine || !isAppRegistrationClientId(existing.clientId))) {
    throw new Error("Choose a verified tenant app registration to update.");
  }
  if (expectedTenant && !isAppRegistrationClientId(expectedTenant)) throw new Error("Check the selected tenant ID.");
  const { requested, removed } = permissionChanges(existing, mode, extras);
  const scopes = [
    ...requested.map(scope => ({ ...scope, isRemoval: false })),
    ...removed.map(scope => ({ ...scope, isRemoval: true })),
  ];
  // Only allow permission names and checked directory/application IDs in the generated script.
  if (scopes.some(s => !/^[a-z][a-z0-9._-]*$/i.test(s.name))) {
    throw new Error("Check extra scopes. Use Microsoft Graph permission names separated by commas or spaces.");
  }
  const label = { discovery: "Discovery", read: "Read Only", admin: "Read and Write" }[mode];
  const config = {
    expectedTenant,
    clientId: existing?.clientId ?? "",
    displayName: "Axis - " + label,
    graphId: GRAPH_APP_ID,
    scopes,
  };
  return `& {
    # Paste in Azure Cloud Shell (PowerShell). Uses this window's existing Azure context.
    $ErrorActionPreference = 'Stop'
    $settings = @'
${JSON.stringify(config).replaceAll("},{", "},\n{")}
'@ | ConvertFrom-Json -AsHashtable
    $context = Get-AzContext
    $tenant = [string]$context.Tenant.Id
    if (!$tenant) { throw 'Open PowerShell in Azure Cloud Shell in the target tenant.' }
    if ($settings.expectedTenant -and $settings.expectedTenant -ne $tenant) {
        throw "Wrong directory. Expected $($settings.expectedTenant), connected to $tenant."
    }
    Write-Host "Account  $($context.Account.Id)"
    Write-Host "Tenant   $tenant"

    function Invoke-AxisRegistrationGraph([string]$Path, [string]$Method = 'GET', [hashtable]$Body) {
        if ((Get-AzContext).Tenant.Id -ne $tenant) { throw 'Azure directory changed. Run the script again.' }
        $options = @{ Uri = "https://graph.microsoft.com/v1.0/$Path"; Method = $Method }
        if ($Body) { $options.Payload = ConvertTo-Json -InputObject $Body -Depth 12 -Compress }
        $result = Invoke-AzRestMethod @options
        if ([int]$result.StatusCode -lt 200 -or [int]$result.StatusCode -ge 300) {
            throw "Microsoft Graph returned $($result.StatusCode) $($result.Content)"
        }
        if ($result.Content) { $result.Content | ConvertFrom-Json -AsHashtable }
    }

    $requested = @{}
    $removed = @{}
    $graph = $null
    foreach ($scope in $settings.scopes) {
        $id = $scope.id
        if (!$id) {
            if (!$graph) {
                $graph = Invoke-AxisRegistrationGraph ("servicePrincipals(appId='$($settings.graphId)')" + '?$select=oauth2PermissionScopes')
            }
            $definition = $graph.oauth2PermissionScopes | Where-Object { $_.value -eq $scope.name }
            if (!$definition.id -or (!$scope.isRemoval -and !$definition.isEnabled)) {
                throw "Check Microsoft Graph delegated permission $($scope.name)."
            }
            $id = $definition.id
        }
        if ($scope.isRemoval) { $removed[$id] = $scope.name } else { $requested[$id] = $scope.name }
    }
    if (!$requested.Count) { throw 'The selected Axis access level has no requested permissions.' }
${existing ? updateRegistration : createRegistration}
}`;
}

const createRegistration = `    Write-Host "App      $($settings.displayName)"
    $filter = [uri]::EscapeDataString("displayName eq '$($settings.displayName)'")
    $matchesByName = Invoke-AxisRegistrationGraph ('applications?$select=appId&$filter=' + $filter)
    if ($matchesByName.value.Count -gt 0) {
        Write-Warning 'A registration with this name already exists. Verify it in Entra. No changes made.'
        foreach ($item in $matchesByName.value) { Write-Host "Existing client ID  $($item.appId)" }
        return
    }
    $access = @($requested.Keys | ForEach-Object { @{ id = $_; type = 'Scope' } })
    $app = @{
        displayName = $settings.displayName
        signInAudience = 'AzureADMyOrg'
        isFallbackPublicClient = $true
        publicClient = @{ redirectUris = @('http://localhost') }
        requiredResourceAccess = @(@{ resourceAppId = $settings.graphId; resourceAccess = $access })
    }
    Write-Host "Delegated Graph permissions  $($requested.Values -join ', ')"
    if ((Read-Host 'Type CREATE to register this app in the directory above') -ne 'CREATE') { return }
    $created = Invoke-AxisRegistrationGraph 'applications' 'POST' $app
    if (!$created.appId) { throw 'No application ID returned. Check App registrations before retrying.' }
    Write-Host "Application (client) ID  $($created.appId)"
    try {
        $null = Invoke-AxisRegistrationGraph 'servicePrincipals' 'POST' @{ appId = $created.appId }
    } catch {
        Write-Warning "The app was created. Check Enterprise applications for $($created.appId) before continuing."
        throw
    }
    Write-Host 'Review API permissions and grant admin consent in Entra. Paste the client ID below into Axis.'
    $created.appId`;

const updateRegistration = `    $path = "applications(appId='$($settings.clientId)')" + '?$select=id,appId,displayName,requiredResourceAccess'
    $app = Invoke-AxisRegistrationGraph $path
    if (!$app.id -or $app.appId -ne $settings.clientId -or !$app.ContainsKey('requiredResourceAccess')) {
        throw 'Cannot verify the selected application and its permissions in this directory.'
    }
    Write-Host "App      $($app.displayName)  $($app.appId)"
    $original = ConvertTo-Json -InputObject $app.requiredResourceAccess -Depth 12 -Compress
    $otherApis = @($app.requiredResourceAccess | Where-Object { $_.resourceAppId -ne $settings.graphId })
    $graphApis = @($app.requiredResourceAccess | Where-Object { $_.resourceAppId -eq $settings.graphId })
    $keep = @()
    $present = @{}
    $changes = @()
    foreach ($api in $graphApis) {
        foreach ($entry in $api.resourceAccess) {
            if ($entry.type -eq 'Scope') {
                $present[$entry.id] = $true
                if ($removed.ContainsKey($entry.id) -and !$requested.ContainsKey($entry.id)) {
                    $changes += "Remove  $($removed[$entry.id])"
                    continue
                }
            }
            $keep += $entry
        }
    }
    foreach ($id in $requested.Keys) {
        if (!$present.ContainsKey($id)) {
            $keep += @{ id = $id; type = 'Scope' }
            $changes += "Add     $($requested[$id])"
        }
    }
    if ($changes.Count -eq 0) {
        Write-Host 'Requested Graph permissions are already configured. Review consent in Entra and sign in again in Axis.'
        return
    }
    $changes | ForEach-Object { Write-Host $_ }
    Write-Host 'Only requested permissions change. Review existing grants separately in Entra.'
    if ((Read-Host 'Type UPDATE to apply these changes to this application') -ne 'UPDATE') { return }
    $latest = Invoke-AxisRegistrationGraph $path
    $current = ConvertTo-Json -InputObject $latest.requiredResourceAccess -Depth 12 -Compress
    if ($latest.id -ne $app.id -or $current -ne $original) {
        throw 'The application changed during review. Run the script again to see the new differences.'
    }
    $body = @{ requiredResourceAccess = $otherApis + @(@{ resourceAppId = $settings.graphId; resourceAccess = $keep }) }
    $null = Invoke-AxisRegistrationGraph "applications/$($app.id)" 'PATCH' $body
    Write-Host 'Registration updated. Review grants and admin consent in Entra, then sign in again in Axis.'`;
