import { useEffect, useRef, useState } from "react";
import type {
  DemoCard,
  DemoCommand,
  DemoTeam,
  DemoView,
} from "@hustcateam/protocol";
import { Landscape, Portrait } from "./art.tsx";

const CARDS: Record<
  DemoCard,
  { name: string; mark: string; description: string; color: string }
> = {
  heal: {
    name: "春息",
    mark: "花",
    description: "为自己回复 3 点体力",
    color: "green",
  },
  strike: {
    name: "灵击",
    mark: "刃",
    description: "对任意对手造成 2 点伤害",
    color: "red",
  },
  insight: {
    name: "窥月",
    mark: "月",
    description: "秘密查看一人的阵营",
    color: "violet",
  },
};
const teamName = (team: DemoTeam | null) =>
  team === "dawn" ? "守曦" : team === "dusk" ? "逐夜" : "身份未明";
const phaseName = {
  movement: "掷骰与移动",
  location_action: "地点补给",
  attack: "术牌与交锋",
};

export function App() {
  const [view, setView] = useState<DemoView | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState<DemoCard | null>(null);
  const [showRules, setShowRules] = useState(false);
  const [confirmRestart, setConfirmRestart] = useState(false);
  const [online, setOnline] = useState(navigator.onLine);
  const [reachable, setReachable] = useState(false);
  const [dismissedResult, setDismissedResult] = useState(false);
  const locked = useRef(false);
  const modalRef = useRef<HTMLElement>(null);
  const modalOpen =
    showRules || confirmRestart || Boolean(view?.outcome && !dismissedResult);
  useEffect(() => {
    if (!modalOpen) return;
    const previous = document.activeElement as HTMLElement | null;
    const trap = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setShowRules(false);
        setConfirmRestart(false);
        setDismissedResult(true);
        return;
      }
      if (event.key !== "Tab") return;
      const buttons = Array.from(
        modalRef.current?.querySelectorAll<HTMLButtonElement>(
          "button:not(:disabled)",
        ) ?? [],
      );
      const first = buttons[0],
        last = buttons.at(-1);
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    };
    document.addEventListener("keydown", trap);
    return () => {
      document.removeEventListener("keydown", trap);
      previous?.focus();
    };
  }, [modalOpen]);

  async function restore(signal?: AbortSignal) {
    try {
      const response = await fetch("/api/demo/session", {
        signal: AbortSignal.any([
          AbortSignal.timeout(10000),
          ...(signal ? [signal] : []),
        ]),
      });
      if (response.status === 404) {
        setView(null);
        setError("");
        setReachable(true);
        setOnline(true);
        return;
      }
      if (!response.ok)
        throw new Error("暂时连接不上牌桌，请确认体验服务正在运行。");
      const data = (await response.json()) as DemoView;
      if (data.demoVersion !== 1)
        throw new Error("体验版本不一致，请刷新页面。");
      setView(data);
      setError("");
      setReachable(true);
      setOnline(true);
    } catch (err) {
      if (!signal?.aborted) setReachable(false);
      if (!signal?.aborted)
        setError(
          err instanceof TypeError ||
            (err instanceof Error && err.name === "TimeoutError")
            ? "连接暂时中断，请恢复对局后重试。"
            : err instanceof Error
              ? err.message
              : "连接失败，请重试。",
        );
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }
  useEffect(() => {
    const controller = new AbortController();
    void restore(controller.signal);
    const onOnline = () => {
      setOnline(true);
      void restore();
    };
    const onOffline = () => setOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      controller.abort();
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);
  // Browsers may omit an online event after booting from the offline shell.
  useEffect(() => {
    if (loading || (reachable && online)) return;
    const timer = window.setInterval(() => {
      void restore();
    }, 5000);
    return () => window.clearInterval(timer);
  }, [loading, reachable, online]);
  async function act(command?: DemoCommand) {
    if (locked.current || !online || !reachable) return;
    locked.current = true;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(
        command ? "/api/demo/command" : "/api/demo/session",
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          signal: AbortSignal.timeout(10000),
          body: JSON.stringify(
            command
              ? {
                  demoVersion: 1,
                  gameId: view!.gameId,
                  revision: view!.revision,
                  command,
                }
              : {},
          ),
        },
      );
      const data = await response.json();
      if (response.status === 409) {
        setView(data.view);
        setError(data.error);
        setSelected(null);
        return;
      }
      if (response.status === 404) setView(null);
      if (!response.ok)
        throw new Error(data.error ?? "操作失败，请恢复对局后重试。");
      if (data.demoVersion !== 1)
        throw new Error("体验版本不一致，请刷新页面。");
      setView(data as DemoView);
      setSelected(null);
      setConfirmRestart(false);
      if (!command) setDismissedResult(false);
    } catch (err) {
      setError(
        err instanceof TypeError ||
          (err instanceof Error && err.name === "TimeoutError")
          ? "连接暂时中断，请恢复对局后重试。"
          : err instanceof Error
            ? err.message
            : "网络中断，请恢复对局。",
      );
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }
  const me = view?.players.find((p) => p.isYou);
  const blocked = busy || !online || !reachable;
  const cardActions =
    view?.actions.filter(
      (a) => a.command.type === "card" && a.command.card === selected,
    ) ?? [];
  const primary = view?.actions.find(
    (a) => a.command.type === "roll" || a.command.type === "supply",
  );
  const end = view?.actions.find((a) => a.command.type === "end");
  const result = view?.outcome;
  function chooseCard(card: DemoCard) {
    setSelected(selected === card ? null : card);
    if (selected !== card && window.innerWidth <= 850)
      document
        .querySelector(".players")
        ?.scrollIntoView({ block: "start", behavior: "instant" });
  }
  return (
    <div className="app">
      <header className="topbar">
        <a className="brand" href="/" aria-label="幻想乡闘乱记主页">
          <span className="brand-mark">幻想</span>
          <span>
            幻想乡闘乱记<small>TOURANKI · PLAYABLE LAB</small>
          </span>
        </a>
        <nav>
          <span className="demo-tag">试玩 · 01</span>
          <button className="quiet" onClick={() => setShowRules(true)}>
            玩法说明 ↗
          </button>
          {view && (
            <button className="quiet" onClick={() => setConfirmRestart(true)}>
              重新开局
            </button>
          )}
        </nav>
      </header>
      {!online && (
        <div className="notice" role="status">
          连接已断开。对局保留在服务端，联网后将自动恢复。
        </div>
      )}
      {error && (
        <div className="notice error" role="alert">
          {error}
          <button disabled={busy} onClick={() => void restore()}>
            恢复对局
          </button>
        </div>
      )}
      {loading ? (
        <main className="loading">
          <span className="moon-loader" />
          正在点亮结界…
        </main>
      ) : !view ? (
        <main className="welcome">
          <div className="welcome-copy">
            <p className="eyebrow">一场藏在月色里的相逢</p>
            <h1>
              雾夜结界<span>你，会相信谁？</span>
            </h1>
            <p className="intro">
              四位旅人，两重身份。
              <br />
              在移动与交锋之间，找到同伴，识破对手。
            </p>
            <div className="welcome-meta">
              <span>01 玩家 + 03 机器人</span>
              <span>约 5–10 分钟</span>
            </div>
            <button
              className="primary start"
              disabled={blocked}
              onClick={() => void act()}
            >
              {busy ? "正在布置牌桌…" : "进入结界"}
              <span>→</span>
            </button>
            <p className="fine">原创简化试玩规则 · 浏览器即可游玩</p>
          </div>
          <div className="welcome-art" aria-hidden="true">
            <div className="great-moon" />
            <div className="orbit orbit-one" />
            <div className="orbit orbit-two" />
            <div className="vertical-poem">雾起时，身份隐于月下。</div>
            <Landscape variant={0} />
            <span className="art-seal">雾夜</span>
          </div>
          <div className="welcome-steps">
            {[
              ["壹", "藏好身份", "两个阵营，各有一位同伴"],
              ["贰", "掷骰远行", "六处地点，三片交锋区域"],
              ["叁", "试探与交锋", "用术牌寻人，以行动破局"],
            ].map(([n, t, d]) => (
              <article key={n}>
                <span>{n}</span>
                <div>
                  <h3>{t}</h3>
                  <p>{d}</p>
                </div>
              </article>
            ))}
          </div>
        </main>
      ) : (
        <main className="game-shell">
          <div className="table-heading">
            <div>
              <p className="eyebrow">雾夜结界 · 四人练习桌</p>
              <h1>月下，局已开。</h1>
            </div>
            <div className="round">
              <span>TURN</span>
              <strong>{String(view.turn).padStart(2, "0")}</strong>
              <small>/ 48</small>
            </div>
            <div className="live-status">
              <i />
              {result ? "对局已结束" : busy ? "正在结算行动…" : "轮到你了"}
            </div>
          </div>
          <div className="game-grid">
            <div className="play-area">
              <section className="players" aria-label="四位旅人">
                {view.players.map((p, i) => {
                  const target = selected
                    ? cardActions.find(
                        (a) =>
                          "targetId" in a.command &&
                          a.command.targetId === p.id,
                      )
                    : view.actions.find(
                        (a) =>
                          a.command.type === "attack" &&
                          a.command.targetId === p.id,
                      );
                  return (
                    <article
                      key={p.id}
                      className={`player ${p.isYou ? "self" : ""} ${!p.alive ? "defeated" : ""} ${target ? "targetable" : ""}`}
                    >
                      <div className="player-top">
                        <span className="seat">
                          {p.isYou ? "YOU" : `BOT 0${i}`}
                        </span>
                        <span className={`faction ${p.team ?? "unknown"}`}>
                          {teamName(p.team)}
                        </span>
                      </div>
                      <div className="player-person">
                        <Portrait index={i} />
                        <div>
                          <h3>{p.name}</h3>
                          <p>
                            {p.alive
                              ? view.locations.find(
                                  (l) => l.id === p.locationId,
                                )?.name
                              : "已退场"}
                          </p>
                        </div>
                      </div>
                      <div className="health-label">
                        <span>体力</span>
                        <strong>
                          {p.hp}
                          <small> / {p.maxHp}</small>
                        </strong>
                      </div>
                      <div
                        className="health"
                        role="meter"
                        aria-label={`${p.name}体力`}
                        aria-valuenow={p.hp}
                        aria-valuemin={0}
                        aria-valuemax={10}
                      >
                        <span style={{ width: `${p.hp * 10}%` }} />
                      </div>
                      <div className="player-bottom">
                        <span>术牌 {p.handCount}</span>
                        {target ? (
                          <button
                            disabled={blocked}
                            onClick={() => void act(target.command)}
                            aria-label={target.label}
                          >
                            {selected ? `使用${CARDS[selected].name}` : "攻击"}{" "}
                            ↗
                          </button>
                        ) : (
                          <span>
                            {p.isYou
                              ? "你的视角"
                              : p.team
                                ? "身份已知"
                                : "身份隐藏"}
                          </span>
                        )}
                      </div>
                    </article>
                  );
                })}
              </section>
              <section className="board" aria-label="六处地点">
                <div className="board-caption">
                  <span>结界地图</span>
                  <small>同色地点共享攻击范围 · 掷出 7 可自由移动</small>
                </div>
                <div className="locations">
                  {view.locations.map((l, i) => {
                    const move = view.actions.find(
                      (a) =>
                        a.command.type === "move" &&
                        a.command.locationId === l.id,
                    );
                    const occupants = view.players.filter(
                      (p) => p.alive && p.locationId === l.id,
                    );
                    return (
                      <button
                        key={l.id}
                        className={`location sector-${l.sector} ${occupants.some((p) => p.isYou) ? "you-here" : ""} ${move ? "can-move" : ""}`}
                        disabled={!move || blocked}
                        onClick={() => move && void act(move.command)}
                        aria-label={move?.label ?? l.name}
                      >
                        <Landscape variant={i} />
                        <div className="location-meta">
                          <span className="sector-dot" />
                          区域 {l.sector + 1}
                          <b>{l.totals}</b>
                        </div>
                        <div className="location-name">
                          <h3>{l.name}</h3>
                          <p>{l.description}</p>
                        </div>
                        <div className="occupants">
                          {occupants.length ? (
                            occupants.map((p) => (
                              <span
                                key={p.id}
                                className={p.isYou ? "you-chip" : ""}
                              >
                                {p.isYou ? "你" : p.name}
                              </span>
                            ))
                          ) : (
                            <span className="empty-place">
                              {move ? "点击前往 →" : "无人停留"}
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>
              <section className="action-bar" aria-label="当前回合操作">
                <div
                  className={`dice ${busy ? "rolling" : ""}`}
                  aria-label={
                    view.lastRoll
                      ? `上次${view.lastRoll.kind === "movement" ? "移动" : "攻击"}骰 ${view.lastRoll.first} 和 ${view.lastRoll.second}`
                      : "尚未掷骰"
                  }
                >
                  <span>{view.lastRoll?.first ?? "·"}</span>
                  <span>{view.lastRoll?.second ?? "·"}</span>
                </div>
                <div className="phase-copy">
                  <small>{result ? "本局落幕" : "你的行动"}</small>
                  <strong>
                    {result ? "月色如初，来日再会。" : phaseName[view.phase]}
                  </strong>
                  <p>
                    {result
                      ? result.reason
                      : view.phase === "movement"
                        ? primary
                          ? "掷出双骰，前往新的地点。"
                          : "掷出 7！请在地图选择发光地点。"
                        : view.phase === "location_action"
                          ? "先领取当前地点的回复或术牌。"
                          : selected
                            ? "点击旅人卡上的按钮，选择施术对象。"
                            : "可先用一张术牌，再攻击同区域的旅人。"}
                  </p>
                </div>
                <div className="phase-buttons">
                  {primary && (
                    <button
                      className="primary"
                      disabled={blocked}
                      onClick={() => void act(primary.command)}
                    >
                      {primary.label} →
                    </button>
                  )}
                  {end && (
                    <button
                      className="secondary"
                      disabled={blocked}
                      onClick={() => void act(end.command)}
                    >
                      结束回合 →
                    </button>
                  )}
                  {result && (
                    <button
                      className="primary"
                      disabled={blocked}
                      onClick={() => void act()}
                    >
                      再来一局 →
                    </button>
                  )}
                </div>
              </section>
              <section className="hand-area" aria-label="我的手牌">
                <div className="hand-title">
                  <h2>
                    你的术牌 <small>{view.hand.length} / 4</small>
                  </h2>
                  <span>仅你可见 · 每回合最多使用 1 张</span>
                  {selected && (
                    <button className="quiet" onClick={() => setSelected(null)}>
                      取消选择
                    </button>
                  )}
                </div>
                <div className="hand">
                  {view.hand.map((card, i) => {
                    const playable = view.actions.some(
                      (a) =>
                        a.command.type === "card" && a.command.card === card,
                    );
                    return (
                      <button
                        key={`${i}-${card}`}
                        className={`spell ${CARDS[card].color} ${selected === card ? "selected" : ""}`}
                        disabled={blocked || !playable}
                        onClick={() => chooseCard(card)}
                        aria-label={`选择${CARDS[card].name}`}
                        aria-pressed={selected === card}
                      >
                        <span className="spell-mark">{CARDS[card].mark}</span>
                        <div>
                          <small>
                            术牌 ·{" "}
                            {card === "insight"
                              ? "情报"
                              : card === "heal"
                                ? "回复"
                                : "伤害"}
                          </small>
                          <h3>{CARDS[card].name}</h3>
                          <p>{CARDS[card].description}</p>
                        </div>
                        <span className="spell-arrow">
                          {selected === card ? "✓" : "↗"}
                        </span>
                      </button>
                    );
                  })}
                  {view.hand.length === 0 && (
                    <p className="empty-hand">
                      行囊暂空。前往森林、湖畔、书阁或山顶补充术牌。
                    </p>
                  )}
                </div>
              </section>
            </div>
            <aside className="sidebar">
              <section className={`objective ${me?.team}`}>
                <p className="eyebrow">你的秘密身份</p>
                <div className="identity">
                  <span>{me?.team === "dawn" ? "曦" : "夜"}</span>
                  <div>
                    <h2>{teamName(me?.team ?? null)}</h2>
                    <small>
                      {me?.team === "dawn"
                        ? "守住晨光，直到雾散。"
                        : "循着月色，穿越长夜。"}
                    </small>
                  </div>
                </div>
                <p>
                  找到另一位同阵营旅人，
                  <br />
                  让对方阵营的两人全部退场。
                </p>
                <div className="tip">
                  <span>提示</span>
                  窥月能识别同伴。普通攻击只命中同区域目标，灵击可以跨区。
                </div>
              </section>
              <section className="chronicle">
                <div className="section-heading">
                  <h2>月下纪事</h2>
                  <span>实时战报</span>
                </div>
                <ol aria-label="对局日志" aria-live="polite">
                  {[...view.log].reverse().map((l) => (
                    <li key={l.id} className={l.private ? "private-log" : ""}>
                      <span className="log-dot" />
                      <p>
                        {l.private && <b>仅你可见 · </b>}
                        {l.text}
                      </p>
                    </li>
                  ))}
                </ol>
              </section>
              <button className="rules-link" onClick={() => setShowRules(true)}>
                初次远行？查看玩法说明 <span>↗</span>
              </button>
            </aside>
          </div>
        </main>
      )}
      <footer className="footer">
        <span>
          TOURANKI <i /> 雾夜结界
        </span>
        <span>项目原创简化 Demo · 非原作规则定稿</span>
      </footer>
      {modalOpen && (
        <div className="modal-backdrop">
          <section
            ref={modalRef}
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="modal-title"
          >
            {showRules ? (
              <>
                <p className="eyebrow">出发之前</p>
                <h2 id="modal-title">结界里的小小约定</h2>
                <ol className="rules-list">
                  <li>
                    <b>目标</b>{" "}
                    两个隐藏阵营各两人，你与三名机器人对局。消灭敌方阵营即获胜。
                  </li>
                  <li>
                    <b>移动</b> 每回合掷 d6+d4，按地图点数移动。7
                    可选任意其他地点，原地结果自动重掷。
                  </li>
                  <li>
                    <b>补给</b> 神社和里巷回复 1 体力；其他地点抽 1 张牌，上限 4
                    张。
                  </li>
                  <li>
                    <b>交锋</b> 可先用 1
                    张术牌，再攻击同色区域的任意其他旅人，伤害为两骰点数之差。也可直接结束回合。
                  </li>
                  <li>
                    <b>身份</b>{" "}
                    窥月结果仅使用者可见；退场时公开阵营。请小心误伤同伴。
                  </li>
                  <li>
                    <b>结束</b> 最多 48
                    个玩家回合，按双方剩余体力总和结算，同分平局。你退场后机器人会继续完成本局。
                  </li>
                </ol>
                <p className="fine">
                  本 Demo
                  的地点、数值、卡牌与阵营规则为项目原创。对局暂存在服务端，刷新可恢复，服务重启或闲置两小时后失效。
                </p>
                <button
                  autoFocus
                  className="primary"
                  onClick={() => setShowRules(false)}
                >
                  知道了，出发 →
                </button>
              </>
            ) : confirmRestart ? (
              <>
                <p className="eyebrow">新的旅程</p>
                <h2 id="modal-title">重新布置牌桌？</h2>
                <p>当前对局将结束，身份与骰序会重新分配。</p>
                <div className="modal-actions">
                  <button
                    autoFocus
                    className="secondary"
                    onClick={() => setConfirmRestart(false)}
                  >
                    继续当前对局
                  </button>
                  <button
                    className="primary"
                    disabled={blocked}
                    onClick={() => void act()}
                  >
                    确认重新开局
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="result-moon">
                  {result?.winner === "draw"
                    ? "和"
                    : result?.winner === me?.team
                      ? "胜"
                      : "终"}
                </div>
                <p className="eyebrow">结界落幕 · 身份揭晓</p>
                <h2 id="modal-title">
                  {result?.winner === "draw"
                    ? "月色平分，来日再会。"
                    : result?.winner === me?.team
                      ? "此夜，你们守到了最后。"
                      : "这一夜，留待下一次改写。"}
                </h2>
                <p>
                  {result?.winner !== "draw" &&
                    `${teamName(result?.winner ?? null)}阵营获胜。`}
                  {result?.reason}
                </p>
                <div className="reveal-list">
                  {view?.players.map((p) => (
                    <div key={p.id}>
                      <span>{p.name}</span>
                      <b className={`faction ${p.team}`}>{teamName(p.team)}</b>
                    </div>
                  ))}
                </div>
                <div className="modal-actions">
                  <button
                    autoFocus
                    className="secondary"
                    onClick={() => setDismissedResult(true)}
                  >
                    回看牌桌
                  </button>
                  <button
                    className="primary"
                    disabled={blocked}
                    onClick={() => void act()}
                  >
                    再来一局 →
                  </button>
                </div>
              </>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
