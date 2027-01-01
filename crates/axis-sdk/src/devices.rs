use chrono::Utc;

use crate::graph::{GraphClient, GraphError};
use crate::types::{
    ManagedDeviceList, ManagedDeviceSummary, MANAGED_DEVICE_LIST_MAX, MANAGED_DEVICE_LIST_PAGE_SIZE,
};

const DEVICE_SELECT: &str = "id,deviceName,userPrincipalName,operatingSystem,osVersion,complianceState,lastSyncDateTime,managementAgent,model,manufacturer,isEncrypted,azureADDeviceId,managedDeviceOwnerType,enrolledDateTime";

pub async fn fetch_managed_device_list(
    access_token: &str,
) -> Result<ManagedDeviceList, GraphError> {
    fetch_managed_device_list_with_limit(access_token, MANAGED_DEVICE_LIST_MAX).await
}

pub async fn fetch_managed_device_list_with_limit(
    access_token: &str,
    max_devices: usize,
) -> Result<ManagedDeviceList, GraphError> {
    let client = GraphClient::new();
    let path = |size: u32| format!("/deviceManagement/managedDevices?$select={DEVICE_SELECT}&$top={size}");
    let limit = max_devices.saturating_add(1);
    let mut devices = match client
        .fetch_all_pages::<ManagedDeviceSummary>(access_token, &path(MANAGED_DEVICE_LIST_PAGE_SIZE), "beta", limit)
        .await
    {
        // A tenant that rejects the larger page can still use the previous page size.
        Err(error) if error.status() == Some(400) => {
            client.fetch_all_pages(access_token, &path(100), "beta", limit).await?
        }
        result => result?,
    };

    devices.retain(|device| !device.id.is_empty());
    for device in &mut devices {
        if device.device_name.trim().is_empty() {
            device.device_name = "Unnamed device".into();
        }
    }

    let truncated = devices.len() > max_devices;
    if truncated {
        devices.truncate(max_devices);
    }

    devices.sort_by_cached_key(|device| device.device_name.to_lowercase());

    Ok(ManagedDeviceList {
        devices,
        truncated,
        fetched_at: Utc::now().to_rfc3339(),
    })
}
