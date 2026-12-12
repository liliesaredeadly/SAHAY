'use client';
import Link from 'next/link';
export default function Error({retry}:{error:unknown;retry:()=>void}){return <main className="empty-state"><h1>This page could not be loaded.</h1><p>Your saved reports and decisions remain in the workspace. Check your connection and try again.</p><button type="button" onClick={()=>retry()}>Try again</button> <Link href="/">Return home</Link></main>;}
