import {createCipheriv,createDecipheriv,hkdfSync,randomBytes} from 'node:crypto';
import {Privacy,type KeyProvider} from './index';

// A local wrapping key for the isolated, synthetic pilot only. Never a fallback for KMS.
export function pilotServices(seed:Buffer,origin:string){
  if(seed.length!==32||!(origin==='https://129.101.114.225'||/^http:\/\/127\.0\.0\.1:[1-9]\d{3,4}$/.test(origin)))throw Error('Invalid pilot configuration');
  const derive=(purpose:string)=>Buffer.from(hkdfSync('sha256',seed,'hiling/pilot/v1',purpose,32));
  const kek=derive('wrap');
  const kms:KeyProvider={
    async generate(keyId,context){
      const key=randomBytes(32),iv=randomBytes(12);
      const encrypt=createCipheriv('aes-256-gcm',kek,iv);
      encrypt.setAAD(context);
      const ciphertext=Buffer.concat([iv,encrypt.update(key),encrypt.final(),encrypt.getAuthTag()]).toString('base64');
      return {key,wrapped:{keyId,versionId:'v1',ciphertext}};
    },
    async decrypt({keyId,versionId,ciphertext},context){
      const raw=Buffer.from(ciphertext,'base64');
      if(keyId!=='pilot'||versionId!=='v1'||raw.length!==60)throw Error('Invalid pilot key');
      const decrypt=createDecipheriv('aes-256-gcm',kek,raw.subarray(0,12));
      decrypt.setAAD(context);
      decrypt.setAuthTag(raw.subarray(44));
      return Buffer.concat([decrypt.update(raw.subarray(12,44)),decrypt.final()]);
    }
  };
  return {origin,ip:'127.0.0.1',pilot:derive('login'),
    privacy:new Privacy({kms,keyId:'pilot',indexes:[{version:'v1',key:derive('index')}]})};
}
