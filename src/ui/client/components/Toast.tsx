/**
 * @file Toast.tsx
 * @description 轻提示：从底部弹出的小纸条，左边是一个表情小人。
 * 成功提示 4 秒后自己消失；出错提示会一直留着，直到你点「知道了」。
 */

import { useEffect } from 'react';
import { Buddy } from './Buddy.tsx';

export interface ToastMessage {
  readonly id: number;
  readonly message: string;
  readonly type: 'error' | 'success';
}

export function Toast({ toast, onClose }: { toast: ToastMessage | null; onClose: () => void }) {
  useEffect(() => {
    if (!toast || toast.type === 'error') {
      return;
    }
    const timer = window.setTimeout(onClose, 4200);
    return () => window.clearTimeout(timer);
  }, [toast, onClose]);

  if (!toast) {
    return null;
  }
  const isError = toast.type === 'error';
  return (
    <div className={`cz-toast ${isError ? 'is-error' : 'is-success'}`} role="status" key={toast.id}>
      <Buddy roleOrStage="PM_AGENT" mood={isError ? 'alert' : 'celebrating'} size={40} />
      <span className="cz-toast-text">
        <strong>{isError ? '哎呀，没成功' : '好嘞'}</strong>
        <span>{toast.message}</span>
      </span>
      <button type="button" onClick={onClose}>
        {isError ? '知道了' : '×'}
      </button>
      {!isError ? <i className="cz-toast-timer" aria-hidden="true" /> : null}
    </div>
  );
}
