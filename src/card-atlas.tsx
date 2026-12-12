import { useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent, ReactNode } from "react";
import { Converter } from "opencc-js/t2cn";
import { CardFace, ReviewedText } from "./assets.tsx";
import { CARD_COPY, PLACE_EFFECT, deckOf, roleCopy } from "./glossary.ts";
import { REVIEWED_ROLE_COPY, type ReviewedCardCopy, type ReviewedRoleCopy } from "./reviewed-copy.ts";
import { PLACE_STYLE } from "./types.ts";
import { useExitMotion } from "./panel-motion.ts";
import "./card-atlas.css";

const decks = { hakurei: "博丽神社", moriya: "守矢神社", kleinji: "命莲寺" } as const;
const places = { ...decks, human_village: "人类村落", eientei: "永远亭", magic_forest: "魔法之森" };
const categories = ["全部", ...Object.values(decks), "角色", "场所"] as const;
type Category = typeof categories[number];
type Entry = {
  image: string;
  category: Exclude<Category, "全部">;
  copy: ReviewedCardCopy | ReviewedRoleCopy | { name: string; kana: string; effect: string };
};
type Row = { key: string; entry: Entry | undefined };

const cards = new Map<string, Entry>(Object.entries(CARD_COPY).map(([id, copy]) =>
  [id, { image: id, category: decks[deckOf(id)!], copy }]));
const simplified = Converter({ from: "tw", to: "cn" });
function normalize(text: string) {
  return simplified(text.normalize("NFKC")).toLowerCase().replace(/[\s【】「」]/gu, "");
}

// Only the published copy enters this index. The room's discard order never does.
function indexEntry(entry: Entry) {
  const { copy } = entry;
  const body = "hp" in copy ? `体力 HP ${copy.hp} 胜利条件 ${copy.winCondition} ${copy.detail}` : copy.effect;
  return { key: entry.image, entry, text: normalize(`${copy.name}\n${body}`) };
}
const catalog = [
  ...Array.from(cards.values()).sort((a, b) => categories.indexOf(a.category) - categories.indexOf(b.category)),
  ...Object.keys(REVIEWED_ROLE_COPY).map((image): Entry => ({ image, category: "角色", copy: roleCopy(image)! })),
  ...Object.entries(places).map(([id, name]): Entry => ({
    image: `scene_${id}`, category: "场所", copy: { name, kana: PLACE_STYLE[id]!.kana, effect: PLACE_EFFECT[id]! },
  })),
].map(indexEntry);

function discardRows(ids: readonly string[]) {
  const rows: Row[] = [];
  // Key from the bottom so a new top card doesn't move the reader to another copy.
  for (let i = ids.length - 1; i >= 0; i--) {
    const id = ids[i]!;
    rows.push({ key: `${i}:${id}`, entry: cards.get(id) });
  }
  return rows;
}

function AtlasDialog({ title, origin, onClose, children }: {
  title: string; origin?: HTMLButtonElement; onClose: () => void; children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [closing, setClosing] = useState(false);
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    if (origin) {
      // The zoom is in the top layer, not in the coordinate space of the page being turned.
      const from = origin.getBoundingClientRect();
      const to = dialog.getBoundingClientRect();
      const x = from.left - to.left + (from.width - to.width) / 2;
      const y = from.top - to.top + (from.height - to.height) / 2;
      const scale = Math.min(from.width / to.width, from.height / to.height);
      dialog.style.setProperty("--thumbnail", `translate(${x}px, ${y}px) scale(${scale})`);
    }
    return () => {
      dialog.close();
      dialog.style.removeProperty("--thumbnail");
    };
  }, [origin]);
  useExitMotion(ref, closing, () => ref.current!.close());

  return <dialog ref={ref} className={`card-atlas${origin ? " atlas-enlarged" : ""}`} aria-label={title}
    data-closing={closing || undefined}
    onCancel={e => { e.preventDefault(); e.stopPropagation(); setClosing(true); }}
    onClose={e => {
      e.stopPropagation();
      if (!e.currentTarget.open) onClose();
    }}
    onClick={e => { if (e.target === e.currentTarget) setClosing(true); }}>
    <div className="atlas-sheet" inert={closing}>
      <button type="button" className="atlas-close" aria-label="关闭" onClick={() => setClosing(true)}>×</button>
      {origin && <h2 className="atlas-enlarged-title">{title}</h2>}
      {children}
    </div>
  </dialog>;
}

function Plate({ entry, back, origin, onZoom }: {
  entry: Entry; back: boolean; origin: HTMLButtonElement | null; onZoom: (origin: HTMLButtonElement | null) => void;
}) {
  const { image, copy, category } = entry;
  const face = <CardFace id={image} alt={`${copy.name}${category === "场所" ? "场景" : "卡面"}`} />;
  return <div className="atlas-plate" data-back={back || undefined}>
    <button type="button" className="atlas-art" aria-label={`放大${copy.name}`} aria-haspopup="dialog"
      onClick={e => onZoom(e.currentTarget)}>
      {face}
      <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
        <circle cx="10" cy="10" r="6"/><path d="M10 7v6m-3-3h6m1 4 6 6"/>
      </svg>
    </button>
    <section className="atlas-copy" tabIndex={0} aria-label="卡牌详情">
      <div className="atlas-category">{category}{"hp" in copy && <span>体力 {copy.hp}</span>}</div>
      {"kana" in copy ? <>
        <h3><ruby>{copy.name}<rt>{copy.kana}</rt></ruby></h3>
        <p>{copy.effect}</p>
      </> : <>
        <h3><ReviewedText lines={[copy.nameRuns]} /></h3>
        <ReviewedText lines={copy.lines} />
      </>}
    </section>
    {origin && <AtlasDialog title={copy.name} origin={origin} onClose={() => onZoom(null)}>{face}</AtlasDialog>}
  </div>;
}

export function CardAtlas({ onClose, discard }: {
  onClose: () => void;
  discard?: { name: string; cards: readonly string[] };
}) {
  const [category, setCategory] = useState<Category>("全部");
  const [query, setQuery] = useState("");
  const [selection, setSelection] = useState<{ key: string; back: boolean }>();
  const [zoom, setZoom] = useState<{ key: string; origin: HTMLButtonElement }>();
  const list = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const listId = useId();
  const pile = discard?.cards;
  const rows = useMemo<readonly Row[]>(() => {
    if (pile) return discardRows(pile);
    const term = normalize(query);
    if (category === "全部" && !term) return catalog;
    return catalog.filter(row => (category === "全部" || row.entry.category === category) && row.text.includes(term));
  }, [pile, category, query]);
  const activeKey = zoom?.key ?? selection?.key;
  const index = activeKey ? Math.max(0, rows.findIndex(row => row.key === activeKey)) : 0;
  const current = rows[index];
  const title = discard ? `${discard.name}弃牌堆` : "卡牌图鉴";

  useLayoutEffect(() => {
    if (zoom && zoom.key !== current?.key) setZoom(undefined);
    if (selection && selection.key !== current?.key) setSelection(undefined);
    list.current?.children[index]?.scrollIntoView({ block: "nearest" });
  }, [index, current?.key, category, query, zoom, selection]);

  function select(next: number) {
    const row = rows[next];
    if (row && selection?.key !== row.key) setSelection({ key: row.key, back: next < index });
  }

  function navigate(e: KeyboardEvent) {
    let next: number;
    switch (e.key) {
      case "ArrowDown": next = index + 1; break;
      case "ArrowUp": next = index - 1; break;
      case "Home": next = 0; break;
      case "End": next = rows.length - 1; break;
      default: return;
    }
    e.preventDefault();
    select(next);
  }

  return <AtlasDialog title={title} onClose={onClose}>
    <header className="atlas-heading">
      <h2>{title}</h2>
      <span role="status">共 {rows.length} {discard ? "张" : "项"}</span>
    </header>
    {discard ? <span className="atlas-order">最新在前</span> : <>
      <div className="atlas-search">
        <input ref={search} type="text" role="searchbox" aria-label="搜索牌名或卡文" placeholder="搜索牌名或卡文"
          autoComplete="off" enterKeyHint="search" value={query}
          onChange={e => { setQuery(e.target.value); setSelection(undefined); }}
          onKeyDown={e => {
            if (!e.nativeEvent.isComposing && (e.key === "ArrowDown" || e.key === "Enter") && list.current) {
              e.preventDefault();
              list.current.focus();
            }
          }} />
        {query && <button type="button" onClick={() => {
          setQuery(""); setSelection(undefined); search.current?.focus();
        }} aria-label="清空搜索">×</button>}
      </div>
      <div className="atlas-filters" role="group" aria-label="图鉴分类">
        {categories.map(name => <button type="button" key={name} aria-pressed={name === category}
          onClick={() => { setCategory(name); setSelection(undefined); }}>{name}</button>)}
      </div>
    </>}
    {current ? <div className="atlas-spread">
      <div className="atlas-index" role="listbox" aria-label={discard ? "弃牌明细" : "图鉴目录"}
        ref={list} tabIndex={0} aria-activedescendant={`${listId}-${index}`} onKeyDown={navigate}>
        {rows.map(({ key, entry }, position) => <div role="option" key={key} id={`${listId}-${position}`}
          aria-selected={index === position} onClick={() => {
            select(position); list.current?.focus({ preventScroll: true });
          }}>
          <span aria-hidden="true">{String(position + 1).padStart(2, "0")}</span>
          {entry?.copy.name ?? "未识别卡牌"}
        </div>)}
      </div>
      {current.entry ? <Plate key={current.key} entry={current.entry} back={!!selection?.back}
        origin={zoom?.key === current.key ? zoom.origin : null}
        onZoom={origin => setZoom(origin ? { key: current.key, origin } : undefined)} /> : <p className="atlas-empty">未识别卡牌</p>}
    </div> : <p className="atlas-empty" role="status">{discard ? "弃牌堆为空" : "没有匹配的牌，请更换关键词或分类。"}</p>}
  </AtlasDialog>;
}
