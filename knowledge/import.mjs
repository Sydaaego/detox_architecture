// Run offline with the snapshot documented in README.md. Nothing here enters the live picker.
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

const bytes = readFileSync(process.argv[2]);
const sha256 = createHash('sha256').update(bytes).digest('hex');
if (sha256 !== '11a126919fd0778c7fc9b696ecee9f003876bd854f830d9def5fe02727884755') {
  throw new Error('Снимок изменён. Проверьте происхождение, лицензию и разметку.');
}
const source = JSON.parse(bytes);
const records = new Map(source.map(entry => [entry.id,entry]));
if (source.length !== records.size) throw new Error('Повтор идентификатора');
const drafts = [
  ['Ankle_Circles','Вращения стопой у опоры','ankle-rotation','support'],
  ['Arm_Circles','Круги руками','arm-rotation','standing'],
  ['Bodyweight_Squat','Приседание без отягощения','squat','standing'],
  ['Butt_Lift_Bridge','Ягодичный мост','hip-extension','floor'],
  ['Calf_Stretch_Hands_Against_Wall','Растяжка икр с опорой на стену','calf-stretch','wall'],
  ['Cat_Stretch','Кошка на четвереньках','spinal-flexion','floor'],
  ['Dead_Bug','Мёртвый жук','anti-extension','floor'],
  ['Plank','Планка на предплечьях','anti-extension','floor'],
  ['Pushups','Отжимания от пола','horizontal-push','floor'],
  ['Shoulder_Circles','Круги плечами','shoulder-roll','seated-or-standing'],
  ['Standing_Lateral_Stretch','Боковая растяжка стоя','lateral-flexion','standing'],
  ['Standing_Hip_Circles','Круги тазом стоя','hip-rotation','standing'],
];
const review = drafts.map(([id,name,movement_pattern,space]) => {
  const { level, category, primaryMuscles, equipment } = records.get(id);
  return { id,name,movement_pattern,space,level,category,primaryMuscles,equipment,contraindications:null };
});
console.log(JSON.stringify({sha256, count:source.length, status:'needs-review',review},null,2));
