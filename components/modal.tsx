'use client';

import {useEffect, useId, useRef, type ReactNode} from 'react';
import {X} from 'lucide-react';
import {Button} from './ui/button';

export function Modal({title, onClose, children, wide = false, locationPicker = false}: {
  title: string; onClose: () => void; children: ReactNode; wide?: boolean; locationPicker?:boolean;
}) {
  const titleId = useId();
  const ref = useRef<HTMLDialogElement>(null);
  const startedOutside = useRef(false);

  useEffect(() => {
    const dialog = ref.current;
    const previous = document.activeElement;
    if(locationPicker && previous instanceof HTMLElement && dialog) {
      const rect=previous.getBoundingClientRect();
      dialog.style.setProperty('--anchor-left',Math.max(16,Math.min(rect.left,window.innerWidth-496))+'px');
      dialog.style.setProperty('--anchor-top',Math.max(12,Math.min(rect.bottom+8,window.innerHeight*0.2))+'px');
    }
    dialog?.showModal();
    return () => {
      dialog?.close();
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus({preventScroll: true});
    };
  }, [locationPicker]);

  function outside(event: React.MouseEvent<HTMLDialogElement>) {
    if (event.target !== event.currentTarget) return false;
    const {left, top, right, bottom} = event.currentTarget.getBoundingClientRect();
    return event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom;
  }

  return <dialog ref={ref} aria-labelledby={titleId} className={'modal-dialog native-dialog' + (wide ? ' wide' : '')+(locationPicker?' location-dialog':'')}
    onCancel={event => {event.preventDefault(); event.stopPropagation(); onClose();}}
    onMouseDown={event => {startedOutside.current = outside(event);}}
    onClick={event => {if (startedOutside.current && outside(event)) onClose();}}>
    <div className="modal-head"><h2 id={titleId}>{title}</h2>
      <Button type="button" variant="ghost" size="icon" aria-label={'Close ' + title.toLowerCase()} onClick={onClose}><X aria-hidden="true"/></Button>
    </div>{children}
  </dialog>;
}
