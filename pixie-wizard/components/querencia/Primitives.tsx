"use client";
import {useId,useRef,useEffect} from "react";
import type {ButtonHTMLAttributes,InputHTMLAttributes,ReactNode,SelectHTMLAttributes} from "react";
import {LayoutGroup,motion,useReducedMotion} from "motion/react";
import "./primitives.css";
export function Button({variant="secondary",size="md",className="",type="button",...props}:ButtonHTMLAttributes<HTMLButtonElement>&{variant?:"primary"|"secondary"|"ghost";size?:"sm"|"md"|"lg"}){return <button {...props} type={type} className={"q-button "+className} data-variant={variant} data-size={size}/>}
export function TextField({label,description,error,...props}:InputHTMLAttributes<HTMLInputElement>&{label:string;description?:string;error?:string}){const generated=useId(),id=props.id??generated;return <div className="q-field"><label htmlFor={id}>{label}</label><input {...props} id={id} aria-invalid={!!error||props["aria-invalid"]} aria-describedby={[props["aria-describedby"],description?id+"-hint":null,error?id+"-error":null].filter(Boolean).join(" ")||undefined}/>{description&&<small id={id+"-hint"}>{description}</small>}{error&&<small id={id+"-error"} className="q-error">{error}</small>}</div>}
export function Select({label,options,...props}:SelectHTMLAttributes<HTMLSelectElement>&{label:string;options:readonly {value:string;label:string}[]}){const generated=useId(),id=props.id??generated;return <div className="q-field"><label htmlFor={id}>{label}</label><select {...props} id={id}>{options.map(o=><option key={o.value} value={o.value}>{o.label}</option>)}</select></div>}
export function Checkbox({label,...props}:InputHTMLAttributes<HTMLInputElement>&{label:string}){return <label className="q-check"><input {...props} type="checkbox"/>{label}</label>}
export function Segmented<T extends string>({label,value,options,onChange}:{label:string;value:T;options:readonly {value:T;label:string}[];onChange:(v:T)=>void}){
 const id=useId(),reduce=useReducedMotion();
 const transition=reduce?{duration:0}:{type:"spring" as const,stiffness:420,damping:33,mass:.75};
 return <LayoutGroup id={id}><div className="q-segments" role="group" aria-label={label}>
  {options.map(option=><button type="button" key={option.value} aria-pressed={value===option.value} onClick={()=>onChange(option.value)}>
   {value===option.value&&<motion.span className="q-segment-indicator" layoutId="indicator" transition={transition} aria-hidden="true"/>}
   <span className="q-segment-label">{option.label}</span>
  </button>)}
 </div></LayoutGroup>
}
export function Status({kind="info",children}:{kind?:"success"|"warning"|"error"|"info";children:ReactNode}){return <span className="q-status" data-kind={kind}><i aria-hidden="true"/>{children}</span>}
export function Surface({title,heading:Heading="h3",description,actions,children}:{title:string;heading?:"h2"|"h3";description?:string;actions?:ReactNode;children:ReactNode}){return <section className="q-surface"><header><div><Heading>{title}</Heading>{description&&<p>{description}</p>}</div>{actions}</header>{children}</section>}
export function Stat({label,value,note,color}:{label:string;value:string;note?:string;color?:string}){return <div className="q-stat"><span>{color&&<i style={{background:color}} aria-hidden="true"/>}{label}</span><strong>{value}</strong>{note&&<small>{note}</small>}</div>}
export function Empty({title,description}:{title:string;description?:string}){return <div className="q-empty"><b>{title}</b>{description&&<p>{description}</p>}</div>}
export function Skeleton({height=32}:{height?:number}){return <div className="q-skeleton" aria-hidden="true" style={{height}}/>}
export function Modal({open,onClose,title,children}:{open:boolean;onClose:()=>void;title:string;children:ReactNode}){const ref=useRef<HTMLDialogElement>(null),id=useId();useEffect(()=>{const d=ref.current;if(!d)return;if(open&&!d.open)d.showModal();if(!open&&d.open)d.close()},[open]);return <dialog ref={ref} className="q-dialog" aria-labelledby={id} onCancel={e=>{e.preventDefault();onClose()}} onClose={onClose}><h3 id={id}>{title}</h3>{children}<div className="q-dialog-actions"><Button onClick={onClose}>Close</Button></div></dialog>}
