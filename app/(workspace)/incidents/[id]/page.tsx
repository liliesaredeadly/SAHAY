import {DetailPage} from '../../../../components/detail-page';
export const metadata={title:'Incident review'};
export default async function Page({params}:{params:Promise<{id:string}>}){const {id}=await params;return <DetailPage id={id}/>;}
