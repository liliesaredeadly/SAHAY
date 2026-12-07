'use client';
import {useEffect,useId,useRef,type ReactNode} from 'react';
import {X} from 'lucide-react';
import {Button} from './ui/button';
export function Modal({title,onClose,children,wide=false}:{title:string;onClose:()=>void;children:ReactNode;wide?:boolean}){
 const id=useId(),container=useRef<HTMLDivElement>(null),close=useRef(onClose);close.current=onClose;
 useEffect(()=>{const previous=document.activeElement as HTMLElement|null,oldOverflow=document.body.style.overflow,node=container.current;document.body.style.overflow='hidden';
  const focusables=()=>Array.from(node?.querySelectorAll<HTMLElement>('button:not([disabled]),a[href],input:not([disabled]):not([type=hidden]),textarea:not([disabled]),select:not([disabled]),[tabindex="0"]')??[]);
  (focusables()[0]??node)?.focus();
  const key=(event:KeyboardEvent)=>{if(event.key==='Escape'){event.preventDefault();event.stopPropagation();close.current();}if(event.key==='Tab'){const all=focusables(),first=all[0],last=all.at(-1);if(event.shiftKey&&document.activeElement===first){event.preventDefault();last?.focus();}else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first?.focus();}}};
  node?.addEventListener('keydown',key);return()=>{node?.removeEventListener('keydown',key);document.body.style.overflow=oldOverflow;if(previous?.isConnected)previous.focus();};
 },[]);
 return <div className="modal-overlay" onMouseDown={event=>{if(event.target===event.currentTarget)onClose();}}><div ref={container} role="dialog" aria-modal="true" aria-labelledby={id} tabIndex={-1} className={`modal-dialog ${wide?'wide':''}`}><div className="modal-head"><h2 id={id}>{title}</h2><Button type="button" variant="ghost" size="icon" aria-label={`Close ${title.toLowerCase()}`} onClick={onClose}><X aria-hidden="true"/></Button></div>{children}</div></div>;
}
