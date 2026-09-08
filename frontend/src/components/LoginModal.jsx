import { useEffect, useRef } from 'react';
import AuthPage from './AuthPage';

export default function LoginModal({ onClose }) {
  const dialog = useRef(null);
  useEffect(() => {
    const element = dialog.current;
    const previous = document.activeElement;
    const overflow = document.body.style.overflow;
    element.showModal();
    document.body.style.overflow = 'hidden';
    return () => {
      element.close();
      document.body.style.overflow = overflow;
      previous?.focus();
    };
  }, []);
  return <dialog ref={dialog} className="auth-dialog" aria-label="ShortsCraft account access" onCancel={onClose} onClick={e => { if (e.target === e.currentTarget) onClose(); }}><AuthPage embedded onClose={onClose} onSuccess={onClose} /></dialog>;
}
