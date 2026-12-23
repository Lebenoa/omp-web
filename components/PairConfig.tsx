"use client";

import { useCallback, useEffect, useState } from "react";
import { useI18n } from "@/hooks/useI18n";

interface PairDevice {
  token: string;
  deviceName: string;
  pairedAt: string;
  expiresAt: string;
}

interface PairingInfo {
  code: string;
  url: string;
  qrDataUrl: string | null;
  loopback: boolean;
}

/**
 * Remote-control pairing: shows a QR a phone scans, watches the code go
 * pending, approves or denies from the desktop, and lists paired devices
 * with revocation. The QR encodes the current origin, so it works whenever
 * the desktop was opened over the LAN — loopback origins are flagged.
 */
export function PairConfig() {
  const { t } = useI18n();
  const [pairing, setPairing] = useState<PairingInfo | null>(null);
  const [state, setState] = useState<"idle" | "creating" | "pending" | "done">("idle");
  const [devices, setDevices] = useState<PairDevice[]>([]);
  const [deviceName, setDeviceName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const loadDevices = useCallback(async () => {
    try {
      const res = await fetch("/api/pair/devices");
      const data = await res.json().catch(() => ({})) as { devices?: PairDevice[]; error?: string };
      if (!res.ok || data.error || !data.devices) {
        setError(data.error ?? `HTTP ${res.status}`);
        return;
      }
      setDevices(data.devices);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  useEffect(() => {
    void loadDevices();
  }, [loadDevices]);

  const create = useCallback(async () => {
    setState("creating");
    setError(null);
    setMessage(null);
    setPairing(null);
    try {
      const res = await fetch("/api/pair/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ deviceName }),
      });
      const data = await res.json().catch(() => ({})) as PairingInfo & { error?: string };
      if (!res.ok || data.error || !data.code) {
        setError(data.error ?? `HTTP ${res.status}`);
        setState("idle");
        return;
      }
      setPairing(data);
      setState("pending");
      void loadDevices();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setState("idle");
    }
  }, [deviceName, loadDevices]);

  const decide = useCallback(async (approve: boolean) => {
    if (!pairing) return;
    try {
      const res = await fetch("/api/pair/decide", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: pairing.code, approve }),
      });
      const data = await res.json().catch(() => ({})) as { error?: string };
      if (!res.ok || data.error) {
        setError(data.error ?? `HTTP ${res.status}`);
        return;
      }
      setState("done");
      setMessage(approve ? t("pair.approved") : t("pair.denied"));
      void loadDevices();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [pairing, loadDevices, t]);

  const revoke = useCallback(async (token: string) => {
    try {
      const res = await fetch(`/api/pair/devices?token=${encodeURIComponent(token)}`, { method: "DELETE" });
      const data = await res.json().catch(() => ({})) as { error?: string };
      if (!res.ok || data.error) {
        setError(data.error ?? `HTTP ${res.status}`);
        return;
      }
      setDevices((previous) => previous.filter((device) => device.token !== token));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16, maxWidth: 620, padding: "4px 2px" }}>
      <div style={{ fontSize: 12, color: "var(--text-muted)", lineHeight: 1.6 }}>
        {t("pair.description")}
      </div>

      {error && <div style={{ fontSize: 12, color: "var(--danger)", background: "var(--bg-subtle)", padding: "8px 10px", borderRadius: 6 }}>{error}</div>}
      {message && <div style={{ fontSize: 12, color: "var(--success)", background: "var(--bg-subtle)", padding: "8px 10px", borderRadius: 6 }}>{message}</div>}

      {state !== "pending" && state !== "done" && (
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <input
            value={deviceName}
            onChange={(e) => setDeviceName(e.target.value)}
            placeholder={t("pair.deviceName")}
            style={{ padding: "7px 10px", borderRadius: 6, border: "1px solid var(--border)", background: "var(--bg)", color: "var(--text)", fontSize: 12, flex: 1, minWidth: 0 }}
          />
          <button
            onClick={() => void create()}
            disabled={state === "creating"}
            style={{ padding: "7px 16px", borderRadius: 6, border: "none", background: "var(--accent)", color: "#fff", cursor: state === "creating" ? "default" : "pointer", fontSize: 12 }}
          >
            {state === "creating" ? "…" : t("pair.showQr")}
          </button>
        </div>
      )}

      {state === "pending" && pairing && (
        <div style={{ display: "flex", gap: 16, alignItems: "flex-start", background: "var(--bg-subtle)", borderRadius: 10, padding: 16 }}>
          <div style={{ flexShrink: 0, display: "flex", flexDirection: "column", alignItems: "center", gap: 8 }}>
            {pairing.qrDataUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={pairing.qrDataUrl} alt={t("pair.qrAlt")} width={200} height={200} style={{ borderRadius: 8, background: "#fff", padding: 8, imageRendering: "pixelated" }} />
            ) : (
              <div style={{ width: 200, height: 200, border: "1px dashed var(--border)", borderRadius: 8, display: "flex", alignItems: "center", justifyContent: "center", color: "var(--text-dim)", fontSize: 11 }}>{t("pair.noQr")}</div>
            )}
            <code style={{ fontSize: 18, letterSpacing: "0.18em", fontFamily: "var(--font-mono)", color: "var(--text)" }}>{pairing.code}</code>
          </div>
          <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 8 }}>
            {pairing.loopback && (
              <div style={{ fontSize: 12, color: "var(--warning)", lineHeight: 1.5 }}>
                {t("pair.loopbackWarning")}
              </div>
            )}
            <div style={{ fontSize: 12, color: "var(--text-muted)", lineHeight: 1.5 }}>{t("pair.pendingHint")}</div>
            <div style={{ display: "flex", gap: 8 }}>
              <button
                onClick={() => void decide(true)}
                style={{ padding: "7px 18px", borderRadius: 6, border: "none", background: "var(--accent)", color: "#fff", cursor: "pointer", fontSize: 12 }}
              >
                {t("pair.approve")}
              </button>
              <button
                onClick={() => void decide(false)}
                style={{ padding: "7px 18px", borderRadius: 6, border: "1px solid var(--border)", background: "var(--bg)", color: "var(--danger)", cursor: "pointer", fontSize: 12 }}
              >
                {t("pair.denyAction")}
              </button>
            </div>
          </div>
        </div>
      )}

      {state === "done" && (
        <button
          onClick={() => { setState("idle"); setPairing(null); setMessage(null); }}
          style={{ alignSelf: "flex-start", padding: "7px 16px", borderRadius: 6, border: "1px solid var(--border)", background: "var(--bg)", color: "var(--text-muted)", cursor: "pointer", fontSize: 12 }}
        >
          {t("pair.pairAnother")}
        </button>
      )}

      {devices.length > 0 && (
        <div style={{ display: "flex", flexDirection: "column", gap: 6, borderTop: "1px solid var(--border)", paddingTop: 12 }}>
          <div style={{ fontSize: 12, fontWeight: 600, color: "var(--text-muted)" }}>{t("pair.devices")}</div>
          {devices.map((device) => (
            <div key={device.token} style={{ display: "flex", alignItems: "center", gap: 10, padding: "7px 10px", borderRadius: 6, background: "var(--bg-subtle)" }}>
              <span style={{ fontSize: 12, color: "var(--text)", flexShrink: 0 }}>{device.deviceName}</span>
              <span style={{ fontSize: 10, color: "var(--text-dim)", fontFamily: "var(--font-mono)" }}>{device.token}</span>
              <span style={{ flex: 1, fontSize: 10, color: "var(--text-dim)", minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {new Date(device.pairedAt).toLocaleString()}
              </span>
              <button
                onClick={() => void revoke(device.token)}
                style={{ padding: "2px 10px", borderRadius: 4, border: "1px solid var(--border)", background: "var(--bg)", color: "var(--danger)", cursor: "pointer", fontSize: 10, flexShrink: 0 }}
              >
                {t("pair.revoke")}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}