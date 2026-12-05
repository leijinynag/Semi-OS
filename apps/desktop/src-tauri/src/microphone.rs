use super::CLIENT_WINDOW;

#[cfg(target_os = "macos")]
mod macos {
    use objc2::{msg_send, runtime::AnyClass};
    use objc2_foundation::NSString;

    #[link(name = "AVFoundation", kind = "framework")]
    unsafe extern "C" {}

    pub(super) fn status() -> &'static str {
        let Some(class) = AnyClass::get(c"AVCaptureDevice") else {
            return "unavailable";
        };
        let media = NSString::from_str("soun");
        let status: isize = unsafe { msg_send![class, authorizationStatusForMediaType: &*media] };
        match status {
            0 => "not_determined",
            1 => "restricted",
            2 => "denied",
            3 => "granted",
            _ => "unavailable",
        }
    }

    pub(super) fn request() -> &'static str {
        if status() == "not_determined" {
            if let Some(class) = AnyClass::get(c"AVCaptureDevice") {
                let media = NSString::from_str("soun");
                let (sender, receiver) = std::sync::mpsc::channel();
                let handler = block2::RcBlock::new(move |_: objc2::runtime::Bool| {
                    let _ = sender.send(());
                });
                unsafe {
                    let _: () = msg_send![class, requestAccessForMediaType: &*media, completionHandler: &*handler];
                }
                let _ = receiver.recv_timeout(std::time::Duration::from_secs(120));
            }
        }
        status()
    }
}

#[tauri::command]
pub fn get_microphone_permission(window: tauri::WebviewWindow) -> Result<&'static str, String> {
    if window.label() != CLIENT_WINDOW {
        return Err("仅允许客户端检查麦克风权限".into());
    }
    #[cfg(target_os = "macos")]
    return Ok(macos::status());
    #[cfg(not(target_os = "macos"))]
    Ok("unavailable")
}

#[tauri::command]
pub async fn request_microphone_permission(
    window: tauri::WebviewWindow,
) -> Result<&'static str, String> {
    if window.label() != CLIENT_WINDOW {
        return Err("仅允许客户端请求麦克风权限".into());
    }
    #[cfg(target_os = "macos")]
    return tauri::async_runtime::spawn_blocking(macos::request)
        .await
        .map_err(|_| "无法完成麦克风权限请求".into());
    #[cfg(not(target_os = "macos"))]
    Ok("unavailable")
}

#[tauri::command]
pub fn open_microphone_settings(window: tauri::WebviewWindow) -> Result<(), String> {
    if window.label() != CLIENT_WINDOW {
        return Err("仅允许客户端打开麦克风设置".into());
    }
    #[cfg(target_os = "macos")]
    if std::process::Command::new("/usr/bin/open")
        .arg("x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone")
        .status()
        .is_ok_and(|status| status.success())
    {
        return Ok(());
    }
    Err("无法打开麦克风设置".into())
}
