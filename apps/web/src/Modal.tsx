import { useEffect, useId, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';

export function Modal({title,onClose,children,wide=false,className=''}:{title:string;onClose:()=>void;children:ReactNode;wide?:boolean;className?:string}) {
 const titleId=useId(); const container=useRef<HTMLDivElement>(null); const closeRef=useRef(onClose);closeRef.current=onClose;
 useEffect(()=>{
  const previous=document.activeElement as HTMLElement|null;
  const oldOverflow=document.body.style.overflow;document.body.style.overflow='hidden';
  const node=container.current;
  const elements=()=>Array.from(node?.querySelectorAll<HTMLElement>('button:not([disabled]),a[href],input:not([disabled]):not([type=hidden]),textarea:not([disabled]),select:not([disabled]),[tabindex="0"]')??[]).filter(element=>!element.hidden);
  (elements()[0]??node)?.focus();
  const handle=(event:KeyboardEvent)=>{
   if(event.key==='Escape'){event.preventDefault();event.stopPropagation();closeRef.current();}
   if(event.key==='Tab'){
    const all=elements(),first=all[0],last=all.at(-1);
    if(!first){event.preventDefault();node?.focus();return;}
    if(event.shiftKey&&document.activeElement===first){event.preventDefault();last?.focus();}
    else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}
   }
  };
  node?.addEventListener('keydown',handle);
  return ()=>{node?.removeEventListener('keydown',handle);document.body.style.overflow=oldOverflow;if(previous?.isConnected)previous.focus();};
 },[]);
 return <div className="modal-backdrop" onMouseDown={event=>{if(event.target===event.currentTarget)onClose();}}>
  <div ref={container} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} className={`modal ${wide?'wide':''} ${className}`}>
   <div className="dialog-head"><h2 id={titleId}>{title}</h2><button className="close" type="button" aria-label={`Close ${title.toLowerCase()}`} onClick={onClose}><X aria-hidden="true"/></button></div>
   {children}
  </div>
 </div>;
}
