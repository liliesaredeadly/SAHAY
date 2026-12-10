import type {AnchorHTMLAttributes} from 'react';

// Browser fixture replaces only identity, Next navigation and workspace context.
export const account = () => document.cookie.match(/(?:^|; )fixture_account=([^;]+)/)?.[1] ?? '';
const router = {refresh:() => window.dispatchEvent(new Event('fixture-refresh'))};
export const useRouter = () => router;
export const useWorkspace = () => ({demo:false,profile:{id:account(),role:'citizen'}});
export const publicSupabaseEnv = () => ({url:location.origin,key:'synthetic-storage'});
export function createClient() {
  const session = () => account() ? {user:{id:account()},access_token:'fixture-token'} : null;
  return {auth:{
    getSession:async () => ({data:{session:session()}}),
    onAuthStateChange:(listener:(event:string,value:ReturnType<typeof session>) => void) => {
      const update = () => listener('SIGNED_IN',session());
      update();
      window.addEventListener('fixture-auth',update);
      return {data:{subscription:{unsubscribe:() => window.removeEventListener('fixture-auth',update)}}};
    },
  }};
}
export default function Link({prefetch,...props}:AnchorHTMLAttributes<HTMLAnchorElement> & {prefetch?:boolean}) {
  return <a {...props}/>;
}
