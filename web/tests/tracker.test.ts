import {describe, expect, it} from 'vitest';
import {parseMark} from '../src/modules/tracker';

const occurredAt='2026-12-17T19:00:00.000Z';
const zone='Asia/Yekaterinburg';
const event={revision:0, occurredAt, zone, count:2};

describe('V02 · absolute progress on the original local day', () => {
  it('uses the supplied event time at midnight', () => {
    expect(parseMark(event, 3)).toEqual({count:2,localDay:'2026-12-18'});
    expect(parseMark({...event,occurredAt:'2026-12-17T18:59:59Z'}, 3).localDay).toBe('2026-12-17');
    expect(parseMark({...event,zone:'UTC'}, 3).localDay).toBe('2026-12-17');
  });
  it('accepts a correction and a one-touch assignment', () => {
    expect(parseMark({...event,count:1,revision:1},3).count).toBe(1);
    expect(parseMark({revision:2,occurredAt,zone,status:'done'},3).count).toBe(3);
    expect(parseMark({revision:3,occurredAt,zone,status:'undone'},3).count).toBe(0);
  });
  it.each([{count:-1},{count:4},{count:0.1},{count:'2'},{status:'done'}, {owner:'x'},
    {revision:0.1},{revision:-1},{occurredAt:'2026-02-29T10:00:00Z'},{occurredAt:'2026-01-01'},
    {zone:'bad'},{zone:'+03:00'}])('rejects malformed or ambiguous values %o', edit => {
    expect(()=>parseMark({...event,...edit},3)).toThrow('Request refused');
  });
});
