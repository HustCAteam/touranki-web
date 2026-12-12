import { useEffectEvent, useLayoutEffect, type RefObject } from "react";

/** Wait for the surface, never its live contents. Reopening revokes this dismissal. */
export function useExitMotion(ref: RefObject<HTMLElement | null>, closing: boolean, onExit: () => void) {
  const finish = useEffectEvent(onExit);
  useLayoutEffect(() => {
    if (!closing) return;
    const motion = ref.current!.getAnimations();
    if (!motion.length) {
      finish();
      return;
    }
    let current = true;
    void Promise.allSettled(motion.map(animation => animation.finished)).then(() => {
      if (current) finish();
    });
    return () => { current = false; };
  }, [closing, ref]);
}
