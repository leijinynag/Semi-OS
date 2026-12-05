import { invoke, isTauri } from "@tauri-apps/api/core";
import { useEffect, useState } from "react";

const labels = {
  granted: "已授权",
  denied: "未授权",
  not_determined: "未决定",
  restricted: "受限",
  unavailable: "不可用",
};
type Permission = keyof typeof labels;

export function MicrophonePermission() {
  const native = isTauri();
  const [permission, setPermission] = useState<Permission>();
  const [requesting, setRequesting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!native) return;
    let active = true;
    const refresh = () => {
      void invoke<Permission>("get_microphone_permission")
        .then((status) => {
          if (active) setPermission(status);
        })
        .catch(() => {
          if (active) setError("无法检查麦克风权限");
        });
    };
    refresh();
    window.addEventListener("focus", refresh);
    return () => {
      active = false;
      window.removeEventListener("focus", refresh);
    };
  }, [native]);

  async function request() {
    setRequesting(true);
    setError("");
    try {
      setPermission(await invoke<Permission>("request_microphone_permission"));
    } catch {
      setError("无法请求麦克风权限");
    } finally {
      setRequesting(false);
    }
  }

  if (!native) return null;
  return (
    <fieldset className="voice-settings">
      <legend>麦克风</legend>
      <span>{permission ? labels[permission] : error ? "未知" : "检查中"}</span>
      {permission === "not_determined" && (
        <button type="button" disabled={requesting} onClick={() => void request()}>
          {requesting ? "请求中" : "请求授权"}
        </button>
      )}
      {(permission === "denied" || permission === "restricted") && (
        <button
          type="button"
          onClick={() =>
            void invoke("open_microphone_settings").catch(() => setError("无法打开系统设置"))
          }
        >
          系统设置
        </button>
      )}
      {error && <small role="alert">{error}</small>}
    </fieldset>
  );
}
