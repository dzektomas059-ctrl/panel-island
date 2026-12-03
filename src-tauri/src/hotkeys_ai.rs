pub fn save_keyring_secret(scope: &str, api_key: &str) -> Result<(), String> {
    let entry = keyring::Entry::new("IslandDesktop", scope).map_err(|e| e.to_string())?;
    entry.set_password(api_key).map_err(|e| e.to_string())
}

pub fn load_keyring_secret(scope: &str) -> Option<String> {
    let entry = keyring::Entry::new("IslandDesktop", scope).ok()?;
    entry.get_password().ok()
}

pub fn delete_keyring_secret(scope: &str) -> Result<(), String> {
    let entry = keyring::Entry::new("IslandDesktop", scope).map_err(|e| e.to_string())?;
    let _ = entry.delete_credential();
    Ok(())
}

pub fn launch_windows_target(target: &str) -> Result<(), String> {
    #[cfg(windows)]
    {
        std::process::Command::new("cmd")
            .args(["/C", "start", "", target])
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(not(windows))]
    let _ = target;
    Ok(())
}
