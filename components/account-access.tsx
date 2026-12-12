'use client';
import {createContext,useContext} from 'react';

export interface AccountAccess {signal:AbortSignal;reject:()=>void}
export const AccountAccessContext=createContext<AccountAccess|null>(null);
export const useAccountAccess=()=>useContext(AccountAccessContext);
