import {AuthForm} from '../../components/auth-form';
export const metadata={title:'Sign in'};
export default async function Page({searchParams}:{searchParams:Promise<{error?:string|string[]}>}){
 const {error}=await searchParams;
 return <AuthForm mode="login" callbackFailed={error==='auth_callback'}/>;
}
