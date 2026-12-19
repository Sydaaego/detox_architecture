// Isolated, single-process acceptance rig. No network client or production budget.
export type Policy=Readonly<{approved:boolean,region:string,processor:string,model:string,revision:string,budget:number}>;
type Reply={status:number,complete:boolean,cost:number,body:string};
type Transport=(input:{role:'daily',model:string,candidates:string[]},signal:AbortSignal)=>Promise<Reply>;
export class TrialGateway {
  #policy:Policy;
  #seen=new Set<string>();
  #remaining:number;
  #disabled=false;
  get remaining(){return this.#remaining;}
  constructor(private live:()=>Policy,approved:Policy,private transport:Transport,private timeout=1000){
    this.#policy=Object.freeze({...approved});
    this.#remaining=Number.isSafeInteger(approved.budget)?Math.max(0,approved.budget):0;
  }
  private allowed(){
    const p=this.live(),a=this.#policy;
    return !this.#disabled&&a.approved===true&&p.approved===true&&p.region==='RU'&&p.region===a.region&&
      !!p.processor.trim()&&p.processor===a.processor&&!!p.model.trim()&&p.model===a.model&&
      !!p.revision.trim()&&p.revision===a.revision&&p.budget===a.budget;
  }
  async run(id:string,reserve:number,input:unknown,permitted:()=>boolean){
    if(!this.allowed())return 'off';
    if(!permitted())return 'revoked';
    if(this.#seen.has(id))return 'duplicate';
    if(!input||typeof input!=='object'||Object.keys(input).sort().join(',')!=='candidates,role'||
      !('role' in input)||input.role!=='daily'||!('candidates' in input)||!Array.isArray(input.candidates)||
      input.candidates.length!==1||input.candidates[0]!=='checkIn')return 'invalid';
    if(!Number.isSafeInteger(reserve)||reserve<=0||reserve>this.#remaining)return 'budget';
    this.#seen.add(id);
    this.#remaining-=reserve;
    const controller=new AbortController();
    let timer:ReturnType<typeof setTimeout>|undefined;
    try{
      const response=await Promise.race([
        this.transport({role:'daily',model:this.#policy.model,candidates:['checkIn']},controller.signal),
        new Promise<never>((_,fail)=>{timer=setTimeout(()=>{controller.abort();fail(Error('timeout'));},this.timeout);})
      ]);
      if(response.status===401||response.status===403)this.#disabled=true;
      if(response.status!==200)return 'http'+response.status;
      if(!Number.isSafeInteger(response.cost)||response.cost<0||response.cost>reserve){
        this.#disabled=true;return 'uncertain';
      }
      this.#remaining+=reserve-response.cost;
      if(!this.allowed()||!permitted())return 'revoked';
      // A tiny closed grammar also rejects duplicate keys and partial streams.
      if(response.complete!==true||typeof response.body!=='string'||response.body.length>128||
        !/^\s*\{\s*"choice"\s*:\s*"checkIn"\s*\}\s*$/.test(response.body))return 'invalid';
      return 'checkIn';
    }catch{return 'uncertain';}
    finally{clearTimeout(timer);}
  }
}
