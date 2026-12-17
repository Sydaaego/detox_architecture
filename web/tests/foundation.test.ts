import { describe, expect, it, vi } from 'vitest';
import { createRegistry } from '../src/registry';
import { buildLabel, isReady } from '../src/server/status';

describe('registry', () => {
  const action = vi.fn(async () => 'ok');
  const profile = { id:'profile', enabled:true, actions:{confirm:action}, rows:['item'], flags:['pro'], admin:['people'], reminders:['weekly'] };
  const planner = { id:'planner', enabled:true, requires:['profile'] };
  it('resolves dependencies regardless of insertion order', async () => {
    const registry = createRegistry([planner,profile]);
    expect(registry.list('rows')).toEqual(['item']);
    expect(await registry.run('confirm',{})).toBe('ok');
  });
  it('cannot call disabled code', async () => {
    action.mockClear();
    const registry = createRegistry([{...profile,enabled:false}]);
    expect(registry.list('admin')).toEqual([]);
    await expect(registry.run('confirm',{})).rejects.toThrow();
    expect(action).not.toHaveBeenCalled();
  });
  for (const [name, modules] of Object.entries({
    duplicate:[profile,profile], action:[profile,{...planner, actions:{confirm:action}}],
    missing:[planner], off:[planner,{...profile,enabled:false}],
    circular:[planner,{...profile,requires:['planner']}],
    self:[{...profile,requires:['profile']}],
    row:[profile,{...planner,rows:['item']}],
    flag:[profile,{...planner,flags:['pro']}],
    admin:[profile,{...planner,admin:['people']}],
    reminder:[profile,{...planner,reminders:['weekly']}]
  })) it('rejects ' + name, () => expect(() => createRegistry(modules)).toThrow());
});
describe('operational state', () => {
  it('accepts a public build id', () => expect(buildLabel('m0.1')).toBe('m0.1'));
  it.each(['', 'x'.repeat(81), 'bad value', 'a/b', '\n', undefined])('rejects invalid build %s', value => {
    expect(() => buildLabel(value)).toThrow('HILING_BUILD');
  });
  it('requires a valid schema', async () => {
    expect(await isReady(async () => false)).toBe(false);
    expect(await isReady(async () => true)).toBe(true);
  });
  it('fails closed on db errors',async () => {
    expect(await isReady(async () => { throw Error('unavailable'); })).toBe(false);
  });
  it('bounds time to readiness', async () => {
    expect(await isReady(() => new Promise<boolean>(() => {}),10)).toBe(false);
  });
});
