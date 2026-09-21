// 悬停解释：名词与机制的一句话说明。
//
// 注意事项：文案只讲规则事实（与 core 的 README 一致），不写实现细节，也不提示隐藏信息。

export const GLOSSARY = {
  damage: "伤害值：累积到角色卡的体力（HP）即退场；回复会从伤害值里扣。",
  dice: "骰目：掷 4 面骰 + 6 面骰，合计等于场所卡上的数字就停在那里；合计 7 可以自己挑场所。",
  reroll: "掷出的骰目落在自己所在的场所时那次作废，重新掷（不可以原地不动）。",
  adjacent: "相邻＝同一區域里的另一张场所卡；相邻移动不掷骰，但只有八云紫与博丽灵梦可以。",
  area: "三大區域：守矢神社＋命莲寺 / 博丽神社＋永远亭 / 人类村落＋魔法之森。攻击与相邻都看區域。",
  equipment: "装备牌：抽到后留在装备区常驻，例如绯想之剑让攻击伤害 +1。",
  kleinji: "命莲寺卡：抽到后立刻交给一名玩家，由他决定遵从指示还是宣言「什么都不会发生」。",
  judge: "審判：四季映姬相关的标记。",
  reveal: "公開身份：翻开自己的角色卡；翻开后能力与胜利条件对所有人可见。",
  hidden: "未公開的身份不可查看——身份卡只在公开或退场后才亮出来（规则如此，前端也拿不到）。",
  pass: "放弃这一步：场所行动与攻击可以先不做。",
  attack: "攻击：同一區域内选一名玩家，双方掷骰比大小，输的一方吃差值伤害。",
  round: "第一轮不能攻击，只能移动与场所行动。",
  hime: "公主与米：3～5 人局时额外生效的调整规则。",
  play: "出牌区：你手上的装备与状态都摆在这里，拖到目标身上即可使用。",
} as const;

export interface CopyEntry {
  name: string;
  effect: string;
}

/** ABILITY_COPY 把协议能力 id 翻译成玩家可读的名称与完整效果。 */
export const ABILITY_COPY: Record<string, CopyEntry> = {
  cirno_diamond_blizzard: {
    name: "灵符「ダイアモンドブリザード」",
    effect: "公开身份后，只要存在合法目标，你就必须攻击。",
  },
  cirno_freeze_atmosphere: {
    name: "冻符「フリーズアトモスフェア」",
    effect: "伤害达到 9 以上而将退场时，立即公开身份并把伤害归零。",
  },
  kaguya_kinkakuji: {
    name: "新难题「金阁寺的一枚天井」",
    effect: "击杀一名玩家后，夺取该玩家的全部装备。",
  },
  komachi_higan_retour: {
    name: "死神「ヒガンルトゥール」",
    effect: "攻击结束后可承受 2 点伤害，再攻击同一个目标。",
  },
  eirin_life_game: {
    name: "苏活「生命遊戯」",
    effect: "整局一次：回合开始时把一名角色的伤害值变为 7。",
  },
  eirin_rising_game: {
    name: "苏生「ライジングゲーム」",
    effect: "不受「永远亭」影响；也可选择与他人一同承受其效果。",
  },
  eirin_chuuten_no_tenchi: {
    name: "天丸「壺中の天地」",
    effect: "整局一次：胜利条件改为左手边玩家获胜。",
  },
  kanako_kami_no_kayu: {
    name: "筒粥「神の粥」",
    effect: "胜利条件追加：守矢神社必须位于指定场所。",
  },
  parsee_jealousy: {
    name: "花咲爷「華やかなる仁者への嫉妬」",
    effect: "自己回合开始时，若伤害值不是全场最低，回复 1 点伤害。",
  },
  reimu_dream_seal: {
    name: "灵符「夢想封印」",
    effect: "攻击已公开的 BOSS 时，可改变一颗攻击骰子的点数。",
  },
  reimu_dream_seal_flash: {
    name: "神灵「夢想封印 瞬」",
    effect: "移动时可不掷骰，直接移动到同一区域的相邻场所。",
  },
  marisa_master_spark: {
    name: "恋符「マスタースパーク」",
    effect: "整局一次：指定一名玩家，对其造成六面骰点数的伤害。",
  },
  sakuya_eternal_meek: {
    name: "奇术「エターナルミーク」",
    effect: "整局一次：对一名玩家造成四面骰伤害，或夺取其一件装备。",
  },
  youmu_satellite_slash: {
    name: "待宵反射卫星斩",
    effect: "受到攻击伤害时可立即反击，且不受攻击范围限制。",
  },
  sanae_miracle_fruit: {
    name: "奇迹「ミラクルフルーツ」",
    effect: "攻击失败或伤害为 0 时可重掷，并按结果回复伤害。",
  },
  remilia_vampire_fantasy: {
    name: "神术「吸血鬼幻想」",
    effect: "对他人造成伤害时，同时回复自己 2 点伤害。",
  },
  yuyuko_bloom: {
    name: "樱符「完全墨染的樱花 -开花-」",
    effect: "整局一次：按已经退场的人数获得等量追加回合。",
  },
  yukari_shinobi: {
    name: "罔两「八云紫的神隐」",
    effect: "移动时可不掷骰，直接移动到同一区域的相邻场所。",
  },
  utsuho_mega_flare: {
    name: "爆符「メガフレア」",
    effect: "整局一次：指定一个场所，对其中所有角色造成 1 点伤害。",
  },
  utsuho_nuclear_rampage: {
    name: "核热「核反应失控」",
    effect: "掷两颗骰子，对点数之和对应场所的全体角色造成 3 点伤害。",
  },
  nue_unknown_seed: {
    name: "「正体不明之种」",
    effect: "处理命莲寺卡时，可以任意撒谎而不受通常限制。",
  },
  nue_ryuuji_bow: {
    name: "恨弓「源三位赖政之弓」",
    effect: "指定一名玩家，选择对其造成 1 点伤害或回复 1 点伤害。",
  },
};

/** 角色卡公开或本人查看时，用它补上角色卡图里难以辨认的能力说明。 */
export const ROLE_ABILITIES: Record<string, string[]> = {
  cirno: ["cirno_diamond_blizzard", "cirno_freeze_atmosphere"],
  kaguya: ["kaguya_kinkakuji"],
  komachi: ["komachi_higan_retour"],
  eirin: ["eirin_life_game", "eirin_rising_game", "eirin_chuuten_no_tenchi"],
  kanako: ["kanako_kami_no_kayu"],
  parsee: ["parsee_jealousy"],
  reimu: ["reimu_dream_seal", "reimu_dream_seal_flash"],
  marisa: ["marisa_master_spark"],
  sakuya: ["sakuya_eternal_meek"],
  youmu: ["youmu_satellite_slash"],
  sanae: ["sanae_miracle_fruit"],
  remilia: ["remilia_vampire_fantasy"],
  yuyuko: ["yuyuko_bloom"],
  yukari: ["yukari_shinobi"],
  utsuho: ["utsuho_mega_flare", "utsuho_nuclear_rampage"],
  nue: ["nue_unknown_seed", "nue_ryuuji_bow"],
};

/** CARD_COPY 保证公开卡牌即使刚刷新，也能显示名称与效果，而不是暴露协议 id。 */
export const CARD_COPY: Record<string, CopyEntry> = {
  hakurei_pad: {
    name: "外界的****",
    effect: "装备：你造成的攻击伤害 -1；你受到的攻击伤害 -1。",
  },
  hakurei_sangetsu_hideout: {
    name: "三月精的隐蔽处",
    effect: "使用后舍弃：直到下次移动开始，你不受攻击造成的伤害。",
  },
  hakurei_shaved_ice: {
    name: "琪露诺的刨冰",
    effect: "符合阵营体力条件时，可立刻公开身份并把伤害值置为 0。",
  },
  hakurei_offering_box: {
    name: "博丽神社的赛钱箱",
    effect: "装备：守矢神社卡造成的伤害对你无效。",
  },
  hakurei_pocket_watch: {
    name: "咲夜的怀表",
    effect: "使用后舍弃：本回合结束后立即进行一个额外回合。",
  },
  hakurei_last_judgement: {
    name: "审判「最后审判」",
    effect: "使用后舍弃：除你以外，其他玩家受到 2 点伤害。",
  },
  hakurei_incident_resolved: {
    name: "异变解决",
    effect: "使用后舍弃：永远亭的伤害效果对你无效。",
  },
  hakurei_eientei_malpractice: {
    name: "永远亭的医疗事故",
    effect: "使用后舍弃：把一名玩家的伤害值调至 7。",
  },
  hakurei_eientei_heal: {
    name: "永远亭的治疗",
    effect: "使用后舍弃：给一名其他玩家回复六面骰点数的伤害。",
  },
  hakurei_pendulum: {
    name: "灵摆",
    effect: "装备：移动时可多掷一次骰子，并从两次结果中选择目的地。",
  },
  hakurei_hakurouken: {
    name: "白楼剑",
    effect: "装备：击杀一名玩家后，可获得该玩家的全部装备。",
  },
  hakurei_gungnir: {
    name: "神枪「冈格尼尔」",
    effect: "装备：符合身份条件时可无视限制公开；公开后攻击伤害 +2。",
  },
  hakurei_frog_snake_ornament: {
    name: "蛙与蛇的发饰",
    effect: "装备：永远亭的伤害效果对你无效。",
  },
  hakurei_satori_third_eye: {
    name: "觉的第三只眼睛",
    effect: "使用后舍弃：BOSS 阵营必须立刻公开身份，封兽鵺除外。",
  },
  hakurei_sake: {
    name: "酒",
    effect: "使用后舍弃：回复 2 点伤害。",
  },
  moriya_servant_flier: {
    name: "サーヴァントフライ",
    effect: "使用后舍弃：对一名玩家造成 2 点伤害，随后自己回复 1 点。",
  },
  moriya_phoenix: {
    name: "不死「火鸟 -凤翼天翔-」",
    effect: "装备：攻击伤害改为四面骰；存在攻击目标时必须攻击。",
  },
  moriya_underground_rose: {
    name: "地底蔷薇",
    effect: "使用后舍弃：掷两颗骰子，对结果对应场所的全体玩家造成 3 点伤害。",
  },
  moriya_little_devil: {
    name: "出现失误的小恶魔",
    effect: "使用后舍弃：交出一件装备；没有装备时自己受到 1 点伤害。",
  },
  moriya_patchouli_magic: {
    name: "帕秋莉的大魔法",
    effect: "使用后舍弃：自己与指定的另一名玩家各受到 2 点伤害。",
  },
  moriya_incident_occurs: {
    name: "异变发生",
    effect: "使用后舍弃：若你是 BOSS，可立刻公开身份并把伤害值置为 0。",
  },
  expanded_onbashira: {
    name: "扩展御柱",
    effect: "装备：你的攻击伤害 +1。",
  },
  moriya_poet_and_animal: {
    name: "歌仙和动物",
    effect: "装备：攻击范围反转，只能攻击原本范围之外的目标。",
  },
  moriya_reaper_scythe: {
    name: "死神镰刀",
    effect: "装备：你的攻击伤害 +1。",
  },
  moriya_hisou_sword: {
    name: "绯想之剑",
    effect: "装备：你的攻击伤害 +1。",
  },
  moriya_cursed_doll: {
    name: "诅咒的毒人偶",
    effect: "使用后舍弃：掷六面骰；1～4 对方受 3 点，5～6 自己受 3 点。",
  },
  moriya_kaguya_treasure: {
    name: "辉夜的宝物收集",
    effect: "使用后舍弃：获得场上的一件装备。",
  },
  moriya_master_spark: {
    name: "恋符「マスタースパーク」",
    effect: "装备：可攻击范围内全部目标，但自己也会受到伤害。",
  },
};

export function abilityName(id: string): string {
  return ABILITY_COPY[id]?.name ?? "未识别能力";
}

export function abilityTip(id: string): string {
  const copy = ABILITY_COPY[id];
  return copy ? `${copy.name}｜${copy.effect}` : "能力资料尚未收录。";
}

export function roleAbilityTip(roleID: string): string {
  const entries = (ROLE_ABILITIES[roleID] ?? [])
    .map((id) => ABILITY_COPY[id])
    .filter((entry): entry is CopyEntry => entry !== undefined);
  return entries.length > 0
    ? entries.map((entry) => `${entry.name}：${entry.effect}`).join("\n")
    : "该角色没有已收录的特殊能力。";
}

export function cardName(id: string): string {
  return CARD_COPY[id]?.name ?? "未识别卡牌";
}

export function cardTip(id: string, observedText?: string): string {
  const copy = CARD_COPY[id];
  const effect = observedText && observedText !== id ? observedText : copy?.effect;
  return `${copy?.name ?? "卡牌"}｜${effect ?? "效果尚未公开。"}`;
}

export const PROMPT_LABEL: Record<string, string> = {
  choose_place: "选择移动地点",
  choose_player: "选择一名玩家",
  choose_place_card: "选择一个场所",
  choose_deck: "选择卡组",
  choose_mode: "选择效果",
  choose_equipment: "选择一件装备",
  choose_dice: "调整骰子",
  yes_no: "是否发动",
  klein_resolve: "处理命莲寺卡",
};

export const MODE_LABEL: Record<string, string> = {
  basic: "基礎規則",
  normal: "通常",
  hard: "困難",
  lunatic: "極難",
};

/** PLACE_EFFECT 是六处场所的场所行动效果（core README 4.6，写在场地卡上）。 */
export const PLACE_EFFECT: Record<string, string> = {
  hakurei: "抽一张博丽神社卡并遵从",
  moriya: "抽一张守矢神社卡并遵从",
  kleinji: "抽一张命莲寺卡，交给任意一名玩家",
  human_village: "自选一种卡组，效果同对应场所",
  eientei: "对一名玩家造成 2 点伤害，或回复 1 点",
  magic_forest: "夺取另一名玩家的一件装备",
};

export type GlossaryKey = keyof typeof GLOSSARY;
