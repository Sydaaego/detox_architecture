type Action = (input: unknown) => Promise<unknown>;
type Kind = 'rows' | 'flags' | 'admin' | 'reminders';
export type ModuleSpec = Partial<Record<Kind, readonly string[]>> & {
  id: string;
  enabled: boolean;
  requires?: readonly string[];
  actions?: Readonly<Record<string,Action>>;
};

function insert<T>(map: Map<string,T>, id:string, value:T) {
  if (!/^[a-z][A-Za-z0-9._-]*$/.test(id) || map.has(id)) throw Error('Invalid or duplicate key: ' + id);
  map.set(id,value);
}

export function createRegistry(specs: readonly ModuleSpec[]) {
  const modules = new Map<string,ModuleSpec>();
  const entries = {rows:new Map<string,string>(), flags:new Map<string,string>(),
    admin:new Map<string,string>(), reminders:new Map<string,string>()};
  const actions = new Map<string,Action>();
  for (const spec of specs) insert(modules,spec.id,spec);
  const visiting = new Set<string>();
  const resolved = new Set<string>();
  function visit(id:string) {
    if (resolved.has(id)) return;
    const mod = modules.get(id);
    if (!mod?.enabled || visiting.has(id)) throw Error('Cannot resolve module: ' + id);
    visiting.add(id);
    mod.requires?.forEach(visit);
    for (const kind of Object.keys(entries) as Kind[]) {
      for (const key of mod[kind] ?? []) insert(entries[kind],key,id);
    }
    for (const [key, fn] of Object.entries(mod.actions ?? {})) insert(actions,key,fn);
    visiting.delete(id);
    resolved.add(id);
  }
  for (const spec of specs) if (spec.enabled) visit(spec.id);
  return {
    list(kind:Kind) { return [...entries[kind].keys()]; },
    async run(key:string, input:unknown) {
      const action = actions.get(key);
      if (!action) throw Error('Unavailable action');
      return action(input);
    }
  };
}

export const registry = createRegistry([]);
