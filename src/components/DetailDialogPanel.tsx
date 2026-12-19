import type { CSSProperties, PropsWithChildren } from 'react';
import './detailDialogScroll.css';

/**
 * Use direct ds-detail-dialog-header and ds-detail-dialog-body children.
 * A wide dialog scrolls its body; a compact dialog scrolls header and body together.
 */
export function DetailDialogPanel({ children, style }: PropsWithChildren<{ style?: CSSProperties }>) {
  return (
    <div
      className="ds-modal-panel ds-detail-dialog ds-detail-dialog-scroll-safe max-w-6xl"
      style={style}
      onMouseDown={(event) => event.stopPropagation()}
    >
      {children}
    </div>
  );
}
