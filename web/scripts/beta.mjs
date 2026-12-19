import {Client} from 'pg';
import {randomBytes,createHash} from 'node:crypto';
export async function administer(db,command,id) {
  await db.query('BEGIN');
  try {
    await db.query('LOCK TABLE identity.beta_invites IN EXCLUSIVE MODE');
    let result;
    if(command==='issue'){
      await db.query('UPDATE identity.beta_invites SET revoked_at=now() WHERE revoked_at IS NULL AND coalesce(expires_at,claim_before)<=now()');
      const token=randomBytes(32).toString('base64url');
      const {rows}=await db.query(`INSERT INTO identity.beta_invites(slot,token_hash)
        SELECT seat,$1 FROM generate_series(1,5) seat WHERE NOT EXISTS
        (SELECT FROM identity.beta_invites WHERE slot=seat AND revoked_at IS NULL)
        ORDER BY seat LIMIT 1 RETURNING id,claim_before`,[createHash('sha256').update(token).digest('hex')]);
      if(!rows.length)throw Error('limit');
      result={...rows[0],token};
    } else if(command==='revoke'){
      const {rows}=await db.query('UPDATE identity.beta_invites SET revoked_at=now() WHERE id=$1 AND revoked_at IS NULL RETURNING user_id',[id]);
      if(!rows.length)throw Error('unknown');
      await db.query('UPDATE identity.sessions SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL',[rows[0].user_id]);
      result={revoked:true};
    } else if(command==='list'){
      result=(await db.query(`SELECT id,slot,claimed_at,coalesce(expires_at,claim_before) AS until
        FROM identity.beta_invites WHERE revoked_at IS NULL AND coalesce(expires_at,claim_before)>now() ORDER BY slot`)).rows;
    } else throw Error('command');
    await db.query('COMMIT');
    return result;
  }catch(e){await db.query('ROLLBACK');throw e;}
}
if(import.meta.main){
  const [, ,command,id]=process.argv;
  if(!process.env.HILING_OPERATOR_URL || (command==='issue' && !process.stdout.isTTY))
    throw Error('Use an operator connection and a private terminal');
  const db=new Client({connectionString:process.env.HILING_OPERATOR_URL});
  try {await db.connect();console.log(await administer(db,command,id));}
  catch {console.error('Не выполнено. Проверьте права, свободные места и ID через list.');process.exitCode=1;}
  finally {await db.end();}
}
