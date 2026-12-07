/**
 * NEW TAX REGIME (Section 115BAC(1A)) - INDIVIDUAL TAX CALCULATOR
 * Applicable: FY 2025-26 (AY 2026-27), per Finance Act 2025.
 * Slabs, rebate, surcharge and cess are unchanged for FY 2026-27 (Budget 2026), so the
 * same numbers hold there; section numbers move under the Income-tax Act 2025 but the
 * mechanics are the same.
 *
 * WHAT IS IMPLEMENTED
 *  1. Slabs: 0-4L nil, 4-8L 5%, 8-12L 10%, 12-16L 15%, 16-20L 20%, 20-24L 25%, >24L 30%.
 *  2. Standard deduction Rs 75,000 on salary (other deductions via one input).
 *  3. Special-rate capital gains: 111A @20%, 112 @12.5%, 112A @12.5% above Rs 1.25L exemption.
 *  4. Unused basic exemption (Rs 4L) set against special-rate gains (residents only).
 *  5. Sec 87A rebate up to Rs 60,000 when TOTAL income (statute: "total income", which includes
 *     111A/112/112A gains, gross) is <= Rs 12L. The rebate can never exceed tax at the 115BAC(1A)
 *     slab rates (new proviso inserted by Finance Act 2025), so it is NOT allowed against
 *     111A/112/112A tax.
 *  6. Marginal relief above Rs 12L (clause (b) of the proviso): if tax on total income exceeds
 *     the income above Rs 12L, the excess tax is relieved, capped at the slab-rate tax.
 *  7. Surcharge 10% / 15% / 25% (new-regime max 25%) with:
 *       - 15% cap on tax attributable to dividends and 111A/112/112A gains
 *       - 25% tier needs income EXCLUDING dividends and 111A/112/112A gains > Rs 2Cr,
 *         otherwise 15%
 *       - marginal relief at the Rs 50L / 1Cr / 2Cr thresholds
 *  8. 4% Health & Education Cess on (tax + surcharge); no marginal relief on cess.
 *  9. Final tax rounded to nearest Rs 10 (Sec 288B).
 *
 * NOT COVERED (compute separately): HUF/AOP, non-salary standard deductions, income taxed
 * under 115BB (lottery) / 115BBH (VDA) / 115BBE, foreign income and relief, interest u/s 234A/B/C,
 * and the Sec 112 option (20% with indexation) for land/buildings bought before 23-Jul-2024 -
 * entering such gains in ltcg112 taxes them at 12.5% and may overstate tax.
 * Losses must be set off BEFORE entering figures (negative inputs are rejected).
 * Rounding of total income to Rs 10 (Sec 288A) is not applied.
 *
 * CONVENTIONS WORTH CONFIRMING WITH YOUR CA (law is silent or ambiguous):
 *  - Basic-exemption shortfall is set against 111A first, then 112, then 112A (taxpayer-favourable).
 *  - Surcharge marginal relief removes the excess income from normal income first, then dividend,
 *    111A, 112, 112A.
 *
 * Sheet usage:
 *   =CALCULATE_NEW_REGIME_TAX(salary, otherIncome, dividend, stcg111a, stcgOther, ltcg112, ltcg112a, otherDeductions, isResident)
 *   =NEW_REGIME_TAX_BREAKDOWN(...same arguments...)
 *   =NEW_REGIME_TAX_ON_INCOME(normalTaxableIncome, dividend, stcg111a, ltcg112, ltcg112a, isResident)
 */

var NRT_CONFIG = {
  BASIC_EXEMPTION: 400000,
  STD_DEDUCTION_SALARY: 75000,
  REBATE_LIMIT: 1200000,
  REBATE_MAX: 60000,
  // false (DEFAULT, follows the wording of s.87A as amended by Finance Act 2025): the Rs 12L test
  //         and marginal relief use TOTAL income incl. special-rate gains; the rebate/relief is
  //         capped at slab-rate tax so it never offsets tax on 111A/112/112A.
  // true  = alternative commentary reading: gains ignored for the Rs 12L test (normal income only).
  //         Not supported by the statutory text; kept only for comparison.
  REBATE_TEST_ON_NORMAL_INCOME_ONLY: false,
  RATE_111A: 0.20,
  RATE_112: 0.125,
  RATE_112A: 0.125,
  EXEMPTION_112A: 125000,
  CESS: 0.04,
  SURCHARGE_CAP_SPECIAL: 0.15,
  SLABS: [
    [400000, 0.00],
    [800000, 0.05],
    [1200000, 0.10],
    [1600000, 0.15],
    [2000000, 0.20],
    [2400000, 0.25],
    [Infinity, 0.30]
  ]
};

// ====================================================================
// PUBLIC SHEET FUNCTIONS
// ====================================================================

/**
 * Total tax (incl. surcharge and 4% cess, rounded to Rs 10) under the new regime.
 *
 * @param {number} salary Gross salary (Rs 75,000 standard deduction is applied automatically).
 * @param {number} otherIncome Other slab-rate income: interest, rent, business, etc. (before deductions).
 * @param {number} dividend Dividend income (slab rate; surcharge capped at 15%).
 * @param {number} stcg111a STCG on listed equity / equity MF (taxed at 20%).
 * @param {number} stcgOther STCG taxed at slab rates (e.g. debt funds, property held < 24 months).
 * @param {number} ltcg112 LTCG under sec 112 (taxed at 12.5%).
 * @param {number} ltcg112a LTCG on listed equity / equity MF (12.5% above Rs 1.25L).
 * @param {number} otherDeductions Other deductions allowed in new regime (e.g. employer NPS 80CCD(2), family pension).
 * @param {boolean} isResident TRUE (default) for resident individual; FALSE disables 87A and basic-exemption adjustment.
 * @return {number} Total tax payable.
 * @customfunction
 */
function CALCULATE_NEW_REGIME_TAX(salary, otherIncome, dividend, stcg111a, stcgOther, ltcg112, ltcg112a, otherDeductions, isResident) {
  return nrt_run_(salary, otherIncome, dividend, stcg111a, stcgOther, ltcg112, ltcg112a, otherDeductions, isResident).totalTax;
}

/**
 * Full step-by-step breakdown (spills a 2-column table). Same arguments as CALCULATE_NEW_REGIME_TAX.
 *
 * @param {number} salary Gross salary.
 * @param {number} otherIncome Other slab-rate income.
 * @param {number} dividend Dividend income.
 * @param {number} stcg111a STCG u/s 111A.
 * @param {number} stcgOther STCG taxed at slab rates.
 * @param {number} ltcg112 LTCG u/s 112.
 * @param {number} ltcg112a LTCG u/s 112A.
 * @param {number} otherDeductions Other deductions.
 * @param {boolean} isResident TRUE (default) for resident.
 * @return {Array} Breakdown table.
 * @customfunction
 */
function NEW_REGIME_TAX_BREAKDOWN(salary, otherIncome, dividend, stcg111a, stcgOther, ltcg112, ltcg112a, otherDeductions, isResident) {
  var r = nrt_run_(salary, otherIncome, dividend, stcg111a, stcgOther, ltcg112, ltcg112a, otherDeductions, isResident);
  var e = r.engine;
  return [
    ['Item', 'Amount (Rs)'],
    ['Standard deduction + other deductions', r.deductions],
    ['Normal (slab-rate) taxable income', r.normalIncome],
    ['Total income incl. special-rate gains', e.totalIncome],
    ['Tax on normal income at slab rates', e.slabTax],
    ['Less: Sec 87A rebate', e.rebate],
    ['Less: Marginal relief (Rs 12L)', e.marginalRelief87A],
    ['Tax on normal income (net)', e.normalTaxNet],
    ['Tax on STCG 111A @20%', e.tax111A],
    ['Tax on LTCG 112 @12.5%', e.tax112],
    ['Tax on LTCG 112A @12.5%', e.tax112A],
    ['Surcharge (after marginal relief)', e.surcharge],
    ['Cess @4%', e.cess],
    ['TOTAL TAX (rounded to Rs 10)', e.totalTax]
  ];
}

/**
 * Tax when you already have taxable normal income (after all deductions). Useful for
 * advance-tax / 234C workings. Normal income must INCLUDE dividend and slab-rate STCG.
 *
 * @param {number} normalIncome Taxable normal income after deductions (incl. dividend, slab-rate STCG).
 * @param {number} dividend Dividend included in normalIncome (for the 15% surcharge cap).
 * @param {number} stcg111a STCG u/s 111A.
 * @param {number} ltcg112 LTCG u/s 112.
 * @param {number} ltcg112a LTCG u/s 112A (gross; Rs 1.25L exemption applied here).
 * @param {boolean} isResident TRUE (default) for resident.
 * @return {number} Total tax payable incl. surcharge and cess, rounded to Rs 10.
 * @customfunction
 */
function NEW_REGIME_TAX_ON_INCOME(normalIncome, dividend, stcg111a, ltcg112, ltcg112a, isResident) {
  var res = nrt_compute_({
    normal: nrt_num_(normalIncome, 'normalIncome'),
    dividend: nrt_num_(dividend, 'dividend'),
    g111A: nrt_num_(stcg111a, 'stcg111a'),
    g112: nrt_num_(ltcg112, 'ltcg112'),
    g112A: nrt_num_(ltcg112a, 'ltcg112a'),
    resident: nrt_bool_(isResident)
  });
  return res.totalTax;
}

// ====================================================================
// ENGINE (prefixed nrt_ so it cannot collide with other files in the project)
// ====================================================================

function nrt_run_(salary, otherIncome, dividend, stcg111a, stcgOther, ltcg112, ltcg112a, otherDeductions, isResident) {
  var C = NRT_CONFIG;
  var sal = nrt_num_(salary, 'salary');
  var oth = nrt_num_(otherIncome, 'otherIncome');
  var div = nrt_num_(dividend, 'dividend');
  var stOther = nrt_num_(stcgOther, 'stcgOther');
  var dedOther = nrt_num_(otherDeductions, 'otherDeductions');

  var stdDed = Math.min(sal, C.STD_DEDUCTION_SALARY);
  var deductions = stdDed + dedOther;
  var grossNormal = sal + oth + div + stOther;
  var normal = Math.max(0, grossNormal - deductions);

  var engine = nrt_compute_({
    normal: normal,
    dividend: Math.min(div, normal),
    g111A: nrt_num_(stcg111a, 'stcg111a'),
    g112: nrt_num_(ltcg112, 'ltcg112'),
    g112A: nrt_num_(ltcg112a, 'ltcg112a'),
    resident: nrt_bool_(isResident)
  });
  return { totalTax: engine.totalTax, engine: engine, normalIncome: normal, deductions: deductions };
}

/**
 * Core computation.
 * inp: { normal, dividend, g111A, g112, g112A, resident }
 * normal = taxable normal income after deductions, INCLUDING dividend and slab-rate STCG.
 */
function nrt_compute_(inp) {
  var C = NRT_CONFIG;
  var normal = inp.normal, dividend = Math.min(inp.dividend || 0, inp.normal);
  var g111A = inp.g111A, g112 = inp.g112, g112A = inp.g112A;
  var resident = inp.resident !== false;

  var base = nrt_baseTax_(normal, g111A, g112, g112A, resident);
  var specTax = base.tax111A + base.tax112 + base.tax112A;
  var totalIncome = normal + g111A + g112 + g112A;

  // Sec 87A rebate / marginal relief (resident individuals only); deduction capped at slab-rate tax
  var rebate = 0, marginalRelief87A = 0;
  if (resident) {
    var normalOnly = C.REBATE_TEST_ON_NORMAL_INCOME_ONLY === true;
    var testIncome = normalOnly ? normal : totalIncome;
    if (testIncome <= C.REBATE_LIMIT) {
      rebate = Math.min(C.REBATE_MAX, base.slabTax);
    } else if (normalOnly) {
      marginalRelief87A = Math.max(0, base.slabTax - (testIncome - C.REBATE_LIMIT));
    } else {
      // statute: relief = tax payable on total income - income above Rs 12L, capped at slab-rate tax
      marginalRelief87A = Math.min(base.slabTax,
        Math.max(0, (base.slabTax + specTax) - (testIncome - C.REBATE_LIMIT)));
    }
  }
  var normalTaxNet = Math.max(0, base.slabTax - rebate - marginalRelief87A);

  // Tax attributable to dividend (treated as top slice of normal income), for the 15% surcharge cap
  var divTax = 0;
  if (dividend > 0 && normalTaxNet > 0) {
    divTax = Math.min(normalTaxNet, nrt_slabTax_(normal) - nrt_slabTax_(normal - dividend));
  }

  var surcharge = nrt_surcharge_(normal, dividend, g111A, g112, g112A, normalTaxNet, divTax, specTax, resident);

  var taxBeforeCess = normalTaxNet + specTax + surcharge;
  var cess = taxBeforeCess * C.CESS;

  return {
    totalIncome: totalIncome,
    slabTax: nrt_r_(base.slabTax),
    rebate: nrt_r_(rebate),
    marginalRelief87A: nrt_r_(marginalRelief87A),
    normalTaxNet: nrt_r_(normalTaxNet),
    tax111A: nrt_r_(base.tax111A),
    tax112: nrt_r_(base.tax112),
    tax112A: nrt_r_(base.tax112A),
    surcharge: nrt_r_(surcharge),
    cess: nrt_r_(cess),
    totalTax: nrt_round10_(taxBeforeCess + cess)
  };
}

/** Slab tax on normal income + special-rate taxes (before rebate/surcharge/cess). */
function nrt_baseTax_(normal, g111A, g112, g112A, resident) {
  var C = NRT_CONFIG;
  var slabTax = nrt_slabTax_(normal);

  var e111A = g111A, e112 = g112, e112A = Math.max(0, g112A - C.EXEMPTION_112A);
  if (resident) {
    var rem = Math.max(0, C.BASIC_EXEMPTION - normal);
    var s;
    s = Math.min(e111A, rem); e111A -= s; rem -= s;
    s = Math.min(e112, rem);  e112  -= s; rem -= s;
    s = Math.min(e112A, rem); e112A -= s; rem -= s;
  }
  return {
    slabTax: slabTax,
    tax111A: e111A * C.RATE_111A,
    tax112: e112 * C.RATE_112,
    tax112A: e112A * C.RATE_112A
  };
}

function nrt_slabTax_(income) {
  var S = NRT_CONFIG.SLABS, tax = 0, lower = 0;
  for (var i = 0; i < S.length; i++) {
    if (income <= lower) break;
    tax += (Math.min(income, S[i][0]) - lower) * S[i][1];
    lower = S[i][0];
  }
  return tax;
}

/**
 * Surcharge with 15% cap on dividend/special-rate gains, the "excluding dividend & CG" test
 * for the 25% tier, and marginal relief at the 50L / 1Cr / 2Cr thresholds.
 */
function nrt_surcharge_(normal, dividend, g111A, g112, g112A, normalTaxNet, divTax, specTax, resident) {
  var CAP = NRT_CONFIG.SURCHARGE_CAP_SPECIAL;
  var total = normal + g111A + g112 + g112A;
  if (total <= 5000000) return 0;

  var tierRate, threshold, thresholdRate;
  if (total > 20000000)      { tierRate = 0.25; threshold = 20000000; thresholdRate = 0.15; }
  else if (total > 10000000) { tierRate = 0.15; threshold = 10000000; thresholdRate = 0.10; }
  else                       { tierRate = 0.10; threshold = 5000000;  thresholdRate = 0.00; }

  var pureNormal = normal - dividend;                 // income excluding dividend and 111A/112/112A
  var rateNormal = (total > 20000000 && pureNormal <= 20000000) ? 0.15 : tierRate;
  var rateCapped = Math.min(tierRate, CAP);

  var rawSur = (normalTaxNet - divTax) * rateNormal + divTax * rateCapped + specTax * rateCapped;
  var rawTotal = normalTaxNet + specTax + rawSur;

  // Marginal relief: tax + surcharge cannot exceed (tax at threshold incl. its surcharge) + income above threshold
  var excess = total - threshold;
  var bPure = pureNormal, bDiv = dividend, b111A = g111A, b112 = g112, b112A = g112A, red;
  red = Math.min(bPure, excess); bPure -= red; excess -= red;
  red = Math.min(bDiv, excess);  bDiv  -= red; excess -= red;
  red = Math.min(b111A, excess); b111A -= red; excess -= red;
  red = Math.min(b112, excess);  b112  -= red; excess -= red;
  red = Math.min(b112A, excess); b112A -= red; excess -= red;

  var thrBase = nrt_baseTax_(bPure + bDiv, b111A, b112, b112A, resident);
  var thrTax = thrBase.slabTax + thrBase.tax111A + thrBase.tax112 + thrBase.tax112A;
  var maxAllowed = thrTax * (1 + thresholdRate) + (total - threshold);

  if (rawTotal > maxAllowed) {
    return Math.max(0, rawSur - (rawTotal - maxAllowed));
  }
  return rawSur;
}

// ====================================================================
// HELPERS
// ====================================================================

function nrt_num_(v, name) {
  if (v === undefined || v === null || v === '') return 0;
  if (Array.isArray(v)) {
    var sum = 0;
    for (var i = 0; i < v.length; i++) sum += nrt_num_(v[i], name);
    return sum;
  }
  var n = (typeof v === 'number') ? v : Number(String(v).replace(/[,\s\u20B9]/g, ''));
  if (isNaN(n) || !isFinite(n)) throw new Error('Invalid number for ' + name + ': ' + v);
  if (n < 0) throw new Error(name + ' cannot be negative - net off losses before entering figures');
  return n;
}

function nrt_bool_(v) {
  if (v === undefined || v === null || v === '') return true;
  if (typeof v === 'boolean') return v;
  var s = String(v).trim().toLowerCase();
  return !(s === 'false' || s === 'no' || s === 'n' || s === '0' || s === 'nri' || s === 'non-resident');
}

function nrt_round10_(x) { return Math.round(x / 10) * 10; }   // Sec 288B
function nrt_r_(x) { return Math.round(x); }