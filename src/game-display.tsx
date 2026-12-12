import { memo, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { useMuted, useVolume } from "./audio.ts";
import { GLOSSARY } from "./glossary.ts";
import { useGameLanguage } from "./language.ts";
import { useExitMotion } from "./panel-motion.ts";
import { table } from "./store.ts";
import type { ChatLine } from "./types.ts";
import "./game-display.css";

type InstalledMode = "browser" | "standalone" | "fullscreen";
type LandscapeOrientation = ScreenOrientation & { lock?: (orientation: "landscape") => Promise<void> };

const portraitQuery = "(max-width: 959px) and (orientation: portrait)";
const manualRotation = "无法锁定横屏，请手动旋转设备";
const fullscreenFailure = "无法进入全屏，请检查浏览器权限";

function installedMode(): InstalledMode {
  if (window.matchMedia("(display-mode: standalone)").matches
    || (navigator as Navigator & { standalone?: boolean }).standalone === true) return "standalone";
  if (!document.fullscreenElement && window.matchMedia("(display-mode: fullscreen)").matches) return "fullscreen";
  return "browser";
}

const tools = { chat: "公屏聊天", log: "对局记录", rules: "规则", sound: "声音", display: "应用显示", leave: "离席" };
type Tool = keyof typeof tools;

// One continuous hit region includes the triggers and their floating content.
// Briefly crossing a sibling on a diagonal shouldn't switch the open panel.
function useToolPanel(playing: boolean, roomId: string | undefined) {
  const [shown, setActive] = useState<Tool | "closing-chat" | null>(null);
  const closingChat = shown === "closing-chat";
  const active = closingChat ? null : shown;
  const [fading, setFading] = useState(false);
  const tray = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLElement>(null);
  const timer = useRef<number | undefined>(undefined);
  const keyboard = useRef(false);
  const panelId = useId();
  useExitMotion(panel, closingChat, () => setActive(null));

  function stay() {
    window.clearTimeout(timer.current);
    setFading(false);
  }
  function close(restore = false) {
    stay();
    if (restore) tray.current?.querySelector<HTMLButtonElement>('[aria-expanded="true"]')?.focus({preventScroll:true});
    setActive(active === "chat" ? "closing-chat" : null);
  }
  function focusPanel() {
    const target = panel.current;
    if (target) (target.querySelector<HTMLInputElement>("input[data-compose]") ?? target).focus({ preventScroll:true });
  }
  function leave(event: React.PointerEvent) {
    if (event.pointerType !== "mouse" || event.buttons) return;
    stay();
    if (!active || keyboard.current) return;
    setFading(true);
    timer.current = window.setTimeout(() => setActive(null), 190);
  }
  function showDisplay(open: boolean) {
    stay();
    setActive(current => open ? "display" : current === "display" ? null : current);
  }
  useLayoutEffect(() => {
    if (!active) keyboard.current = false;
    else if (keyboard.current) focusPanel();
  }, [active]);
  useEffect(() => {
    setActive(null);
    return () => window.clearTimeout(timer.current);
  }, [playing, roomId]);
  useEffect(() => {
    if (!active) return;
    const guard = new AbortController();
    const options = { signal: guard.signal, capture:true };
    const outside = (event: Event) => {
      if (!tray.current?.contains(event.target as Node)) close();
    };
    document.addEventListener("pointerdown", outside, options);
    document.addEventListener("focusin", outside, options);
    document.addEventListener("keydown", event => {
      if (event.isComposing) return;
      if (event.key === "Escape") {
        event.preventDefault();
        close(!!tray.current?.contains(document.activeElement));
      } else if (tray.current?.contains(event.target as Node)) {
        keyboard.current = true;
        stay();
      }
    }, options);
    return () => guard.abort();
  }, [active]);

  function button(tool: Tool, icon: React.ReactNode, unread = 0) {
    function activate(focus: boolean) {
      stay();
      keyboard.current = focus;
      setActive(tool);
      if (active === tool && focus) focusPanel();
    }
    return <button type="button" className="tool-trigger" aria-label={tools[tool]} aria-haspopup="dialog"
      aria-expanded={active === tool} aria-controls={active === tool ? panelId : undefined}
      aria-description={unread ? `${unread} 条未读消息` : undefined}
      onPointerEnter={event => {
        if (event.pointerType !== "mouse" || event.buttons || (active === "chat" && panel.current?.contains(document.activeElement))) return;
        stay();
        if (tool !== active) timer.current = window.setTimeout(() => activate(false), 100);
      }}
      onClick={event => activate(event.detail === 0 || tool === "chat")}
      onKeyDown={event => { if (event.key === "ArrowDown") { event.preventDefault(); activate(true); } }}>
      <svg viewBox="0 0 24 24" aria-hidden="true">{icon}</svg>
      {unread > 0 && <b className="chat-count" aria-hidden="true">{unread}</b>}
    </button>;
  }
  function popup(children: React.ReactNode) {
    const tool = closingChat ? "chat" : active;
    if (!tool) return null;
    return <section ref={panel} tabIndex={-1} role="dialog" id={panelId} aria-labelledby={`${panelId}-name`}
      className={`tool-panel${fading || closingChat ? " is-leaving" : ""}`} data-tool={tool}
      inert={closingChat} aria-hidden={closingChat || undefined}
      onPointerEnter={stay} onFocus={active === "chat" ? () => { keyboard.current = true; stay(); } : undefined}>
      <header>
        <h2 id={`${panelId}-name`}>{tool === "display" ? "显示与全屏" : tool === "rules" ? "对局规则" : tools[tool]}</h2>
        <button className="tool-close" onClick={() => close(true)}>关闭</button>
      </header>
      <div className="tool-content" key={tool}>{children}</div>
    </section>;
  }
  return { active, closingChat, button, tray, stay, leave, close, popup, showDisplay };
}

type ChatView = { roomId: string; me: string; messages: ChatLine[]; online: boolean };

type ChatFlyout = {
  active: Tool | null;
  closingChat: boolean;
  button: (tool: Tool, icon: React.ReactNode, unread?: number) => React.ReactNode;
  popup: (children: React.ReactNode) => React.ReactNode;
};

const ChatLines = memo(function ChatLines({ messages, me }: Pick<ChatView, "messages" | "me">) {
  if (!messages.length) return <p className="chat-empty">发言仅本房间可见</p>;
  return messages.map(line => <div className="chat-line" data-mine={line.player_id === me || undefined} key={line.id}>
    <bdi translate="no">{line.name}</bdi>
    {line.player_id === me && <small>我</small>}
    <time dateTime={line.sent_at}>{new Date(line.sent_at).toTimeString().slice(0, 5)}</time>
    <p translate="no" dir="auto">{line.text}</p>
  </div>);
});

function ChatTool({ chat, flyout }: { chat: ChatView; flyout: ChatFlyout }) {
  const { roomId, me, messages, online } = chat;
  const open = flyout.active === "chat";
  const stream = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const [read, setRead] = useState(0);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const latest = messages.at(-1);
  const follow = useRef(true);
  let unread = 0;
  for (let i = messages.length - 1; i >= 0 && messages[i]!.id > read; i--) {
    if (messages[i]!.player_id !== me) unread++;
  }
  const text = draft.trim();
  let length = 0;
  for (const _ of text) length++;
  const canSend = online && !!length && length <= 200 && !sending;

  function toBottom() {
    const node = stream.current;
    if (node) node.scrollTop = node.scrollHeight;
    follow.current = true;
    setRead(latest?.id ?? 0);
  }
  useLayoutEffect(() => {
    if (!open) follow.current = true;
    else if (follow.current || latest?.player_id === me) toBottom();
  }, [open, latest, me]);

  function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!canSend) return;
    field.current?.focus({ preventScroll:true });
    setSending(true);
    table.sendChat(roomId, text, reason => {
      setSending(false);
      setError(reason);
      if (!reason) setDraft("");
    });
  }

  return <>
    {flyout.button("chat", <path d="M3 4h18v13h-9l-6 4v-4H3ZM7 9h10m-10 4h6"/>, open ? 0 : unread)}
    {(open || flyout.closingChat) && flyout.popup(<>
      <div className="chat-stream" ref={stream} role="log" aria-label="公屏记录" tabIndex={0}
        onScroll={event => {
          if (!open) return;
          const node = event.currentTarget;
          follow.current = node.scrollHeight - node.clientHeight - node.scrollTop < 12;
          if (follow.current) setRead(latest?.id ?? 0);
        }}>
        <ChatLines messages={messages} me={me} />
      </div>
      {unread > 0 && <button className="chat-catchup" onClick={toBottom}>查看 {unread} 条新消息</button>}
      {error && <p className="chat-error" role="alert">{error}</p>}
      <form className="chat-compose" onSubmit={submit}>
        <input ref={field} type="text" data-compose aria-label="公屏消息" placeholder={online ? "向本房间发言" : "正在重连…"}
          enterKeyHint="send" autoComplete="off" value={draft} readOnly={sending} aria-invalid={length > 200}
          onChange={e => { setDraft(e.target.value); setError(null); }} />
        {length >= 180 && <span>{length}/200</span>}
        <button type="submit" disabled={!canSend}>{sending ? "发送中" : "发送"}</button>
      </form>
    </>)}
  </>;
}

export function GameDisplayControls({ playing, onLeave, leaving, log, chat, onAtlas }: {
  log: React.ReactNode;
  chat: ChatView | null;
  onAtlas: () => void;
  playing: boolean;
  onLeave: () => void;
  leaving: boolean;
}) {
  const [volume, setVolume] = useVolume();
  const [muted, setMuted] = useMuted();
  const { language, setLanguage, languageError } = useGameLanguage();
  const [reduced, setReduced] = useState(() => {
    try { return localStorage.getItem("touranki.reduced") === "1"; }
    catch { return false; }
  });
  const flyout = useToolPanel(playing, chat?.roomId);
  const { active, button, showDisplay: setHelpOpen } = flyout;
  useEffect(() => {
    document.documentElement.toggleAttribute("data-reduced", reduced);
    try { localStorage.setItem("touranki.reduced", reduced ? "1" : "0"); }
    catch { /* The current page still honors the preference. */ }
  }, [reduced]);
  const [fullscreen, setFullscreen] = useState(() => Boolean(document.fullscreenElement));
  const [installed, setInstalled] = useState<InstalledMode>(installedMode);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const mounted = useRef(false);
  const pending = useRef(false);
  const lockedOrientation = useRef<LandscapeOrientation | null>(null);
  const fullscreenSupported = Boolean(document.fullscreenEnabled
    && typeof document.documentElement.requestFullscreen === "function");
  const canToggleFullscreen = fullscreen || (fullscreenSupported && installed !== "fullscreen");

  function unlockOrientation(): boolean {
    const orientation = lockedOrientation.current;
    lockedOrientation.current = null;
    if (!orientation) return true;
    try {
      orientation.unlock();
      return true;
    } catch {
      return false;
    }
  }

  useEffect(() => {
    mounted.current = true;
    const portraitMedia = window.matchMedia(portraitQuery);
    const standaloneMedia = window.matchMedia("(display-mode: standalone)");
    const fullscreenMedia = window.matchMedia("(display-mode: fullscreen)");
    const updatePortrait = () => {
      if (!portraitMedia.matches) setHelpOpen(false);
    };
    const updateInstalled = () => {
      // Firefox can report display-mode before fullscreenElement changes.
      // Preserve the launch mode throughout our native fullscreen transition.
      if (!pending.current && !document.fullscreenElement) setInstalled(installedMode());
    };
    const updateFullscreen = () => {
      const active = Boolean(document.fullscreenElement);
      setFullscreen(active);
      if (!active && !unlockOrientation()) {
        setMessage(`已退出全屏，但系统未能解除横屏锁定。${manualRotation}`);
        setHelpOpen(true);
      }
      updateInstalled();
    };
    const fullscreenError = () => {
      setFullscreen(Boolean(document.fullscreenElement));
      setMessage(fullscreenFailure);
      setHelpOpen(true);
    };
    portraitMedia.addEventListener("change", updatePortrait);
    standaloneMedia.addEventListener("change", updateInstalled);
    fullscreenMedia.addEventListener("change", updateInstalled);
    document.addEventListener("fullscreenchange", updateFullscreen);
    document.addEventListener("fullscreenerror", fullscreenError);
    window.addEventListener("pageshow", updateInstalled);
    return () => {
      mounted.current = false;
      portraitMedia.removeEventListener("change", updatePortrait);
      standaloneMedia.removeEventListener("change", updateInstalled);
      fullscreenMedia.removeEventListener("change", updateInstalled);
      document.removeEventListener("fullscreenchange", updateFullscreen);
      document.removeEventListener("fullscreenerror", fullscreenError);
      window.removeEventListener("pageshow", updateInstalled);
      unlockOrientation();
    };
  }, []);

  async function toggleFullscreen(landscape = false) {
    if (pending.current) return;
    if (!document.fullscreenElement && !fullscreenSupported) {
      setMessage("当前浏览器不支持网页全屏");
      setHelpOpen(true);
      return;
    }
    pending.current = true;
    setBusy(true);
    setMessage("");
    const exiting = Boolean(document.fullscreenElement) && !landscape;
    try {
      if (exiting) {
        await document.exitFullscreen();
        if (mounted.current) setFullscreen(Boolean(document.fullscreenElement));
        if (!unlockOrientation() && mounted.current) {
          setMessage(`已退出全屏，但系统未能解除横屏锁定。${manualRotation}`);
          setHelpOpen(true);
        }
        return;
      }

      // Keep this call in the button gesture; never request fullscreen from an effect.
      if (!document.fullscreenElement) await document.documentElement.requestFullscreen({ navigationUI: "hide" });
      if (!mounted.current || document.fullscreenElement !== document.documentElement) return;
      setFullscreen(true);
      if (!landscape) {
        setHelpOpen(false);
        return;
      }
      if (!window.matchMedia(portraitQuery).matches) setHelpOpen(false);
      const orientation = screen.orientation as LandscapeOrientation | undefined;
      if (typeof orientation?.lock !== "function") {
        setMessage(manualRotation);
        setHelpOpen(true);
        return;
      }
      lockedOrientation.current = orientation;
      try {
        await orientation.lock("landscape");
        if (!mounted.current || !document.fullscreenElement) {
          // Exiting fullscreen can race the asynchronous orientation request.
          orientation.unlock();
          lockedOrientation.current = null;
        }
      } catch {
        if (lockedOrientation.current === orientation) lockedOrientation.current = null;
        if (mounted.current && document.fullscreenElement) {
          setMessage(manualRotation);
          setHelpOpen(true);
        }
      }
    } catch {
      if (mounted.current) {
        setFullscreen(Boolean(document.fullscreenElement));
        setMessage(exiting ? "未能退出全屏。请使用浏览器或系统的退出全屏操作（如 Esc 或返回手势）重试。" : fullscreenFailure);
        setHelpOpen(true);
      }
    } finally {
      pending.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  const modeLabel = fullscreen ? "当前为网页全屏" : installed === "fullscreen"
    ? "当前为应用全屏显示" : installed === "standalone" ? "当前为独立应用显示" : "当前为浏览器标签页";
  const fullscreenLabel = fullscreen ? "退出全屏" : "进入全屏";
  const atlas = <button type="button" className="atlas-entry" aria-label="卡牌图鉴" aria-haspopup="dialog"
    onClick={() => { flyout.close(playing); onAtlas(); }}>
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 5-3 1 4 14m2-17H7v17m3-16h11v17H10ZM15.5 8l3 4.5-3 4.5-3-4.5Z" /></svg>
    <span>卡牌图鉴</span>
  </button>;

  return (
    <div className="game-tools game-display-controls" ref={flyout.tray}
      onPointerEnter={flyout.stay} onPointerLeave={flyout.leave}>
      {!playing && atlas}
      {chat && <ChatTool key={chat.roomId} chat={chat} flyout={flyout} />}
      {log && button("log", <path d="M5 3h15v18H5zM2 7h5m-5 5h5m-5 5h5m3-9h7m-7 4h7m-7 4h5"/>)}
      {button("rules", <path d="M12 6Q7 3 2 5v15q5-2 10 1 5-3 10-1V5q-5-2-10 1v15M5 9l4 1m-4 3 4 1m6-4 4-1m-4 5 4-1"/>)}
      {button("sound", <><path d="M3 9h4l5-5v16l-5-5H3z"/><path d={muted || !volume ? "M16 9l6 6m-6 0 6-6" : "M16 8q4 4 0 8m3-11q7 7 0 14"}/></>)}
      {button("display", <><path d="m10 2 4 0 .8 2.4 2.1.9 2.3-1 2.4 3.4-1.7 2.1.2 2.5 2 1.6-1.5 3.8-2.5-.1-1.9 1.6-.2 2.3-4 .5-1.1-2-2.4-.7-2.3 1.1-2.6-3.2 1.2-2.2-.6-2.6L2 11.3l.8-4 2.5-.3L7 5.1l.1-1.6Z"/><circle cx="12" cy="12" r="3.7"/></>)}
      {playing && button("leave", <path d="M11 3H4v18h7m-1-9h12m-5-5 5 5-5 5"/>)}
      {active && active !== "chat" && flyout.popup(<>
          {active === "log" && log}
          {active === "rules" && <>
            {playing && atlas}
            <dl className="play-rules">
              <dt>身份</dt><dd>查看自己的角色与胜利条件。公开后，其他玩家也能看到你的角色。</dd>
              <dt>公开</dt><dd>妖梦仅在当前伤害为 4、5、6、8、9 点时可主动公开。蕾米莉亚当前伤害达到 9 点即可主动公开，受「Servant flier」伤害的当回合也可公开。两人装备冈格尼尔均可无视伤害限制。</dd>
              <dt>移动</dt><dd>掷骰合计 7 可自选场所。连线两端属于同一区域。</dd>
              <dt>场所</dt><dd>抵达后可执行场所行动。命莲寺牌可留在手中，或拖到桌心打出、拖给指定玩家。</dd>
              <dt>宣言</dt><dd>{GLOSSARY.kleinji}</dd>
              <dt>弃牌</dt><dd>神社牌未生效时，查看原因后点「弃牌」。点牌堆下方的「弃」可查看公开弃牌。</dd>
              <dt>攻击</dt><dd>选择标出的目标，待回应后结算伤害。受伤达到体力上限时退场。</dd>
              <dt>胜负</dt><dd>有野次马达标时，仅达标的野次马获胜，可多人同胜。否则由自机或 BOSS 一方获胜。永琳跟随右邻，换边后跟随左邻。若其他野次马获胜，永琳只能跟随其中的胜者同胜。</dd>
            </dl>
            <p className="tool-note">东方 Project 二次创作 · 原作 上海爱丽丝幻乐团<br/>音效 Kenney · CC0</p>
          </>}
          {active === "sound" && <>
            <label>音量<input type="range" aria-label="音量" min="0" max="1" step=".05" value={volume} onChange={e => setVolume(e.target.valueAsNumber)} />
              <b>{Math.round(volume * 100)}%</b></label>
            <label>静音<input type="checkbox" checked={muted} onChange={e => setMuted(e.target.checked)} /></label>
          </>}
          {active === "leave" && <div className="tool-actions">
            <button onClick={() => flyout.close(true)}>留在牌桌</button>
            <button className="tool-confirm" disabled={leaving} onClick={onLeave}>确认离席</button>
          </div>}
          {active === "display" && <>
            <label>游戏文字
              <select translate="no" value={language} onChange={e => setLanguage(e.target.value)}>
                <option lang="zh-Hans" value="zh-Hans">简体中文</option>
                <option lang="zh-Hant" value="zh-Hant">繁體中文</option>
              </select>
            </label>
            {languageError && <p role="alert">繁体字库加载失败，请刷新后重试。</p>}
            <label>减少动态<input type="checkbox" checked={reduced} onChange={e => setReduced(e.target.checked)} /></label>
            {message && <p role="status">{message}</p>}
            <div className="tool-actions">
              {canToggleFullscreen && <button onClick={() => void toggleFullscreen()} disabled={busy}>{fullscreenLabel}</button>}
              {fullscreenSupported && <button onClick={() => void toggleFullscreen(true)} disabled={busy}>横屏全屏</button>}
            </div>
            <p className="tool-note">{modeLabel}{!fullscreenSupported && !fullscreen && "，不支持网页全屏"}</p>
            {installed === "browser" && <p className="tool-note">浏览器菜单选择「安装应用」，或在 Safari 分享菜单选择「添加到主屏幕」。</p>}
          </>}
      </>)}
    </div>
  );
}
