/** Persistence boundary. Real implementations MUST perform CAS atomically across instances. */
export type SealedSubscription={nonce:string;ciphertext:string};
export type DeviceRecord={revision:number;subscription:SealedSubscription|null;attempts:readonly number[];last:{at:number;result:string}|null;claim:string|null};
export interface SubscriptionRepository {
  get(owner:string):Promise<DeviceRecord>;
  compareAndSet(owner:string,expectedRevision:number,next:DeviceRecord):Promise<boolean>;
}
const blank=():DeviceRecord=>({revision:0,subscription:null,attempts:[],last:null,claim:null});
/** Demo only. Process restart loses enrollment and rate state. No DB. */
export class MemoryRepository implements SubscriptionRepository {
  #records=new Map<string,DeviceRecord>();
  async get(owner:string){return structuredClone(this.#records.get(owner)??blank());}
  async compareAndSet(owner:string,expectedRevision:number,next:DeviceRecord){
    const old=this.#records.get(owner)??blank();
    if(old.revision!==expectedRevision||next.revision!==expectedRevision+1)return false;
    this.#records.set(owner,structuredClone(next));return true;
  }
}
