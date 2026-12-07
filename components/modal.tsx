'use client';

import {useEffect, useId, useRef, type ReactNode} from 'react';
import {X} from 'lucide-react';
import {Button} from './ui/button';

export function Modal({title, onClose, children, wide = false}: {
  title: string; onClose: () => void; children: ReactNode; wide?: boolean;
}) {
  const titleId = useId();
  const ref = useRef<HTMLDialogElement>(null);
  const startedOutside = useRef(false);

  useEffect(() => {
    const dialog = ref.current;
    const previous = document.activeElement;
    dialog?.showModal();
    return () => {
      dialog?.close();
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus({preventScroll: true});
    };
  }, []);

  function outside(event: React.MouseEvent<HTMLDialogElement>) {
    if (event.target !== event.currentTarget) return false;
    const {left, top, right, bottom} = event.currentTarget.getBoundingClientRect();
    return event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom;
  }

  return <dialog ref={ref} aria-labelledby={titleId} className={'modal-dialog native-dialog' + (wide ? ' wide' : '')}
    onCancel={event => {event.preventDefault(); event.stopPropagation(); onClose();}}
    onMouseDown={event => {startedOutside.current = outside(event);}}
    onClick={event => {if (startedOutside.current && outside(event)) onClose();}}>
    <div className="modal-head"><h2 id={titleId}>{title}</h2>
      <Button type="button" variant="ghost" size="icon" aria-label={'Close ' + title.toLowerCase()} onClick={onClose}><X aria-hidden="true"/></Button>
    </div>{children}
  </dialog>;
}
