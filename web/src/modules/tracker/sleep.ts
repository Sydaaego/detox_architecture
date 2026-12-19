import {randomUUID} from 'node:crypto';
import type {PoolClient} from 'pg';
import type {Privacy} from '../../server/privacy';
import {Denied, type authorize} from '../identity/access';
import {keys} from '../identity/proof';

const time = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
type Actor = Awaited<ReturnType<typeof authorize>>;
type Night = {bed:string;wake:string;minutes:number};
const minutesAt = (value:string) => Number(value.slice(0,2))*60 + Number(value.slice(3));

export async function sleepJournal(db:PoolClient, actor:Actor, privacy:Privacy, input?:Record<string,unknown>){
  const {userId,zone}=actor;
  if(!zone)throw new Denied(403);
  const {rows:[current]}=await db.query<{day:string}>(
    'SELECT (clock_timestamp() AT TIME ZONE $1)::date::text AS day',[zone]);
  const day=current!.day;
  const context=(id:string)=>({ownerId:userId,recordId:id,field:'profile' as const});
  if(input){
    keys(input,'bed','wake','day');
    const {bed,wake}=input;
    if(input.day!==day)throw new Denied(409);
    if(typeof bed!=='string'||typeof wake!=='string'||!time.test(bed)||!time.test(wake)||bed===wake)throw new Denied(422);
    // authorize holds the owner row lock. Reuse the identifier bound into the ciphertext.
    const {rows:[previous]}=await db.query<{id:string}>(
      'SELECT id FROM pilot.sleep_nights WHERE user_id=$1 AND wake_day=$2',[userId,day]);
    const id=previous?.id??randomUUID();
    const night:Night={bed,wake,minutes:(minutesAt(wake)+1440-minutesAt(bed))%1440};
    const sealed=await privacy.seal(context(id),JSON.stringify(night));
    await db.query('INSERT INTO pilot.sleep_nights(id,user_id,wake_day,sealed) VALUES ($1,$2,$3,$4) '+
      'ON CONFLICT (user_id,wake_day) DO UPDATE SET sealed=EXCLUDED.sealed',[id,userId,day,sealed]);
  }
  const {rows}=await db.query<{id:string;day:string;sealed:string}>(
    'SELECT id,wake_day::text AS day,sealed FROM pilot.sleep_nights WHERE user_id=$1 ORDER BY wake_day DESC LIMIT 7',[userId]);
  const nights=await Promise.all(rows.map(async row=>({
    day:row.day,...JSON.parse(await privacy.open(context(row.id),row.sealed)) as Night
  })));
  return {day,nights};
}
