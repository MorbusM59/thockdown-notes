import { useEffect, useState, type WheelEvent } from 'react';
import { subscribeTouchModifiers, touchModifiers } from '@thockdown/interaction/touchInput';

/** Whether Ctrl is held, by the keyboard or by a resting finger (touchInput.ts): tracked apart, so letting go of one does not clear the other. */
function useIsCtrlHeld(): boolean {
  const [isHeld, setIsHeld] = useState(false);
  useEffect(() => {
    let keyboardCtrl = false;
    const publish = () => setIsHeld(keyboardCtrl || touchModifiers().ctrlKey);
    const syncCtrlState = (event: KeyboardEvent) => {
      keyboardCtrl = event.ctrlKey;
      publish();
    };
    const clearCtrlState = () => {
      keyboardCtrl = false;
      publish();
    };

    window.addEventListener('keydown', syncCtrlState);
    window.addEventListener('keyup', syncCtrlState);
    window.addEventListener('blur', clearCtrlState);
    const unsubscribeTouch = subscribeTouchModifiers(publish);

    return () => {
      unsubscribeTouch();
      window.removeEventListener('keydown', syncCtrlState);
      window.removeEventListener('keyup', syncCtrlState);
      window.removeEventListener('blur', clearCtrlState);
    };
  }, []);
  return isHeld;
}

/**
 * The two strips that drag the scroll cage's boundaries, live only while Ctrl
 * is held. A component of its own so that a press of Ctrl renders these and
 * not the editor.
 */
export function BoundaryHandles({ isDragging, topHandleTopPx, bottomHandleTopPx, heightPx, onWheel, onGrabTop, onGrabBottom }: {
  isDragging: boolean;
  topHandleTopPx: number;
  bottomHandleTopPx: number;
  heightPx: number;
  onWheel: (event: WheelEvent<HTMLElement>) => void;
  onGrabTop: () => void;
  onGrabBottom: () => void;
}) {
  const isLive = useIsCtrlHeld() || isDragging;
  const handle = (topPx: number, onGrab: () => void) => (
    <div
      className="absolute left-0 right-0 z-20 bg-transparent cursor-ns-resize"
      style={{ top: topPx, height: heightPx, touchAction: 'none', pointerEvents: isLive ? 'auto' : 'none' }}
      data-typography-surface="edit"
      onWheel={onWheel}
      onPointerDown={(event) => { if (event.button === 0) onGrab(); }}
    />
  );
  return (
    <>
      {handle(topHandleTopPx, onGrabTop)}
      {handle(bottomHandleTopPx, onGrabBottom)}
    </>
  );
}
