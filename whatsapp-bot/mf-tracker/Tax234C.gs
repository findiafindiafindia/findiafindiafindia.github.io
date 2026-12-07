/**
 * Section 234C Advance Tax Deferment Interest Calculator - FY 2025-26 (AY 2026-27)
 * Implements strict Full-Year Surcharge Locking, Clause (iv) Cap, Sequential Marginal Relief,
 * and Proviso-Compliant Flat Percentage Targets (u/s 115BAC New Tax Regime).
 *
 * FIXES APPLIED in this version:
 *  (1) TDS was being netted out BEFORE applying the instalment percentage, discounting
 *      TDS's effect by pct^2 instead of pct. Fixed: percentage now applies to the GROSS
 *      realized-base tax, and cumulative TDS is subtracted afterward.
 *  (2) Clause (iv) "income excluding dividend/111A/112/112A" test only checked normal
 *      income (normInc), omitting STCG-Other (stcgSlab). Fixed: now tests (normInc + stcgSlab).
 *  (3) Column mapping for the CG grid corrected to match the actual sheet layout:
 *      Col 0: STCG-111A, Col 1: STCG-Other, Col 2: LTCG-112, Col 3: LTCG-112A.
 *  (4) Grid rows are INCREMENTAL (each cell = that quarter's own gain), confirmed with the
 *      user. Rows for Q1/Q2/Q3 (Jun/Sep/Dec) are summed cumulatively as you go. The 4th row
 *      ("By 15-Mar-2026 / Full Year (auto)") is NOT a Q4 increment to be added on top -- it is
 *      the already-computed full-year total from the main sheet, and is used directly as the
 *      cumulative-by-15-March figure (this also acts as a consistency check: it should equal
 *      the sum of the first three rows).
 *  (5) ALIGNED WITH NewRegimeTax.gs (Finance Act 2025 rules). Function names, parameters and
 *      order are unchanged; only internals changed:
 *        a. Sec 87A rebate (max Rs 60,000) applies ONLY against tax on normal (slab-rate)
 *           income -- never against 111A / 112 / 112A tax. (Previously the rebate could absorb
 *           111A and 112 tax, and the Rs 12L test used total income including special-rate gains.)
 *        b. The Rs 12L eligibility test is on TOTAL income including 111A/112/112A gains, as the
 *           wording of s.87A says; the rebate is capped at slab-rate tax (new proviso, Finance
 *           Act 2025). Matches NewRegimeTax.gs; if NRT_CONFIG is present, its
 *           REBATE_TEST_ON_NORMAL_INCOME_ONLY switch is followed so both files stay in sync.
 *        c. Marginal relief above Rs 12L (tax on total income minus income above Rs 12L,
 *           capped at slab-rate tax) is now applied. It was missing.
 *        d. Rebate / marginal relief is evaluated on each realized base (as-if tax on income
 *           realized to date), instead of being locked to the full-year result. This follows the
 *           capital-gains proviso to 234C(1): a later gain that removes the rebate does not
 *           create a shortfall in earlier instalments.
 *        e. parse1DArray_ no longer drops blank cells, so date / amount / TDS ranges keep their
 *           positions (a blank cell used to shift later values into the wrong quarter).
 *
 * KNOWN LIMITATIONS (signature has no input for these):
 *  - Dividend cannot be entered separately, so it is treated as ordinary normal income. Its
 *    15% surcharge cap is therefore not applied; this matters only for total income above Rs 2Cr.
 *  - Resident individual assumed (87A and basic-exemption adjustment apply).
 *  - TDS is netted as the CUMULATIVE amount credited by each due date (see calculateSection234C).
 *    The Explanation to s.234C deducts TDS/TCS on income included in the return from the tax
 *    when working out "tax due on the returned income"; confirm with your CA which treatment
 *    you want if TDS is heavily back-loaded.
 *
 * @param {number} netTaxLiability - Net advance tax liability for full year after TDS/TCS.
 * @param {number} netNormalIncome - Total annual normal income (salary, business, interest, etc.).
 * @param {Array} cgRealizationGrid - Capital gains grid (4 rows x 4 cols: [stcg111a, stcgSlab, ltcg112, ltcg112a]).
 *   Row 0 = Q1 (by 15-Jun) incremental gain, Row 1 = Q2 (by 15-Sep) incremental gain,
 *   Row 2 = Q3 (by 15-Dec) incremental gain, Row 3 = full-year total (auto, used directly for Q4).
 * @param {Array} paymentDates - Advance tax payment dates (Date objects or strings).
 * @param {Array} paymentAmounts - Advance tax payment amounts matching paymentDates.
 * @param {Array} [quarterlyTDS] - Optional array of cumulative TDS credited up to each quarter [Q1, Q2, Q3, Q4].
 * @return {Object} Breakdown object containing total interest and quarterly details.
 */
function calculateSection234C(netTaxLiability, netNormalIncome, cgRealizationGrid, paymentDates, paymentAmounts, quarterlyTDS) {
  // 1. STATUTORY RATES & INSTALLMENT TARGETS (FY 2025-26)
  const INSTALLMENT_RATES = [0.15, 0.45, 0.75, 1.00];
  const BUFFER_RATES = [0.12, 0.36, 0.75, 1.00]; // Provisos to s.234C(1): no interest if 12% is paid by
                                                  // 15-Jun and 36% by 15-Sep (confirmed against a
                                                  // published summary of the Act; Q3/Q4 have no relaxation).
  const INTEREST_MONTHS = [3, 3, 3, 1];

  const cgByQuarter = parseCgGrid_(cgRealizationGrid);
  // fullYearCG uses Row 3 directly (the auto full-year total), NOT a sum of all 4 rows,
  // since Row 3 already IS the full-year figure (see FIX 4 above).
  const fullYearCG = cgByQuarter[3];
  const normInc = Math.max(0, Number(netNormalIncome) || 0);

  // Sec 87A rebate / marginal relief are decided inside the engine on TOTAL income
  // (see FIX 5). This flag only switches them on for a resident individual.
  const allow87A = true;

  // 2. FULL-YEAR TAX BREAKDOWN & SURCHARGE LOCKING
  const fyTaxDetail = computeFullYearTaxBreakdown(normInc, fullYearCG, allow87A);
  const fullYearTax = fyTaxDetail.totalTax;

  const annualTDS = (quarterlyTDS && quarterlyTDS.length === 4 && quarterlyTDS[3] !== "")
    ? Number(quarterlyTDS[3]) || 0
    : Math.max(0, fullYearTax - (Number(netTaxLiability) || 0));

  // 3. BUCKET ADVANCE TAX PAYMENTS (Strict March 31 Cutoff)
  let advanceTaxPaidByQuarter = [0, 0, 0, 0];
  if (paymentDates && paymentAmounts) {
    const datesArr = parse1DArray_(paymentDates);
    const amtsArr = parse1DArray_(paymentAmounts);

    for (let i = 0; i < datesArr.length; i++) {
      if (!datesArr[i] || !amtsArr[i]) continue;
      const qIdx = getQuarterIndexFromDate(datesArr[i]);
      if (qIdx >= 0 && qIdx <= 3) {
        advanceTaxPaidByQuarter[qIdx] += Number(amtsArr[i]) || 0;
      }
    }
  }

  // 4. QUARTERLY ADVANCE TAX TARGETS & INTEREST CALCULATION
  let totalInterest = 0;
  let breakdown = [];
  let cumulativePaid = 0;

  for (let q = 0; q < 4; q++) {
    cumulativePaid += advanceTaxPaidByQuarter[q];

    // Cumulative capital gains realized strictly on or before Quarter q's due date.
    // FIX (4): for q=0,1,2 (Jun/Sep/Dec) sum the incremental rows 0..q; for q=3 (Mar) use the
    // auto full-year row directly rather than summing (it already IS the full-year total).
    const cumCG = (q < 3) ? sumIncrementalCG_(cgByQuarter, q) : fullYearCG;

    // Gross tax on (full normal income + CG realized to date), at locked full-year surcharge rates.
    const grossTaxRealizedBase = computeTaxOnRealizedBase(normInc, cumCG, fyTaxDetail.surcharges, allow87A);

    const cumTDS = (quarterlyTDS && quarterlyTDS.length > q && quarterlyTDS[q] !== "")
      ? Number(quarterlyTDS[q]) || 0
      : round288B(annualTDS * INSTALLMENT_RATES[q]);

    // FIX (1): apply the instalment percentage to the GROSS realized-base tax first,
    // then subtract cumulative TDS afterward.
    const requiredAmount = round288B(Math.max(0, grossTaxRealizedBase * INSTALLMENT_RATES[q] - cumTDS));
    const bufferThreshold = round288B(Math.max(0, grossTaxRealizedBase * BUFFER_RATES[q] - cumTDS));

    const bufferMet = (cumulativePaid >= bufferThreshold);
    let shortfall = 0;
    let interest = 0;

    if (!bufferMet) {
      shortfall = Math.max(0, requiredAmount - cumulativePaid);
      // Rule 119A: Round down shortfall to lower multiple of 100 before applying interest
      const roundedShortfall = Math.floor(shortfall / 100) * 100;
      if (roundedShortfall > 0) {
        interest = roundedShortfall * 0.01 * INTEREST_MONTHS[q];
      }
    }

    totalInterest += interest;

    breakdown.push({
      quarter: `Q${q + 1}`,
      dueDate: getDueDateString(q),
      cgRealizedToDate: cumCG,
      netTaxBase: Math.max(0, grossTaxRealizedBase - cumTDS),
      requiredPercent: `${INSTALLMENT_RATES[q] * 100}%`,
      requiredAmount: requiredAmount,
      bufferMet: bufferMet ? "YES" : "NO",
      cumulativePaid: Math.round(cumulativePaid),
      shortfall: Math.round(shortfall),
      interest: Math.round(interest)
    });
  }

  return {
    totalInterest: Math.round(totalInterest),
    fullYearEstimatedTax: fullYearTax,
    estimatedAnnualTDS: round288B(annualTDS),
    breakdown: breakdown
  };
}

// ====================================================================
// TAX ENGINE & SURCHARGE MECHANICS (SECTION 115BAC NEW REGIME)
// ====================================================================

/**
 * Computes Full-Year Tax Liability and locks effective surcharge rates.
 */
function computeFullYearTaxBreakdown(normInc, cgObj, allow87A) {
  const t = computeTaxComponents_(normInc, cgObj, allow87A);
  const surcharges = computeSurchargeWithSequentialMR(t.totalInc, t.netSlabTax, t.specTax, normInc, cgObj);

  const totalTaxWithCess = (t.netSlabTax + t.specTax + surcharges.surchargeNorm + surcharges.surchargeCG) * 1.04;

  return {
    totalTax: round288B(totalTaxWithCess),
    surcharges: surcharges
  };
}

/**
 * Computes tax on a specific cumulative realization base using locked Full-Year Surcharge rates.
 */
function computeTaxOnRealizedBase(normInc, cumCG, fySurcharges, allow87A) {
  const t = computeTaxComponents_(normInc, cumCG, allow87A);

  const surNorm = t.netSlabTax * fySurcharges.rateNorm;
  const surCG = t.specTax * fySurcharges.rateCG;

  const totalTaxWithCess = (t.netSlabTax + t.specTax + surNorm + surCG) * 1.04;
  return round288B(totalTaxWithCess);
}

/**
 * Surcharge Engine implementing Clause (iv) Cap and Strict Sequential Bucket Draining.
 */
function computeSurchargeWithSequentialMR(totalInc, netSlabTax, specTax, normInc, cgObj) {
  if (totalInc <= 5000000) {
    return { surchargeNorm: 0, surchargeCG: 0, rateNorm: 0, rateCG: 0 };
  }

  let rateNorm = 0.10, rateCG = 0.10;
  if (totalInc > 20000000) {
    rateCG = 0.15; // Statutory 15% Cap on special rate capital gains

    // FIX (2): Clause (iv) test is "total income EXCLUDING dividend/111A/112/112A" vs Rs 2Cr.
    // STCG-Other (stcgSlab) is NOT one of the four excluded categories and must be counted
    // in this test alongside normInc.
    const inclNormalPool = normInc + (cgObj.stcgSlab || 0);
    rateNorm = (inclNormalPool > 20000000) ? 0.25 : 0.15;
  } else if (totalInc > 10000000) {
    rateNorm = 0.15;
    rateCG = 0.15;
  }

  let rawSurNorm = netSlabTax * rateNorm;
  let rawSurCG = specTax * rateCG;
  let totalRawTaxPlusSur = netSlabTax + specTax + rawSurNorm + rawSurCG;

  // Marginal Relief Threshold Determination
  let threshold = 5000000;
  if (totalInc > 20000000) threshold = 20000000;
  else if (totalInc > 10000000) threshold = 10000000;

  // Strict Sequential Bucket Draining: Slab -> 111A -> 112 -> 112A
  let excess = totalInc - threshold;
  let dSlab = normInc + (cgObj.stcgSlab || 0);
  let d111A = cgObj.stcg111a || 0;
  let d112 = cgObj.ltcg112 || 0;
  let d112A = cgObj.ltcg112a || 0;

  let red = Math.min(dSlab, excess); dSlab -= red; excess -= red;
  if (excess > 0) { red = Math.min(d111A, excess); d111A -= red; excess -= red; }
  if (excess > 0) { red = Math.min(d112, excess); d112 -= red; excess -= red; }
  if (excess > 0) { red = Math.min(d112A, excess); d112A -= red; excess -= red; }

  const threshCG = { stcgSlab: 0, stcg111a: d111A, ltcg112: d112, ltcg112a: d112A };
  const threshTaxBase = computeFY2025TaxBaseOnly(dSlab, threshCG);

  let threshSurRate = (threshold === 10000000) ? 0.10 : ((threshold === 20000000) ? 0.15 : 0);
  const threshTaxPlusSur = threshTaxBase * (1 + threshSurRate);
  const maxAllowed = threshTaxPlusSur + (totalInc - threshold);

  if (totalRawTaxPlusSur > maxAllowed) {
    let relief = totalRawTaxPlusSur - maxAllowed;
    let totalSur = Math.max(0, (rawSurNorm + rawSurCG) - relief);
    let ratio = (rawSurNorm + rawSurCG) > 0 ? totalSur / (rawSurNorm + rawSurCG) : 0;
    return {
      surchargeNorm: rawSurNorm * ratio,
      surchargeCG: rawSurCG * ratio,
      rateNorm: netSlabTax > 0 ? (rawSurNorm * ratio) / netSlabTax : 0,
      rateCG: specTax > 0 ? (rawSurCG * ratio) / specTax : 0
    };
  }

  return { surchargeNorm: rawSurNorm, surchargeCG: rawSurCG, rateNorm: rateNorm, rateCG: rateCG };
}

function computeFY2025TaxBaseOnly(normInc, cgObj) {
  let slabTax = computeSlabTaxNewRegime2025(normInc);
  let remBEL = Math.max(0, 400000 - normInc);

  let eff111A = cgObj.stcg111a || 0;
  let eff112 = cgObj.ltcg112 || 0;
  let eff112A = Math.max(0, (cgObj.ltcg112a || 0) - 125000);

  if (remBEL > 0) { let s = Math.min(eff111A, remBEL); eff111A -= s; remBEL -= s; }
  if (remBEL > 0) { let s = Math.min(eff112, remBEL); eff112 -= s; remBEL -= s; }
  if (remBEL > 0) { let s = Math.min(eff112A, remBEL); eff112A -= s; remBEL -= s; }

  return slabTax + (eff111A * 0.20) + (eff112 * 0.125) + (eff112A * 0.125);
}

function computeSlabTaxNewRegime2025(income) {
  if (income <= 400000) return 0;
  let tax = 0;
  if (income > 2400000) { tax += (income - 2400000) * 0.30; income = 2400000; }
  if (income > 2000000) { tax += (income - 2000000) * 0.25; income = 2000000; }
  if (income > 1600000) { tax += (income - 1600000) * 0.20; income = 1600000; }
  if (income > 1200000) { tax += (income - 1200000) * 0.15; income = 1200000; }
  if (income > 800000)  { tax += (income - 800000) * 0.10;  income = 800000; }
  if (income > 400000)  { tax += (income - 400000) * 0.05; }
  return tax;
}

/**
 * Shared by the full-year and realized-base computations (FIX 5): slab tax, special-rate taxes
 * (after the basic-exemption adjustment), Sec 87A rebate and Rs 12L marginal relief -- both
 * capped at slab-rate tax, so they never offset tax on special-rate gains -- and total income
 * (gross, incl. 111A/112/112A) for the Rs 12L test and the surcharge thresholds.
 */
function computeTaxComponents_(normInc, cgObj, allow87A) {
  const totalSlabInc = normInc + (cgObj.stcgSlab || 0);
  const slabTax = computeSlabTaxNewRegime2025(totalSlabInc);
  let remBEL = Math.max(0, 400000 - totalSlabInc); // Basic Exemption Limit Rs 4,00,000

  let eff111A = cgObj.stcg111a || 0;
  let eff112 = cgObj.ltcg112 || 0;
  let eff112A = Math.max(0, (cgObj.ltcg112a || 0) - 125000); // Sec 112A Rs 1.25L exemption

  if (remBEL > 0) { let s = Math.min(eff111A, remBEL); eff111A -= s; remBEL -= s; }
  if (remBEL > 0) { let s = Math.min(eff112, remBEL); eff112 -= s; remBEL -= s; }
  if (remBEL > 0) { let s = Math.min(eff112A, remBEL); eff112A -= s; remBEL -= s; }

  const specTax = eff111A * 0.20 + eff112 * 0.125 + eff112A * 0.125;
  const totalInc = totalSlabInc + (cgObj.stcg111a || 0) + (cgObj.ltcg112a || 0) + (cgObj.ltcg112 || 0);

  // Rs 12L test on TOTAL income (s.87A wording), unless NRT_CONFIG (NewRegimeTax.gs) says otherwise.
  const normalOnly = (typeof NRT_CONFIG !== 'undefined')
    ? NRT_CONFIG.REBATE_TEST_ON_NORMAL_INCOME_ONLY === true
    : false;

  let rebate = 0, marginalRelief = 0;
  if (allow87A) {
    const testInc = normalOnly ? totalSlabInc : totalInc;
    if (testInc <= 1200000) {
      rebate = Math.min(60000, slabTax);               // capped at slab-rate tax: never against 111A / 112 / 112A tax
    } else if (normalOnly) {
      marginalRelief = Math.max(0, slabTax - (testInc - 1200000));
    } else {
      // tax payable on total income minus income above Rs 12L, capped at slab-rate tax
      marginalRelief = Math.min(slabTax, Math.max(0, (slabTax + specTax) - (testInc - 1200000)));
    }
  }

  return {
    totalSlabInc: totalSlabInc,
    totalInc: totalInc,
    slabTax: slabTax,
    specTax: specTax,
    rebate: rebate,
    marginalRelief: marginalRelief,
    netSlabTax: Math.max(0, slabTax - rebate - marginalRelief)
  };
}

// ====================================================================
// DATE ENGINES & HELPER UTILITIES
// ====================================================================

function getQuarterIndexFromDate(dateInput) {
  if (!dateInput) return -1;
  let date = (dateInput instanceof Date) ? dateInput : new Date(dateInput);
  if (isNaN(date.getTime())) return -1;

  const y = date.getFullYear(), m = date.getMonth() + 1, d = date.getDate();
  if (y === 2025) {
    if (m < 4) return -1;
    if (m < 6 || (m === 6 && d <= 15)) return 0;
    if (m < 9 || (m === 9 && d <= 15)) return 1;
    if (m < 12 || (m === 12 && d <= 15)) return 2;
    return 3;
  } else if (y === 2026) {
    if (m < 3 || (m === 3 && d <= 31)) return 3; // Strict March 31 Cutoff
    return -1; // Post-March 31 is Self-Assessment Tax, NOT Advance Tax
  }
  return -1;
}

/**
 * FIX (4): sums INCREMENTAL rows 0..upToQuarterIndex (used only for q=0,1,2 / Jun,Sep,Dec).
 * Q4 (Mar) does NOT use this -- it uses the auto full-year row (cgByQuarter[3]) directly.
 */
function sumIncrementalCG_(cgByQuarter, upToQuarterIndex) {
  let res = { stcg111a: 0, ltcg112a: 0, ltcg112: 0, stcgSlab: 0 };
  const maxIdx = Math.min(upToQuarterIndex, 2); // only rows 0,1,2 are true increments
  for (let i = 0; i <= maxIdx; i++) {
    res.stcg111a += cgByQuarter[i].stcg111a;
    res.ltcg112a += cgByQuarter[i].ltcg112a;
    res.ltcg112 += cgByQuarter[i].ltcg112;
    res.stcgSlab += cgByQuarter[i].stcgSlab;
  }
  return res;
}

function getDueDateString(qIndex) {
  return ['15-Jun-2025', '15-Sep-2025', '15-Dec-2025', '15-Mar-2026'][qIndex] || '';
}

function round288B(amount) {
  return Math.round((Number(amount) || 0) / 10) * 10;
}

/**
 * FIX (3): column order corrected to match the sheet: STCG-111A, STCG-Other, LTCG-112, LTCG-112A.
 * Expects 4 rows: [Q1-incremental, Q2-incremental, Q3-incremental, FullYear-auto].
 */
function parseCgGrid_(range) {
  let cgByQuarter = Array.from({length: 4}, () => ({ stcg111a: 0, ltcg112a: 0, ltcg112: 0, stcgSlab: 0 }));
  if (!range || !Array.isArray(range)) return cgByQuarter;

  for (let i = 0; i < Math.min(range.length, 4); i++) {
    const row = range[i];
    if (Array.isArray(row)) {
      cgByQuarter[i].stcg111a = Number(row[0]) || 0;
      cgByQuarter[i].stcgSlab = Number(row[1]) || 0;
      cgByQuarter[i].ltcg112  = Number(row[2]) || 0;
      cgByQuarter[i].ltcg112a = Number(row[3]) || 0;
    }
  }
  return cgByQuarter;
}

/**
 * FIX (5e): flattens a range WITHOUT dropping blank cells, so positions are preserved
 * (callers already skip blank dates/amounts and treat a blank TDS cell as "not entered").
 */
function parse1DArray_(range) {
  if (range === undefined || range === null) return [];
  if (!Array.isArray(range)) return [range];
  return range.reduce((acc, val) => acc.concat(val), []);
}

// ====================================================================
// GOOGLE SHEETS CUSTOM FORMULAS
// ====================================================================

/**
 * Custom Formula: Returns ONLY Total 234C Interest.
 * Usage: =TAX_234C_TOTAL(netTax, netNormalInc, cgRange, payDatesRange, payAmountsRange, [tdsRange])
 * @customfunction
 */
function TAX_234C_TOTAL(netTax, netNormalInc, cgRange, payDatesRange, payAmountsRange, tdsRange) {
  let res = calculateSection234C(netTax, netNormalInc, cgRange, parse1DArray_(payDatesRange), parse1DArray_(payAmountsRange), parse1DArray_(tdsRange));
  return res.totalInterest;
}

/**
 * Custom Formula: Spills full 4-Quarter Breakdown Table.
 * Usage: =TAX_234C_TABLE(netTax, netNormalInc, cgRange, payDatesRange, payAmountsRange, [tdsRange])
 * @customfunction
 */
function TAX_234C_TABLE(netTax, netNormalInc, cgRange, payDatesRange, payAmountsRange, tdsRange) {
  let res = calculateSection234C(netTax, netNormalInc, cgRange, parse1DArray_(payDatesRange), parse1DArray_(payAmountsRange), parse1DArray_(tdsRange));
  let output = [
    ["Quarter", "Due Date", "Net Tax Base", "Req %", "Req Amount", "Buffer Met?", "Cum Paid", "Shortfall", "Interest"]
  ];
  if (res && res.breakdown) {
    res.breakdown.forEach(q => {
      output.push([
        q.quarter,
        q.dueDate,
        q.netTaxBase,
        q.requiredPercent,
        q.requiredAmount,
        q.bufferMet,
        q.cumulativePaid,
        q.shortfall,
        q.interest
      ]);
    });
    output.push(["TOTAL INTEREST", "", "", "", "", "", "", "", res.totalInterest]);
  }
  return output;
}