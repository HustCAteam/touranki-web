// 实物卡面的取图工具。
//
// 注意事项：卡面由 资源卡/_extracted/tools/build_card_assets.py 从实体卡扫描件转成
// public/cards/<id>.webp（id 与 core 的 content 表一致）；查不到时返回 null，
// 调用方必须回退成文字渲染，不能让缺图破坏界面。

export function cardImage(id: string | null | undefined): string | null {
  if (!id) return null;
  if (!/^[a-z0-9_-]+$/i.test(id)) return null;
  // 牌桌上的卡优先用揍人卡图里的无 UI 纯插画（art_<id>.webp），缺图由 onError 回落扫描卡面。
  return `/cards/art_${id}.webp`;
}

/** roleImage 取角色卡（没有纯插画，直接用扫描卡面）。 */
export function roleImage(id: string | null | undefined): string | null {
  if (!id) return null;
  if (!/^[a-z0-9_-]+$/i.test(id)) return null;
  return `/cards/${id}.webp`;
}

/** sceneImage 取场地背景原图；场地卡负责等比裁切与渐隐遮罩。 */
export function sceneImage(place: string | null | undefined): string | null {
  if (!place) return null;
  if (!/^[a-z_]+$/.test(place)) return null;
  return `/cards/scene_${place}.webp`;
}

export interface TipContent {
  title: string;
  kicker?: string | undefined;
  summary?: string | undefined;
  detail?: string | undefined;
  meta?: string | undefined;
  image?: string | undefined;
  color?: string | undefined;
  layout?: "card" | undefined;
  detailLabel?: string | undefined;
  metaLabel?: string | undefined;
}

type TipAttributes = Record<`data-tip-${string}`, string>;

/**
 * tip 把简短旧文案与结构化说明统一成单一 document 级悬停面板所需的 data 属性。
 */
export function tip(value: string | TipContent | undefined): TipAttributes {
  if (!value) return {};
  if (typeof value === "string") {
    const divider = value.indexOf("｜");
    const newline = value.indexOf("\n");
    const splitAt = divider >= 0 ? divider : newline;
    return splitAt >= 0
      ? {
          "data-tip-title": value.slice(0, splitAt),
          "data-tip-summary": value.slice(splitAt + 1).trim(),
        }
      : { "data-tip-title": value };
  }
  return {
    "data-tip-title": value.title,
    ...(value.kicker ? { "data-tip-kicker": value.kicker } : {}),
    ...(value.summary ? { "data-tip-summary": value.summary } : {}),
    ...(value.detail ? { "data-tip-detail": value.detail } : {}),
    ...(value.meta ? { "data-tip-meta": value.meta } : {}),
    ...(value.image ? { "data-tip-image": value.image } : {}),
    ...(value.color ? { "data-tip-color": value.color } : {}),
    ...(value.layout ? { "data-tip-layout": value.layout } : {}),
    ...(value.detailLabel ? { "data-tip-detail-label": value.detailLabel } : {}),
    ...(value.metaLabel ? { "data-tip-meta-label": value.metaLabel } : {}),
  };
}

/** artFallback 在纯插画缺失时切回扫描卡面（只切一次，避免死循环）。 */
export function artFallback(event: React.SyntheticEvent<HTMLImageElement>, id: string): void {
  const img = event.currentTarget;
  if (img.dataset["fallback"]) return;
  img.dataset["fallback"] = "1";
  img.src = roleImage(id) ?? "";
}

/** CardFace 渲染一张真实卡面；缺图时渲染 children 作为回退。 */
export function CardFace({
  id,
  alt,
  className,
  children,
}: {
  id: string | null | undefined;
  alt: string;
  className?: string | undefined;
  children?: React.ReactNode;
}) {
  const source = roleImage(id);
  if (!source) return <>{children ?? null}</>;
  return (
    <img
      className={["card-face", className].filter(Boolean).join(" ")}
      src={source}
      alt={alt}
      onError={(event) => artFallback(event, id ?? "")}
      draggable={false}
      loading="lazy"
      decoding="async"
    />
  );
}
