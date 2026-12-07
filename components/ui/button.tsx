import { forwardRef, type ButtonHTMLAttributes } from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from './utils';
export const buttonVariants=cva('ui-button',{variants:{variant:{default:'ui-button-primary',secondary:'ui-button-secondary',outline:'ui-button-outline',ghost:'ui-button-ghost',destructive:'ui-button-danger'},size:{default:'',sm:'ui-button-sm',lg:'ui-button-lg',icon:'ui-button-icon'}},defaultVariants:{variant:'default',size:'default'}});
export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement>,VariantProps<typeof buttonVariants>{asChild?:boolean}
export const Button=forwardRef<HTMLButtonElement,ButtonProps>(({className,variant,size,asChild=false,...props},ref)=>{const Component=asChild?Slot:'button';return <Component className={cn(buttonVariants({variant,size}),className)} ref={ref} {...props}/>;});
Button.displayName='Button';
