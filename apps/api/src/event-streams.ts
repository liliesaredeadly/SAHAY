import {AppError} from './errors';

interface Sink {write:(chunk:string)=>boolean;close:()=>void}
interface Subscription {session:string;ip:string;sink:Sink|null;latest:number;expiry:ReturnType<typeof setTimeout>;released:boolean}
interface Group {items:Set<Subscription>;timer:ReturnType<typeof setInterval>|null;busy:boolean}
interface Limits {perSession?:number;perIp?:number;total?:number;lifetimeMs?:number}

/** Process-local bounds are deliberate: every exposed replica must enforce them. */
export class EventStreams {
  private groups=new Map<string,Group>();
  private ips=new Map<string,number>();
  private count=0;
  private closed=false;
  private limits:Required<Limits>;
  constructor(private revision:(session:string)=>Promise<number>,limits:Limits={}) {
    this.limits={perSession:5,perIp:10,total:100,lifetimeMs:5*60_000,...limits};
  }
  acquire(session:string,ip:string) {
    const existing=this.groups.get(session);
    if(this.closed || this.count>=this.limits.total || (existing?.items.size??0)>=this.limits.perSession ||
      (this.ips.get(ip)??0)>=this.limits.perIp)throw new AppError('STREAM_LIMIT','Live update connection limit reached. Retry shortly.',429);
    const group=existing??{items:new Set<Subscription>(),timer:null,busy:false};
    this.groups.set(session,group);this.ips.set(ip,(this.ips.get(ip)??0)+1);this.count++;
    const item:Subscription={session,ip,sink:null,latest:-1,released:false,
      expiry:setTimeout(()=>release(),this.limits.lifetimeMs)};
    group.items.add(item);
    const release=()=>{
      if(item.released)return;
      item.released=true;clearTimeout(item.expiry);group.items.delete(item);this.count--;
      const n=(this.ips.get(ip)??1)-1;if(n)this.ips.set(ip,n);else this.ips.delete(ip);
      if(!group.items.size){if(group.timer)clearInterval(group.timer);this.groups.delete(session);}
      item.sink?.close();
    };
    const start=(sink:Sink)=>{
      if(item.sink)throw Error('Stream already started.');
      if(item.released){sink.close();return release;}
      item.sink=sink;
      // Flush every accepted stream immediately, even while its shared poll is busy.
      try{if(!sink.write(': connected\n\n')){release();return release;}}catch{release();return release;}
      const send=async()=>{
        if(group.busy || !group.items.size)return;
        group.busy=true;
        try {
          const value=await this.revision(session);
          for(const target of [...group.items]) {
            if(target.released||!target.sink)continue;
            const chunk=target.latest===value?': heartbeat\n\n':'id: '+value+'\nevent: reports\ndata: '+JSON.stringify({revision:value})+'\n\n';
            target.latest=value;
            try {if(!target.sink.write(chunk))this.releaseItem(target);}catch{this.releaseItem(target);}
          }
        }catch{for(const target of [...group.items])this.releaseItem(target);}
        finally{group.busy=false;}
      };
      if(!group.timer){group.timer=setInterval(()=>void send(),2500);group.timer.unref?.();void send();}
      return release;
    };
    // Releasing through the subscription also handles shared poll failures and shutdown.
    this.releases.set(item,release);
    return {start,release};
  }
  private releases=new WeakMap<Subscription,()=>void>();
  private releaseItem(item:Subscription){this.releases.get(item)?.();}
  close(){this.closed=true;for(const group of [...this.groups.values()])for(const item of [...group.items])this.releaseItem(item);}
}
