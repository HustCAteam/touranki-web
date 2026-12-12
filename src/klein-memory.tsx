import { CardFace, cardImage, tip } from "./assets.tsx";
import { cardCopy } from "./glossary.ts";
import { declarationLabel } from "./format.ts";
import { cardAccent } from "./themes.ts";
import type { CardBrief, KleinMemoryEntry, PlayerState } from "./types.ts";

/** Match occurrences, never just IDs. Old declarations survive a duplicate draw. */
export function visibleKleinMemory(memory: readonly KleinMemoryEntry[], hand: readonly CardBrief[]): readonly KleinMemoryEntry[] {
  if (!memory.length || !hand.length) return memory;
  const remaining = new Map<string, number>();
  for (const card of hand) remaining.set(card.id, (remaining.get(card.id) ?? 0) + 1);
  const hidden = new Set<number>();
  function match(index: number, id: string) {
    const count = remaining.get(id);
    if (!count) return;
    if (count === 1) remaining.delete(id);
    else remaining.set(id, count - 1);
    hidden.add(index);
  }
  for (let index = 0; index < memory.length && remaining.size; index++) {
    const entry = memory[index]!;
    if (entry.direction === "drawn" && entry.held) match(index, entry.card_id);
  }
  // Legacy records have no held flag. Prefer the latest unresolved draws.
  for (let index = memory.length - 1; index >= 0 && remaining.size; index--) {
    const entry = memory[index]!;
    if (entry.direction === "drawn" && entry.held === undefined && !entry.judgment) match(index, entry.card_id);
  }
  return hidden.size ? memory.filter((_, index) => !hidden.has(index)) : memory;
}

export function KleinMemoryCard({ entry, players, labelOf, className }: {
  entry: KleinMemoryEntry;
  players: readonly PlayerState[];
  labelOf: (id: string) => string;
  className: string;
}) {
  const reviewed = cardCopy(entry.card_id);
  const name = reviewed?.name ?? labelOf(entry.card_id);
  const direction = entry.direction === "received" ? "收到" : entry.direction === "drawn" ? "抽得" : "记录";
  const judgment = entry.judgment;
  const giver = judgment && (players.find((player) => player.id === judgment.giver)?.name ?? judgment.giver);
  const receiver = judgment && (players.find((player) => player.id === judgment.receiver)?.name ?? judgment.receiver);
  const declaration = declarationLabel(judgment?.declaration);
  const handling = declaration
    ? `${giver} → ${receiver}\n${receiver}宣言「${declaration}」`
    : "无处理宣言";
  const observedText = entry.text || reviewed?.effect;
  const reviewedMatches = reviewed?.effect === observedText;

  return (
    <figure
      className={className}
      tabIndex={0}
      role="button"
      data-tip-open
      aria-haspopup="dialog"
      aria-label={`命莲寺记录：${name} · ${direction}。${handling}${observedText ? `。${observedText}` : ""}`}
      {...tip({
        title: name,
        kicker: `命莲寺记录 · ${direction}`,
        summary: handling,
        detail: reviewedMatches ? undefined : observedText,
        detailLabel: "卡面文字",
        titleRuns: reviewed?.nameRuns,
        reviewLines: reviewedMatches ? reviewed?.lines : undefined,
        image: cardImage(entry.card_id) ?? undefined,
        color: cardAccent(entry.card_id),
        layout: "card",
      })}
    >
      <CardFace id={entry.card_id} alt={name} />
      <figcaption>{direction}</figcaption>
    </figure>
  );
}
