import {NextResponse} from 'next/server';
export function GET(){return NextResponse.json({ok:true,service:'SAHAY',mode:'decision-support-prototype'},{headers:{'Cache-Control':'no-store'}});}
