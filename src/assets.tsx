// 实物卡面的取图工具。
//
// 注意事项：卡面由 资源卡/_extracted/tools/build_card_assets.py 从实体卡扫描件转成
// public/cards/<id>.webp（id 与 core 的 content 表一致）；查不到时返回 null，
// 调用方必须回退成文字渲染，不能让缺图破坏界面。

export function cardImage(id: string | null | undefined): string | null {
  if (!id) return null;
  if (!/^[a-z0-9_-]+$/i.test(id)) return null;
  return `/cards/${id}.webp`;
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
  const source = cardImage(id);
  if (!source) return <>{children ?? null}</>;
  return (
    <img
      className={["card-face", className].filter(Boolean).join(" ")}
      src={source}
      alt={alt}
      draggable={false}
      loading="lazy"
      decoding="async"
    />
  );
}
