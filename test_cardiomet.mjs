/**
 * CardioMet 1mg (v13 Audited) — Standalone Unit & Integration Test Suite
 * Zero external dependencies. Run with:
 *   node test_cardiomet.mjs [path/to/india_diabetes_meds.html]
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';

const __dir = path.dirname(new URL(import.meta.url).pathname);
const HTML_FILE = process.argv[2] || (fs.existsSync(path.resolve(__dir, 'india_diabetes_meds.html')) ? path.resolve(__dir, 'india_diabetes_meds.html') : path.resolve(__dir, 'index.html'));
const html = fs.readFileSync(HTML_FILE, 'utf8');

// Extract the main inline <script> block (the last <script> without src)
const scriptMatches = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)];
assert.ok(scriptMatches.length > 0, 'Inline <script> not found in HTML');
const appScript = scriptMatches[scriptMatches.length - 1][1];

// Minimal DOM & Browser Sandbox harness for real execution of app functions
function createAppSandbox(initialStorage = {}, searchQuery = '') {
  const storage = { ...initialStorage };
  const elements = new Map();
  const windowListeners = new Map();
  const postedMessages = [];

  function makeEl(id) {
    const listeners = new Map();
    const classes = new Set();
    const attrs = new Map();
    const el = {
      id,
      value: '',
      innerHTML: '',
      textContent: '',
      classList: {
        add: (...c) => c.forEach(x => classes.add(x)),
        remove: (...c) => c.forEach(x => classes.delete(x)),
        toggle: (c, force) => {
          if (force === undefined) classes.has(c) ? classes.delete(c) : classes.add(c);
          else force ? classes.add(c) : classes.delete(c);
        },
        contains: (c) => classes.has(c),
      },
      setAttribute: (k, v) => attrs.set(k, String(v)),
      getAttribute: (k) => attrs.get(k) ?? null,
      addEventListener: (ev, fn) => {
        if (!listeners.has(ev)) listeners.set(ev, []);
        listeners.get(ev).push(fn);
      },
      dispatchEvent: (ev, evtObj = {}) => {
        (listeners.get(ev) || []).forEach(fn => fn(evtObj));
      },
      querySelectorAll: () => [],
      querySelector: () => null,
      closest: () => null,
      select: () => {},
    };
    return el;
  }

  const document = {
    getElementById: (id) => {
      if (!elements.has(id)) elements.set(id, makeEl(id));
      return elements.get(id);
    },
    querySelectorAll: () => [],
    querySelector: () => null,
    createElement: (tag) => makeEl(tag),
    body: { appendChild: () => {}, removeChild: () => {} },
    execCommand: () => true,
  };

  const localStorage = {
    getItem: (k) => (Object.prototype.hasOwnProperty.call(storage, k) ? storage[k] : null),
    setItem: (k, v) => { storage[k] = String(v); },
    removeItem: (k) => { delete storage[k]; },
  };

  const windowObj = {
    location: { origin: 'https://supriyomoyra28-rgb.github.io', search: searchQuery },
    parent: {
      postMessage: (msg, targetOrigin) => postedMessages.push({ msg, targetOrigin }),
    },
    addEventListener: (ev, fn) => {
      if (!windowListeners.has(ev)) windowListeners.set(ev, []);
      windowListeners.get(ev).push(fn);
    },
    dispatchMessage: (origin, data) => {
      (windowListeners.get('message') || []).forEach(fn => fn({ origin, data }));
    },
    triggerDOMContentLoaded: () => {
      (windowListeners.get('DOMContentLoaded') || []).forEach(fn => fn());
    },
    scrollTo: () => {},
  };

  const sandbox = {
    window: windowObj,
    document,
    localStorage,
    navigator: {},
    URLSearchParams,
    console,
    setTimeout: (fn) => fn(),
    clearTimeout: () => {},
    encodeURIComponent,
    decodeURIComponent,
    Math, JSON, Date, RegExp, Set, Map, Array, Object, Number, String, Boolean,
    parseFloat, parseInt, isNaN,
  };
  vm.createContext(sandbox);
  // Expose internal state/functions cleanly for white-box unit & integration testing
  const instrumented = appScript + `
    ;globalThis.__TEST__ = {
      MEDICINES, state, DOSE_CEILINGS_MG, SYMPTOM_RULES,
      tokenizeQuery, matchesSearch, getFilteredMedicines,
      evaluateClinicalSafety, runFdcCollisionAudit, runDoseCeilingAudit,
      computePillCollapse, computeTherapeuticSwaps, runSymptomCulpritFinder,
      computeChronoSchedule, buildDiaGuidePayload, getFreqMult,
      applyUrlAndBridgeParams, bindEvents, renderSavedModal
    };
  `;
  vm.runInContext(instrumented, sandbox);
  windowObj.triggerDOMContentLoaded();

  return {
    api: sandbox.__TEST__,
    window: windowObj,
    document,
    storage,
    postedMessages,
  };
}

// =========================================================================
// 1. STATIC & DATA INTEGRITY TESTS
// =========================================================================
test('Static Constraints: Zero prices (₹), zero formFilter, valid 598-brand dataset', () => {
  assert.equal(html.includes('₹'), false, 'HTML must contain zero ₹ price symbols');
  assert.equal(html.includes('formFilter'), false, 'All Forms filter must remain permanently removed');

  const { api } = createAppSandbox();
  assert.equal(api.MEDICINES.length, 1500, 'Expected 1500 unique verified Tier-1 brands in v18');

  const ids = new Set();
  for (const m of api.MEDICINES) {
    assert.ok(m.id && !ids.has(m.id), `Duplicate or empty id: ${m.id}`);
    ids.add(m.id);
    assert.ok(m.brand && m.salt && m.manufacturer && m.specialty, `Missing required field on ${m.id}`);
    const saltCount = m.salt.split('+').map(s => s.trim()).filter(Boolean).length;
    assert.equal(Boolean(m.isFdc), saltCount > 1, `isFdc mismatch on ${m.id}`);
  }
});

test('Dose-Ceiling Guard covers 100% of all mg molecules in the 598-brand DB', () => {
  const { api } = createAppSandbox();
  const mgMols = new Set();
  for (const m of api.MEDICINES) {
    for (const part of m.salt.split('+')) {
      const dm = part.trim().match(/^(.+?)\s*\(([0-9.]+)\s*mg\)/i);
      if (dm) mgMols.add(dm[1].trim().toLowerCase());
    }
  }
  const missing = [...mgMols].filter(mol => !Object.prototype.hasOwnProperty.call(api.DOSE_CEILINGS_MG, mol));
  assert.deepEqual(missing, [], `Uncovered mg molecules: ${missing.join(', ')}`);
});

// =========================================================================
// 2. OMEGA 1 — FUZZY, SHORTHAND, BENGALI SEARCH & PERFORMANCE
// =========================================================================
test('Omega 1: Fuzzy typo, OPD shorthand (T+A+H, DAPT), and Bengali search work accurately', () => {
  const { api } = createAppSandbox();

  // Fuzzy typo
  api.state.search = 'glycomt';
  const typoRes = api.getFilteredMedicines();
  assert.ok(typoRes.some(m => m.brand.toLowerCase().includes('glycomet')), 'Fuzzy typo "glycomt" should match Glycomet');

  // OPD shorthand T+A+H
  api.state.search = 'T+A+H';
  const tahRes = api.getFilteredMedicines();
  assert.ok(tahRes.length > 0, 'Shorthand "T+A+H" should match Telmisartan+Amlodipine+HCTZ');
  assert.ok(tahRes.every(m => /telmisartan/i.test(m.salt) && /amlodipine/i.test(m.salt) && /hydrochlorothiazide/i.test(m.salt)));

  // Bengali query
  api.state.search = 'সুগার';
  const bnRes = api.getFilteredMedicines();
  assert.ok(bnRes.length > 50 && bnRes.every(m => m.specialty === 'Diabetes' || /diabet/i.test(m._hay)), 'Bengali "সুগার" should match Diabetes meds');

  // Performance check: pre-indexed search across 598 brands under 50ms
  const t0 = performance.now();
  api.state.search = 'rozucor gld';
  const fuzzRes = api.getFilteredMedicines();
  const elapsed = performance.now() - t0;
  assert.ok(fuzzRes.some(m => /rozucor gold/i.test(m.brand)), 'Fuzzy "rozucor gld" should match Rozucor Gold');
  assert.ok(elapsed < 50, `Search took too long: ${elapsed.toFixed(1)}ms`);
});

// =========================================================================
// 3. OMEGA 2 — 1-TAP THERAPEUTIC & DOSE-EQUIVALENT SWAP MATRIX
// =========================================================================
test('Omega 2: Therapeutic Swap Matrix returns potency-matched & side-effect-driven swaps', () => {
  const { api } = createAppSandbox();
  const amlo = api.MEDICINES.find(m => /^amlodipine\s*\(5mg\)$/i.test(m.salt));
  assert.ok(amlo, 'Single Amlodipine 5mg brand must exist');
  const amloSwaps = api.computeTherapeuticSwaps(amlo);
  assert.ok(amloSwaps.some(t => /edema/i.test(t.tag) && t.items.some(i => /cilnidipine|benidipine|s-amlodipine/i.test(i.salt))), 'Amlodipine should suggest Pedal Edema swap');

  const rami = api.MEDICINES.find(m => /^ramipril\s*\(5mg\)$/i.test(m.salt));
  assert.ok(rami, 'Single Ramipril 5mg brand must exist');
  const ramiSwaps = api.computeTherapeuticSwaps(rami);
  assert.ok(ramiSwaps.some(t => /cough/i.test(t.tag) && t.items.some(i => /telmisartan|losartan|azilsartan/i.test(i.salt))), 'Ramipril should suggest ACEi Dry Cough -> ARB swap');
});

// =========================================================================
// 4. OMEGA 3 — REVERSE SIDE-EFFECT CULPRIT FINDER
// =========================================================================
test('Omega 3: Reverse Side-Effect Culprit Finder ranks exact FDC culprits', () => {
  const { api } = createAppSandbox();
  const telmaAm = api.MEDICINES.find(m => /telmisartan/i.test(m.salt) && /amlodipine/i.test(m.salt));
  const glyco = api.MEDICINES.find(m => /^metformin\s*\(500mg\)$/i.test(m.salt));
  const res = api.runSymptomCulpritFinder([telmaAm, glyco], 'edema');
  assert.equal(res.hits.length, 1);
  assert.equal(res.hits[0].brand, telmaAm.brand);
  assert.equal(res.hits[0].level, 'High');
  assert.ok(res.hits[0].molecules.includes('amlodipine'));
});

// =========================================================================
// 5. OMEGA 4 + CARDIOLOGY DDI + OD/BD/TDS FREQUENCY CONSISTENCY
// =========================================================================
test('Omega 4 & Bug #4 Fix: OD/BD/TDS multiplies daily mg consistently across Collision X-Ray & Dose-Ceiling Guard', () => {
  const { api } = createAppSandbox();
  const glyco = api.MEDICINES.find(m => m.id === 'glycomet-sr-500');
  const gemer = api.MEDICINES.find(m => /glimepiride/i.test(m.salt) && /metformin\s*\(500mg\)/i.test(m.salt));
  assert.ok(glyco && gemer);

  api.state.savedFreq[glyco.id] = 'BD'; // 500mg x 2 = 1000mg
  api.state.savedFreq[gemer.id] = 'OD'; // 500mg x 1 = 500mg -> total 1500mg/day
  api.state.safetyEgfr = 'ckd3b';       // Metformin CKD3b cap = 1000mg/day

  const doseAudit = api.runDoseCeilingAudit([glyco, gemer]);
  const collAudit = api.runFdcCollisionAudit([glyco, gemer]);

  assert.ok(doseAudit.alerts.some(a => a.sev === 'red' && a.title.includes('1500mg/day') && a.title.includes('1000mg')), 'Dose-Ceiling must flag 1500mg/day > 1000mg in CKD3b');
  assert.ok(collAudit.alerts.some(a => a.sev === 'red' && a.title.includes('1500mg')), 'Collision X-Ray must also sum frequency-adjusted 1500mg (no contradiction)');
});

test('Cardiology High-Risk DDI: Anticoagulant + Antiplatelet & Amiodarone + Digoxin & MRA + ARB', () => {
  const { api } = createAppSandbox();
  const eliquis = api.MEDICINES.find(m => /apixaban/i.test(m.salt));
  const ecosprin = api.MEDICINES.find(m => /^aspirin\s*\(75mg\)$/i.test(m.salt));
  const amio = api.MEDICINES.find(m => /amiodarone/i.test(m.salt));
  const digox = api.MEDICINES.find(m => /digoxin/i.test(m.salt));
  const spiro = api.MEDICINES.find(m => /spironolactone/i.test(m.salt));
  const telma = api.MEDICINES.find(m => /^telmisartan\s*\(40mg\)$/i.test(m.salt));

  const bleedAudit = api.runFdcCollisionAudit([eliquis, ecosprin]);
  assert.ok(bleedAudit.alerts.some(a => a.sev === 'red' && /MAJOR BLEEDING/i.test(a.title)), 'Must flag Anticoagulant + Antiplatelet major bleeding');

  const arrAudit = api.runFdcCollisionAudit([amio, digox]);
  assert.ok(arrAudit.alerts.some(a => a.sev === 'red' && /Digoxin Toxicity/i.test(a.title)), 'Must flag Amiodarone + Digoxin toxicity');

  const kAudit = api.runFdcCollisionAudit([spiro, telma]);
  assert.ok(kAudit.alerts.some(a => a.sev === 'amber' && /Hyperkalemia/i.test(a.title)), 'Must flag MRA + ARB hyperkalemia monitor');
});

test('Bug #5 Fix: Chrono-Dosing Strip handles TDS 3rd dose & Starpill morning placement', () => {
  const { api } = createAppSandbox();
  const glyco = api.MEDICINES.find(m => m.id === 'glycomet-sr-500');
  const starpill = api.MEDICINES.find(m => /starpill/i.test(m.brand));
  api.state.savedFreq[glyco.id] = 'TDS';

  const chrono = api.computeChronoSchedule([glyco, starpill]);
  assert.ok(chrono.night.some(x => x.cue.includes('3x/day')), 'TDS must annotate 3x/day lunch & dinner doses');
  assert.ok(chrono.morning.some(x => /starpill/i.test(x.brand)), 'Starpill (contains Aspirin) should be placed in Morning after breakfast');
});

// =========================================================================
// 6. SECURITY & STATE HYGIENE INTEGRATION TESTS (BUGS #1, #2, #3)
// =========================================================================
test('Security (Bug #1 & #2 Fix): postMessage enforces origin allowlist, caps query length, and handles DIAGUIDE_SET_CLINICAL_CONTEXT', () => {
  const { api, window } = createAppSandbox();

  // Untrusted origin MUST be ignored
  window.dispatchMessage('https://evil.attacker.example', {
    type: 'DIAGUIDE_SET_CLINICAL_CONTEXT',
    context: { egfr: 10, preg: true, hf: true, sickDay: true },
  });
  assert.equal(api.state.safetyEgfr, 'normal', 'Untrusted origin must not mutate safetyEgfr');
  assert.equal(api.state.safetyPreg, false, 'Untrusted origin must not mutate safetyPreg');

  // Trusted DiaGuide origin MUST update clinical context
  window.dispatchMessage('https://supriyomoyra28-rgb.github.io', {
    type: 'DIAGUIDE_SET_CLINICAL_CONTEXT',
    context: { egfr: 38, preg: true, hf: false, sickDay: true },
  });
  assert.equal(api.state.safetyEgfr, 'ckd3b', 'Trusted origin egfr 38 must set ckd3b');
  assert.equal(api.state.safetyPreg, true, 'Trusted origin must set safetyPreg');
  assert.equal(api.state.safetySickDay, true, 'Trusted origin must set safetySickDay');

  // Oversized search query MUST be capped at 120 chars
  window.dispatchMessage('https://supriyomoyra28-rgb.github.io', {
    type: 'DIAGUIDE_SET_SEARCH',
    query: 'a'.repeat(500),
  });
  assert.equal(api.state.search.length, 120, 'Incoming postMessage query must be capped at 120 chars');
});

test('State Hygiene (Bug #3 Fix): Corrupted localStorage is sanitized safely on boot & frequency exported in DiaGuide payload', () => {
  const { api } = createAppSandbox({
    cardiomet_v7_saved: JSON.stringify(['glycomet-sr-500', 'fake-deleted-id', 12345, 'glycomet-sr-500']),
    cardiomet_v13_freq: JSON.stringify({ 'glycomet-sr-500': 'BD', 'fake-deleted-id': 'TDS', 'abel-40': 'INVALID' }),
  });
  assert.deepEqual([...api.state.savedIds], ['glycomet-sr-500'], 'Invalid and duplicate IDs must be stripped on boot');
  assert.deepEqual({ ...api.state.savedFreq }, { 'glycomet-sr-500': 'BD' }, 'Invalid freq values and unknown IDs must be stripped on boot');

  const payload = api.buildDiaGuidePayload(api.MEDICINES.find(m => m.id === 'glycomet-sr-500'));
  assert.equal(payload.frequency, 'BD', 'DiaGuide payload must include active OD/BD/TDS frequency');
});

test('Bug #1 Regression: Unknown data-action click in medicineGrid does not throw ReferenceError', () => {
  const { document } = createAppSandbox();
  const grid = document.getElementById('medicineGrid');
  assert.doesNotThrow(() => {
    grid.dispatchEvent('click', {
      target: {
        closest: () => ({
          getAttribute: (k) => (k === 'data-action' ? 'unknown-action' : 'glycomet-sr-500'),
        }),
      },
    });
  }, 'Unknown data-action inside medicineGrid must not throw ReferenceError');
});

test('Pillar 2 & 3 (v14): Relevance-ranked search puts exact brand prefix #1 & includes newly added flagships', () => {
  const { api } = createAppSandbox();
  api.state.search = 'gemer';
  const gemerRes = api.getFilteredMedicines();
  assert.ok(gemerRes.length >= 4 && gemerRes[0].brand.toLowerCase().startsWith('gemer'), 'Searching "gemer" must rank Gemer brand #1, not alphabetically buried');

  for (const b of ['Glizid-M', 'Zomelis Met', 'Olmezest H 20', 'Lipaglyn', 'Crestor 10', 'Clopivas AP 75', 'Nikoran OD 10', 'Duzela 30']) {
    assert.ok(api.MEDICINES.some(m => m.brand.toLowerCase().includes(b.toLowerCase())), `Missing flagship brand: ${b}`);
  }
});

test('13. Dermatology specialty covers all 9 forms with indications & pregnancy teratogen guard', () => {
  const { api } = createAppSandbox();
  const derma = api.MEDICINES.filter(m => m.specialty === 'Dermatology');
  assert.ok(derma.length >= 100, `Expected >=100 Dermatology brands, got ${derma.length}`);
  const dermaQuads = derma.filter(m => m.salt.split('+').length >= 4);
  const dermaTriples = derma.filter(m => m.salt.split('+').length === 3);
  const dermaDuals = derma.filter(m => m.salt.split('+').length === 2);
  assert.ok(dermaQuads.length >= 7 && dermaTriples.length >= 11 && dermaDuals.length >= 23, 'Dermatology must have rich Dual, Triple, and Quad+ combos');
  for (const b of ['Fourderm Cream', 'Moisturex Cream', 'Daivobet Ointment', 'Forcan 150 Tablet', 'Allegra 120mg Tablet', 'Candid Dusting Powder', 'Epiduo 0.1%/2.5% Gel']) {
    assert.ok(derma.some(m => m.brand === b), `Missing flagship Dermatology brand: ${b}`);
  }
  const forms = new Set(derma.map(m => m.form));
  for (const f of ['oral', 'ointment', 'cream', 'gel', 'face wash', 'hair', 'lotion', 'soap', 'foam', 'powder']) {
    assert.ok(forms.has(f), `Missing Dermatology form: ${f}`);
  }
  const missingInd = derma.filter(m => !m.uses || m.uses.trim().length < 10);
  assert.equal(missingInd.length, 0, 'Every Dermatology item must have a clinical indication');

  // Pregnancy safety check on Isotretinoin, Finasteride, Dutasteride & Fluconazole
  api.state.safetyPreg = true;
  for (const b of ['Sotret 20', 'Finpecia', 'Dutas 0.5', 'Forcan 150']) {
    const item = derma.find(m => m.brand.includes(b));
    assert.equal(api.evaluateClinicalSafety(item).level, 'avoid', `Pregnancy must flag ${b} as avoid`);
  }
  api.state.safetyPreg = false;

  // Dermatology Bengali & form search check
  api.state.search = 'ব্রণ';
  assert.ok(api.getFilteredMedicines().some(m => m.specialty === 'Dermatology'), 'Bengali acne search must match Dermatology');
});

test('14. v18 Indian Medicine Dataset DDI enrichment, pagination, and MIT attribution', () => {
  const { api } = createAppSandbox();
  assert.equal(api.state.pageLimit, 60, 'Smart pagination must default to 60 cards');
  const ddiCount = api.MEDICINES.filter(m => Array.isArray(m.ddi) && m.ddi.length > 0).length;
  assert.ok(ddiCount >= 100, `Expected >=100 brands with verified DDI, got ${ddiCount}`);
  assert.ok(html.includes('Junioralive/Indian-Medicine-Dataset'), 'Must include MIT attribution');
  assert.ok(html.includes('loadExtendedTier1Db'), 'Must wire lazy Extended DB loader');
});
