import { describe, expect, it } from 'vitest';
import { applyPatch } from '../src/modules/interview/answers';
import { guidance } from '../src/modules/knowledge';
import { exercises, sources } from '../src/modules/knowledge/catalog';
import { styles } from '../src/modules/knowledge/psychology';

function profile(overrides:Record<string,unknown> = {}): Parameters<typeof guidance>[0] {
  const values = {
    urgent:false, exertionSymptoms:false, condition:false, medication:false, injury:false,
    pregnancy:['none'], cycleImpact:false, eatingConcern:false, foodAllergy:false, dietRestriction:false,
    goal:{category:'move',text:'private words'}, sleepHours:8, fatigue:'rested', activityDays:3,
    activityMinutes:45, activityIntensity:'light', availableDays:[4,2], availableMinutes:15, ...overrides,
  };
  const draft = applyPatch({revision:0,unresolved:[],facts:{}},
    Object.fromEntries(Object.entries(values).map(([k,value]) => [k,{state:'known',value}])));
  return {...draft, step:'I14', summaryToken:'private token', schemaVersion:1, versionId:'test',
    confirmed:true, eligibility:{movement:'eligible',nutrition:'eligible'}};
}

describe('educational movement samples', () => {
  for (const goal of ['move','routine','balance']) {
    for (const recent of [true,false]) {
      const history = recent ? 'recent' : 'start';
      const p = profile({goal:{category:goal,text:'private words'},...(!recent && {
        activityDays:0, activityMinutes:0, activityIntensity:'none'})});
      const examples = styles.map(style => guidance(p,{style}));
      it(goal+' '+history+' changes only support with style', () => {
        expect(new Set(examples.map(x => x.support)).size).toBe(3);
        expect(examples.every(x => x.exercises.length === 2)).toBe(true);
        expect(examples.map(x => x.exercises)).toEqual(styles.map(() => examples[0]!.exercises));
      });
      for (const style of styles) {
        it([goal,history,style].join('/'), () => {
          const g = guidance(p,{style});
          expect(g.status).toBe('sample');
          expect(g.days).toEqual(recent ? [2,4] : [2]);
          expect(g.ruleId).toBe(['sample-v1',goal,history,style,'base'].join('/'));
          expect(JSON.stringify(g)).not.toContain('private');
          expect(g).toEqual(guidance(p,{style}));
          expect(p.facts.availableDays!.value).toEqual([4,2]);
        });
      }
    }
  }

  it.each(['urgent','exertionSymptoms','condition','medication','injury','eatingConcern','pregnancy',
    'cycleImpact','sleepHours','fatigue','activityDays','activityMinutes','activityIntensity','availableDays','availableMinutes'])
    ('requires explicit %s regardless of cached eligibility', key => {
      const p = profile();
      p.facts[key]!.state='declined';
      expect(guidance(p).status).toBe('clarify');
      delete p.facts[key];
      expect(guidance(p).exercises).toEqual([]);
    });

  it.each(['urgent','exertionSymptoms','condition','medication','injury','eatingConcern','pregnancy'])
    ('stops for %s and a prior unresolved signal', key => {
      const p = profile({[key]:key === 'pregnancy' ? ['postpartum'] : true});
      expect(guidance(p).status).toBe(key === 'urgent' ? 'urgent' : 'review');
      expect(guidance({...profile(),unresolved:[key]}).exercises).toHaveLength(0);
    });

  it('ignores a stale profile, incomplete clearance, and out-of-scope goal', () => {
    const p = profile();
    expect(guidance({...p,confirmed:false}).exercises).toEqual([]);
    expect(guidance({...p,versionId:null}).exercises).toEqual([]);
    expect(guidance({...p,eligibility:{...p.eligibility,movement:'accessDenied'}}).exercises).toEqual([]);
    expect(guidance(profile({goal:{category:'food',text:'food'}})).exercises).toEqual([]);
    expect(guidance(profile({goal:{category:'other',text:'other'}})).exercises).toEqual([]);
  });

  it.each([{sleepHours:6},{fatigue:'tired'},{cycleImpact:true},{availableMinutes:6}])
    ('shortens choice for %j', values => {
      const g = guidance(profile(values));
      expect(g.load).toContain('1–2');
      expect(g.days).toHaveLength(1);
      expect(g.exercises).toHaveLength(1);
    });
  it.each([{fatigue:'exhausted'},{sleepHours:0},{availableMinutes:0},{availableDays:[]}])
    ('pauses for %j', values => {
      expect(guidance(profile(values))).toMatchObject({status:'pause',exercises:[],days:[],load:''});
    });

  it('filters supports, caps stress, and avoids treating activity as strength experience', () => {
    const p = profile({equipment:['wall']});
    expect(guidance(p).exercises.map(x=>x.id)).toEqual(['walk','push']);
    expect(guidance(profile()).exercises.map(x=>x.id)).toEqual(['walk','march']);
    const g = guidance(p,{stress:'high'});
    expect(g.reason).toContain('высокий стресс');
    expect(g.exercises.map(x=>x.id)).toEqual(['walk']);
    expect(guidance(profile({activityIntensity:'vigorous'})).load).toBe(guidance(profile()).load);
  });

  it('keeps reference-only cards traceable and marks missing expert review', () => {
    expect(Object.keys(exercises)).toHaveLength(12);
    for (const card of Object.values(exercises)) {
      expect(sources[card.source]).toMatch(/^https:\/\/www.nhs.uk/);
      expect(card.contraindications).toBeNull();
      expect(card.review).toBe('sample-only');
      expect(card.movement_pattern.length).toBeGreaterThan(0);
    }
  });
});
