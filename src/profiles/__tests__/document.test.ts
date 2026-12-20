import { FakeDesktop } from '../../relay/fakeControls';
import {
  allFast,
  applyDraft,
  changeCount,
  deleteProfile,
  documentToSave,
  duplicateProfile,
  EMPTY_DRAFT,
  followedFallbacks,
  newProfile,
  seedDocument,
  profileNames,
  routeOf,
  validateDocument,
  workflowOf,
  type Draft,
} from '../document';

type Rec = Record<string, unknown>;
const read = (): Rec => JSON.parse(JSON.stringify(new FakeDesktop().profiles)) as Rec;

describe('round trip', () => {
  it('read, no edits: the document to save is value-identical to what was read', () => {
    const doc = read();
    const text = JSON.stringify(doc);
    for (const name of profileNames(doc)) expect(documentToSave(doc, name, EMPTY_DRAFT)).toBe(text);
    // The document itself was not touched.
    expect(JSON.stringify(doc)).toBe(text);
  });

  it('an edit changes that field only: unknown keys, agents and fields stay as read, in order', () => {
    const doc = read();
    const draft: Draft = { ...EMPTY_DRAFT, routes: { orchestrator: { thinking: 'high' } } };
    const saved = JSON.parse(documentToSave(doc, 'balanced', draft)) as Rec;
    const expected = read();
    ((expected.profiles as Rec).balanced as Rec).orchestrator = { model: 'claude-sonnet-4-5', thinking: 'high' };
    expect(JSON.stringify(saved)).toBe(JSON.stringify(expected));
    expect(saved.teamNotes).toEqual({ owner: 'platform', since: 3 });
    expect(((saved.profiles as Rec).balanced as Rec)['future-agent']).toEqual({ model: 'openai/gpt-5', thinking: 'high', budget: { tokens: 5000 } });
  });

  it('a field of a route the app doesn’t know survives a change to that route', () => {
    const doc = read();
    const saved = JSON.parse(documentToSave(doc, 'balanced', { ...EMPTY_DRAFT, routes: { 'future-agent': { model: 'openai/gpt-5-mini' } } })) as Rec;
    expect(((saved.profiles as Rec).balanced as Rec)['future-agent']).toEqual({ model: 'openai/gpt-5-mini', thinking: 'high', budget: { tokens: 5000 } });
  });

  it('a legacy string route becomes an object only when edited; clearing a plain route removes it', () => {
    const doc = read();
    ((doc.profiles as Rec).fast as Rec).worker = 'anthropic/claude-opus';
    const untouched = JSON.parse(documentToSave(doc, 'fast', { ...EMPTY_DRAFT, routes: { orchestrator: { thinking: 'high' } } })) as Rec;
    expect(((untouched.profiles as Rec).fast as Rec).worker).toBe('anthropic/claude-opus');
    const edited = JSON.parse(documentToSave(doc, 'fast', { ...EMPTY_DRAFT, routes: { worker: { thinking: 'low' } } })) as Rec;
    expect(((edited.profiles as Rec).fast as Rec).worker).toEqual({ model: 'anthropic/claude-opus', thinking: 'low' });
    const cleared = JSON.parse(documentToSave(doc, 'balanced', { ...EMPTY_DRAFT, routes: { scout: { model: null } } })) as Rec;
    expect('scout' in ((cleared.profiles as Rec).balanced as Rec)).toBe(false);
    // A route with fields of its own keeps them when its known fields are cleared.
    const kept = JSON.parse(documentToSave(doc, 'balanced', { ...EMPTY_DRAFT, routes: { 'future-agent': { model: null, thinking: null } } })) as Rec;
    expect(((kept.profiles as Rec).balanced as Rec)['future-agent']).toEqual({ budget: { tokens: 5000 } });
  });

  it('reads a route as the desktop normalizes it (effort aliases thinking, a string is a model)', () => {
    expect(routeOf({ model: 'a/b', effort: 'low', tier: 'fast' })).toEqual({ model: 'a/b', thinking: 'low', tier: 'fast' });
    expect(routeOf('x/y')).toEqual({ model: 'x/y', thinking: null, tier: null });
    expect(routeOf({})).toEqual({ model: null, thinking: null, tier: null });
  });
});

describe('workflow (store.rs put_workflow, to_json)', () => {
  it('writes the mode always and Controlled Engineering only while on; defaults remove the entry and an empty map', () => {
    const doc = read();
    expect(workflowOf(doc, 'deep')).toEqual({ mode: 'full-delegation', controlled: false });
    const on = JSON.parse(documentToSave(doc, 'balanced', { ...EMPTY_DRAFT, mode: 'organic', controlled: true })) as Rec;
    expect((on.workflow as Rec).balanced).toEqual({ orchestratorMode: 'organic', controlledEngineering: true });
    const off = JSON.parse(documentToSave(doc, 'deep', { ...EMPTY_DRAFT, mode: 'organic' })) as Rec;
    expect('workflow' in off).toBe(false);
    // Unknown keys of an entry survive.
    ((doc.workflow as Rec).deep as Rec).note = 'keep';
    const kept = JSON.parse(documentToSave(doc, 'deep', { ...EMPTY_DRAFT, controlled: true })) as Rec;
    expect((kept.workflow as Rec).deep).toEqual({ orchestratorMode: 'full-delegation', note: 'keep', controlledEngineering: true });
  });
});

describe('validation before anything is sent', () => {
  it('refuses a model id, a level or a tier Gentle Shell would refuse', () => {
    const doc = read();
    expect(() => documentToSave(doc, 'balanced', { ...EMPTY_DRAFT, routes: { orchestrator: { model: 'bad model' } } })).toThrow(/Custom model id must be one provider\/model line/);
    expect(() => documentToSave(doc, 'balanced', { ...EMPTY_DRAFT, routes: { orchestrator: { thinking: 'ultra' } } })).toThrow(/effort/);
    expect(() => documentToSave(doc, 'balanced', { ...EMPTY_DRAFT, routes: { orchestrator: { tier: 'turbo' } } })).toThrow(/tier/);
    expect(validateDocument(doc)).toBeNull();
    expect(validateDocument({ ...doc, version: 2 })).toMatch(/version 1/);
    expect(validateDocument({ ...doc, kind: 'other' })).toMatch(/gentle-pi\.agent_model_profiles/);
  });
});

describe('profile edits that write the store (store.rs)', () => {
  it('New adds an empty profile, refusing a bad or taken name with the desktop’s words', () => {
    const doc = read();
    const next = newProfile(doc, 'review-heavy');
    expect(((next.profiles as Rec)['review-heavy'] as Rec)).toEqual({});
    expect(profileNames(next)).toEqual(['balanced', 'deep', 'fast', 'review-heavy']);
    expect(() => newProfile(doc, 'deep')).toThrow('Profile already exists: deep.');
    expect(() => newProfile(doc, 'bad name')).toThrow(/Invalid profile name: "bad name"/);
    expect(() => newProfile(doc, 'constructor')).toThrow(/Invalid profile name/);
    expect(() => newProfile(doc, '')).toThrow('No profile created: no name entered.');
  });

  it('Duplicate copies the routing and the workflow, "<name>-copy" when no name is given', () => {
    const doc = read();
    const next = duplicateProfile(doc, 'deep', '');
    expect((next.profiles as Rec)['deep-copy']).toEqual((doc.profiles as Rec).deep);
    expect((next.workflow as Rec)['deep-copy']).toEqual({ orchestratorMode: 'full-delegation' });
  });

  it('Delete removes the profile and its workflow, never the active one', () => {
    const doc = read();
    const next = deleteProfile(doc, 'deep');
    expect(profileNames(next)).toEqual(['balanced', 'fast']);
    expect('workflow' in next).toBe(false);
    expect(next.teamNotes).toEqual({ owner: 'platform', since: 3 });
    expect(() => deleteProfile(doc, 'balanced')).toThrow('Profile balanced is active. Apply another profile before deleting it.');
  });
});

describe('the draft', () => {
  it('counts the changed fields as the desktop does', () => {
    const doc = read();
    expect(changeCount(doc, 'balanced', EMPTY_DRAFT)).toBe(0);
    expect(changeCount(doc, 'balanced', { ...EMPTY_DRAFT, routes: { orchestrator: { thinking: 'medium' } } })).toBe(0);
    expect(changeCount(doc, 'balanced', { ...EMPTY_DRAFT, routes: { orchestrator: { thinking: 'high', model: 'gpt-5' } }, mode: 'full-delegation' })).toBe(3);
  });

  it('All Fast sets Fast on the compatible OpenAI routes only', () => {
    const doc = read();
    ((doc.profiles as Rec).fast as Rec).coder = { model: 'openai/gpt-6-sol' };
    const draft = allFast(doc, 'fast', EMPTY_DRAFT, ['orchestrator', 'coder', 'scout']);
    expect(draft?.routes).toEqual({ coder: { tier: 'fast' } });
    expect(allFast(doc, 'deep', EMPTY_DRAFT, ['orchestrator'])).toBeNull();
    expect(((applyDraft(doc, 'fast', draft!).profiles as Rec).fast as Rec).coder).toEqual({ model: 'openai/gpt-6-sol', tier: 'fast' });
  });
});

describe('a save only edits a profile that is in the document it is based on', () => {
  it('refuses to create a profile that is not there (creating is New’s job)', () => {
    const doc = read();
    delete (doc.profiles as Rec).deep;
    const before = JSON.stringify(doc);
    expect(() => documentToSave(doc, 'deep', { ...EMPTY_DRAFT, routes: { orchestrator: { thinking: 'low' } } })).toThrow('Profile does not exist: deep.');
    expect(() => applyDraft(doc, 'deep', { ...EMPTY_DRAFT, mode: 'full-delegation' })).toThrow('Profile does not exist: deep.');
    expect(JSON.stringify(doc)).toBe(before);
  });

  it('refuses a profile that is not a routing object', () => {
    const doc = read();
    (doc.profiles as Rec).odd = 'anthropic/claude';
    expect(() => applyDraft(doc, 'odd', { ...EMPTY_DRAFT, routes: { scout: { thinking: 'low' } } })).toThrow(/not a routing object/);
  });
});

describe('integer-like names, which JavaScript would move to the front', () => {
  it('New and Duplicate refuse them', () => {
    const doc = read();
    expect(() => newProfile(doc, '10')).toThrow(/made only of digits/);
    expect(() => duplicateProfile(doc, 'deep', '2')).toThrow(/made only of digits/);
    expect(newProfile(doc, '10x').profiles).toHaveProperty('10x');
  });

  it('a route for an agent whose name is digits, new to the profile, is refused', () => {
    const doc = read();
    expect(() => applyDraft(doc, 'balanced', { ...EMPTY_DRAFT, routes: { '7': { model: 'a/b' } } })).toThrow(/made only of digits/);
  });
});

describe('seedDocument (store.rs bootstrap_profiles, files.rs rpc_load)', () => {
  it('one profile, "current", from the routing in effect, the default only when it routes anything', () => {
    expect(seedDocument({ worker: { model: ' anthropic/claude-opus-4-1 ', effort: 'high', budget: 3 }, scout: 'openai/gpt-5', 'bad name': { model: 'a/b' }, junk: { model: 'no spaces allowed' }, empty: {} })).toEqual({
      kind: 'gentle-pi.agent_model_profiles',
      version: 1,
      profiles: { current: { worker: { model: 'anthropic/claude-opus-4-1', thinking: 'high' }, scout: { model: 'openai/gpt-5' }, empty: {} } },
      active: 'current',
    });
    const empty = seedDocument(null);
    expect(empty).toEqual({ kind: 'gentle-pi.agent_model_profiles', version: 1, profiles: { current: {} } });
    expect(JSON.stringify(seedDocument({ b: 'x/y', a: 'x/z' }))).toBe('{"kind":"gentle-pi.agent_model_profiles","version":1,"profiles":{"current":{"b":{"model":"x/y"},"a":{"model":"x/z"}}},"active":"current"}');
  });

  it('refuses agent names made only of digits, which would not keep their order', () => {
    expect(() => seedDocument({ worker: 'a/b', '3': 'a/c' })).toThrow(/made only of digits/);
  });
});

describe('followedFallbacks (files.rs followed_fallbacks): a delete drops the profile’s chains', () => {
  const fallbacks = (): Rec => ({ kind: 'gentle-pi.profile_model_fallbacks', version: 1, profiles: { a: { orchestrator: ['x/1'] }, fast: { scout: ['x/2'] }, z: {} }, note: 'kept' });

  it('removes only that profile’s key, keeping the order and the other keys', () => {
    expect(JSON.stringify(followedFallbacks(fallbacks(), 'fast'))).toBe('{"kind":"gentle-pi.profile_model_fallbacks","version":1,"profiles":{"a":{"orchestrator":["x/1"]},"z":{}},"note":"kept"}');
  });

  it('null when nothing needs writing: no chains for it, or not a fallbacks document', () => {
    expect(followedFallbacks(fallbacks(), 'deep')).toBeNull();
    expect(followedFallbacks({ ...fallbacks(), version: 2 }, 'fast')).toBeNull();
    expect(followedFallbacks({ ...fallbacks(), kind: 'other' }, 'fast')).toBeNull();
    expect(followedFallbacks({ kind: 'gentle-pi.profile_model_fallbacks', version: 1 }, 'fast')).toBeNull();
  });
});

describe('keys named __proto__, constructor and prototype (A8)', () => {
  /** Object.prototype's own keys, and a probe value no object should inherit. */
  const before = Object.getOwnPropertyNames(Object.prototype).sort();
  const unpolluted = () => {
    expect(Object.getOwnPropertyNames(Object.prototype).sort()).toEqual(before);
    expect(({} as Rec).model).toBeUndefined();
    expect(({} as Rec).orchestrator).toBeUndefined();
  };
  afterEach(unpolluted);

  const TEXT =
    '{"kind":"gentle-pi.agent_model_profiles","version":1,"active":"balanced","profiles":{"balanced":{"orchestrator":{"model":"a/b"}},"constructor":{"scout":{"model":"c/d"}},"prototype":{}},"workflow":{"constructor":{"orchestratorMode":"full-delegation"}},"teamNotes":{"constructor":1,"prototype":2}}';

  it('constructor and prototype as keys are ordinary own keys: an edit elsewhere leaves them exactly as read', () => {
    const doc = JSON.parse(TEXT) as Rec;
    const next = applyDraft(doc, 'balanced', { routes: { orchestrator: { thinking: 'high' } } });
    expect(JSON.stringify(next)).toBe(TEXT.replace('{"orchestrator":{"model":"a/b"}}', '{"orchestrator":{"model":"a/b","thinking":"high"}}'));
    expect(profileNames(doc)).toEqual(['balanced', 'constructor', 'prototype']);
    expect(workflowOf(doc, 'constructor')).toEqual({ mode: 'full-delegation', controlled: false });
  });

  it('a profile named constructor can be edited, and its workflow entry is its own', () => {
    const doc = JSON.parse(TEXT) as Rec;
    const next = applyDraft(doc, 'prototype', { routes: {}, mode: 'full-delegation' });
    expect(Object.prototype.hasOwnProperty.call(next.workflow, 'prototype')).toBe(true);
    expect((next.workflow as Rec).prototype).toEqual({ orchestratorMode: 'full-delegation' });
    expect(changeCount(doc, 'constructor', { routes: { scout: { model: null } } })).toBe(1);
  });

  it('a name only inherited is not a profile: a default named "constructor" or "toString" that the document lacks is refused', () => {
    const doc = read();
    expect(validateDocument({ ...doc, active: 'toString' })).toBe('The default profile must be one of the profiles.');
    expect(validateDocument({ ...doc, active: 'constructor' })).toBe('The default profile must be one of the profiles.');
    expect(workflowOf(doc, 'toString')).toEqual({ mode: 'organic', controlled: false });
  });

  it('an agent row named after an inherited key ("toString") is added as a new own entry, not taken as existing', () => {
    const doc = read();
    const next = applyDraft(doc, 'balanced', { routes: { toString: { model: 'a/b' } } });
    expect(((next.profiles as Rec).balanced as Rec).toString).toEqual({ model: 'a/b' });
    expect(Object.prototype.hasOwnProperty.call((next.profiles as Rec).balanced, 'toString')).toBe(true);
  });

  it('__proto__ is never added by an edit, a new profile or a seed: refused with the reason, nothing changed', () => {
    const doc = read();
    expect(() => applyDraft(doc, 'balanced', { routes: { ['__proto__']: { model: 'a/b' } } })).toThrow('Agent "__proto__" can’t be added from here: JavaScript would take it for the object’s prototype. Add it on the desktop or in a terminal with /gentle:profiles.');
    expect(() => newProfile(doc, '__proto__')).toThrow(/Invalid profile name/);
    const models = JSON.parse('{"__proto__":{"model":"a/b"},"scout":{"model":"c/d"}}') as Rec;
    expect(() => seedDocument(models)).toThrow('Agent "__proto__" can’t be added from here: JavaScript would take it for the object’s prototype. Add it on the desktop or in a terminal with /gentle:profiles.');
  });
});
