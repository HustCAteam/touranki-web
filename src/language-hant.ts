import { Converter } from "opencc-js/cn2t";
import { table } from "./store.ts";

const convert = Converter({ from: "cn", to: "tw" });
const labels = ["aria-label", "aria-description", "aria-valuetext", "aria-roledescription", "placeholder", "alt", "title"];
const excluded = 'script,style,code,rt,[lang|="ja"],[translate="no"],[contenteditable="true"]';

// Standalone names use translate="no". Logs, prompts and accessible labels also
// interpolate names into sentences. Match complete name slots, not substrings
// of other words (a player called 体 must not change the rendering of 体力).
function gameText() {
  let roster: readonly { name: string }[] | undefined;
  let names: RegExp | undefined;
  return (text: string, host: Element): string => {
    const { room, state } = table.getSnapshot();
    const players = room?.players.length ? room.players : state?.players;
    if (!players || host.closest(".reviewed-run, .lobby") || (host.closest(".game-display-controls") && !host.closest(".log-list"))) return convert(text);
    if (text === room?.name && host.matches(".tip-stack, .tip-copy strong")) return text;
    if (roster !== players) {
      roster = players;
      const choices = players.map(p => p.name).filter(name => /\p{Script=Han}/u.test(name))
        .sort((a, b) => b.length - a.length).map(name => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
      names = choices.length ? new RegExp(`(?<=^|[\\s，、：。]|等待|查看)(${choices.join("|")})(?=$|[\\s，、。]|宣言|回应|行动|的角色详情|超时认输|离线认输)`) : undefined;
    }
    if (!names?.test(text)) return convert(text);
    if (players.some(p => p.name === text.trim())) {
      return host.matches(".tip-stack, .tip-copy strong, .effect-player, [data-beat-caption], .object-choices, .choice-token span") ? text : convert(text);
    }
    return text.split(names).map((part, index) => index % 2 || !part ? part : convert(part)).join("");
  };
}

export function showTraditional() {
  const translate = gameText();
  // React can reuse the same Text or Attr for a different action. Keep the
  // latest source, never translate back from Traditional or replace DOM nodes.
  const originals = new WeakMap<Node, string>();
  function update(node: Text | Attr, host: Element, restore: boolean) {
    const original = originals.get(node);
    if (original !== undefined) {
      if (restore) {
        node.nodeValue = original;
        originals.delete(node);
      }
      return;
    }
    const source = node.nodeValue;
    if (restore || !source || !/\p{Script=Han}/u.test(source)) return;
    const result = translate(source, host);
    if (source === result) return;
    originals.set(node, source);
    node.nodeValue = result;
  }

  function visit(node: Node, restore: boolean) {
    if (node instanceof Text && node.parentElement) {
      update(node, node.parentElement, restore);
    } else if (node instanceof Element) {
      restore ||= node.matches(excluded);
      for (const key of labels) {
        const attr = node.getAttributeNode(key);
        if (attr) update(attr, node, restore);
      }
      if (node instanceof HTMLTextAreaElement) return;
      for (let child = node.firstChild; child; child = child.nextSibling) visit(child, restore);
    }
  }

  function invalidate(records: MutationRecord[]) {
    for (const { type, target, attributeName } of records) {
      if (type === "characterData") originals.delete(target);
      if (attributeName && target instanceof Element) {
        const attr = target.getAttributeNode(attributeName);
        if (attr) originals.delete(attr);
      }
    }
  }

  const observer = new MutationObserver(records => {
    invalidate(records);
    for (const { type, target, addedNodes, attributeName } of records) {
      if (!target.isConnected) continue;
      const host = target instanceof Element ? target : target.parentElement;
      if (!host || (!attributeName && host instanceof HTMLTextAreaElement)) continue;
      const skip = !!host.closest(excluded);
      if (skip && attributeName !== "translate") continue;
      if (type === "childList") {
        for (const child of addedNodes) visit(child, false);
      } else if (attributeName && attributeName !== "translate") {
        const attr = host.getAttributeNode(attributeName);
        if (attr) update(attr, host, false);
      } else {
        visit(target, skip);
      }
    }
    observer.takeRecords(); // Ignore only our synchronous writes, not later React commits.
  });

  // Floating tooltips can be portalled beside the root or into an open dialog.
  visit(document.body, false);
  observer.observe(document.body, {
    subtree: true, childList: true, characterData: true, attributeFilter: [...labels, "translate"],
  });
  return () => {
    invalidate(observer.takeRecords());
    observer.disconnect();
    visit(document.body, true);
  };
}
