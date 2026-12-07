import type {Metadata} from 'next';
import './globals.css';
export const metadata:Metadata={title:{default:'SAHAY — A clearer picture. A human decision.',template:'%s · SAHAY'},description:'Source-first disaster response decision support. Distinct humanitarian needs, visible uncertainty and human judgment. Not an emergency service.',robots:{index:false,follow:false}};
export default function RootLayout({children}:{children:React.ReactNode}){return <html lang="en"><body>{children}</body></html>;}
