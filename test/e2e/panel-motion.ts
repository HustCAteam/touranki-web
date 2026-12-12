import { expect, type Page } from "@playwright/test";

/** Freeze the browser's own transition, including a closing surface that would otherwise unmount. */
export async function samplePanel(page: Page, selector: string, trigger: () => Promise<unknown>) {
  await page.evaluate(selector => {
    // Sample the actual rendered surface, not a backdrop or StrictMode's cancelled probe mount.
    const initial = new Set(document.querySelector(selector)?.getAnimations());
    function sample() {
      const animations = document.querySelector(selector)?.getAnimations();
      if (!animations?.some(a => !initial.has(a))) {
        requestAnimationFrame(sample);
        return;
      }
      for (const motion of animations) {
        motion.pause();
        motion.currentTime = Number(motion.effect!.getTiming().duration) * .25;
      }
    }
    requestAnimationFrame(sample);
  }, selector);
  await trigger();
  const surface = page.locator(selector);
  await expect.poll(() => surface.evaluateAll(nodes => {
    const node = nodes[0];
    if (!node) return false;
    const opacity = Number(getComputedStyle(node).opacity);
    return opacity > 0 && opacity < 1 && node.getAnimations().some(animation => animation.playState === "paused");
  })).toBe(true);
  return () => surface.evaluate(node => node.getAnimations().forEach(animation => animation.finish()));
}
