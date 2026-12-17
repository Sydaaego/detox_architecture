import type {Prisma} from '../../generated/prisma/client';
import {fromPrisma, type PgBoss} from 'pg-boss';

type Event={id:string; topic:string; entityId:string; revision:number};

// Only called by a service with a registered queue inside its own write transaction.
export async function enqueue(tx:Prisma.TransactionClient, boss:PgBoss, event:Event) {
  const {id,topic,entityId,revision}=event;
  const {count}=await tx.outbox.createMany({data:[{id,topic,entityId,revision}],skipDuplicates:true});
  if(count===0) {
    const saved=await tx.outbox.findUniqueOrThrow({where:{topic_entityId_revision:{topic,entityId,revision}}});
    if(!saved.dispatchedAt) throw Error('Event has no job');
    return saved.id;
  }
  const job=await boss.send(topic,{eventId:id},{id,db:fromPrisma(tx)});
  if(job!==id) throw Error('Queue rejected event');
  await tx.outbox.update({where:{id},data:{dispatchedAt:new Date()}});
  return id;
}
