import{Intake}from'../../../components/intake';
export const metadata={title:'Submit a source report'};
export default async function Page({searchParams}:{searchParams:Promise<{mode?:string}>}){const {mode}=await searchParams;return <Intake initialMode={mode==='media'?'media':mode==='bulk'?'bulk':'text'}/>;}
