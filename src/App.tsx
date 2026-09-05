import { useEffect, useState } from "react";

import {
  isSystemStatusDto,
  SYSTEM_ENDPOINT,
  type SystemStatusDto,
} from "@hustcateam/protocol";

type ConnectionState =
  | { readonly kind: "loading" }
  | { readonly kind: "ready"; readonly status: SystemStatusDto }
  | { readonly kind: "error"; readonly message: string };

async function loadSystemStatus(signal: AbortSignal): Promise<SystemStatusDto> {
  const response = await fetch(SYSTEM_ENDPOINT, { signal });
  if (!response.ok) throw new Error(`authority responded with HTTP ${response.status}`);
  const payload: unknown = await response.json();
  if (!isSystemStatusDto(payload)) throw new Error("authority protocol mismatch");
  return payload;
}

export function App() {
  const [connection, setConnection] = useState<ConnectionState>({ kind: "loading" });
  const desktop = window.tourankiDesktop;

  useEffect(() => {
    const controller = new AbortController();
    void loadSystemStatus(controller.signal)
      .then((status) => setConnection({ kind: "ready", status }))
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        const message = error instanceof Error ? error.message : "unknown connection error";
        setConnection({ kind: "error", message });
      });
    return () => controller.abort();
  }, []);

  return (
    <main className="shell">
      <header className="hero">
        <p className="eyebrow">幻想郷闘乱記 · CLEAN-ROOM RECONSTRUCTION</p>
        <h1>同一张牌桌，<br />浏览器与桌面端共用。</h1>
        <p className="lede">
          这是架构薄原型，不是可玩版本。完整秘密状态只留在权威后端，客户端只接收玩家可见投影。
        </p>
      </header>

      <section className="status-grid" aria-label="Architecture prototype status">
        <article className="status-card">
          <span className="status-label">客户端</span>
          <strong>{desktop ? "Electron 桌面壳" : "标准浏览器"}</strong>
          <small>{desktop ? `${desktop.platform} · Electron ${desktop.electronVersion}` : "Web runtime"}</small>
        </article>

        <article className={`status-card ${connection.kind}`}>
          <span className="status-label">权威后端</span>
          <strong>
            {connection.kind === "loading" && "正在握手"}
            {connection.kind === "ready" && "连接正常"}
            {connection.kind === "error" && "连接失败"}
          </strong>
          <small>
            {connection.kind === "ready" && `Protocol v${connection.status.protocolVersion} · 服务端持有秘密`}
            {connection.kind === "loading" && "GET /api/system"}
            {connection.kind === "error" && connection.message}
          </small>
        </article>

        <article className="status-card">
          <span className="status-label">数据边界</span>
          <strong>三层显式选择</strong>
          <small>历史事实 ≠ 高置信重建 ≠ 可玩补全</small>
        </article>
      </section>

      <footer>
        <span className="pulse" aria-hidden="true" />
        ARCH-001 · shared UI handshake
      </footer>
    </main>
  );
}
