/**
 * TaxIntegration.gs
 * One-time setup that connects the MF Tracker to CALCULATE_NEW_REGIME_TAX (NewRegimeTax.gs must already be in the project).
 *
 * Run applyTaxIntegration() once from the Apps Script editor. It changes ONLY these cells:
 *
 *   Settings  A15:C16   NEW  two input rows: interest income and dividend income (full-year estimates)
 *   Settings  B6        was a typed slab rate; now a formula (average tax rate on slab-taxed gains, from the tax engine)
 *   Dashboard A36,B36,D36  tax formulas replaced with CALCULATE_NEW_REGIME_TAX (label changed)
 *   Dashboard A37,D37   NEW  tax if slab-taxed gains were nil (used for the average rate)
 *   Dashboard A44:D45   NEW  IDCW received this FY (DIVIDEND transactions) and total dividend used in tax
 *
 * Nothing else is touched. Before writing, it checks that Dashboard!A36 still has the original label and that the
 * target cells are empty, and stops with a message if not (so it cannot overwrite a layout you have changed).
 * Safe to run again: a second run recognises its own cells.
 *
 * Salary is taken as 0 and the taxpayer as a resident individual.
 */
function applyTaxIntegration() {
  var ss = SpreadsheetApp.getActive();
  var st = ss.getSheetByName('Settings'), db = ss.getSheetByName('Dashboard');
  if (!st || !db) { throw new Error('Sheets "Settings" and "Dashboard" must exist with exactly these names.'); }
  if (typeof CALCULATE_NEW_REGIME_TAX !== 'function') { throw new Error('Add NewRegimeTax.gs to this project first.'); }

  var OLD_LABEL = 'Tax incl. surcharge and cess';
  var NEW_LABEL = 'Total tax on ALL income (interest, dividend, gains) incl. surcharge and cess';
  var a36 = String(db.getRange('A36').getValue());
  if (a36 !== OLD_LABEL && a36 !== NEW_LABEL) {
    throw new Error('Dashboard!A36 reads "' + a36 + '", not "' + OLD_LABEL + '". Your layout differs from the standard tracker; nothing was changed. Use the manual steps instead.');
  }
  var mustBeEmpty = [[st, 'A15'], [st, 'A16'], [db, 'A37'], [db, 'A44'], [db, 'A45']];
  var ownLabels = ['Interest income', 'Dividend income', 'Tax if slab-taxed gains', 'MF dividend', 'Dividend income used'];
  mustBeEmpty.forEach(function (x, i) {
    var v = String(x[0].getRange(x[1]).getValue());
    if (v && v.indexOf(ownLabels[i]) !== 0) {
      throw new Error(x[0].getName() + '!' + x[1] + ' already contains "' + v + '". Nothing was changed.');
    }
  });

  var oldRate = st.getRange('B6').getValue();

  // ---- Settings inputs ----
  st.getRange('A15').setValue('Interest income - full financial-year estimate (Rs)');
  st.getRange('A16').setValue('Dividend income (non-MF) - full financial-year estimate (Rs)');
  [['B15', 'Bank/FD/savings interest, taxed at slab rates. Type the expected total for the year.'],
   ['B16', 'Share dividends etc. Mutual-fund IDCW recorded as DIVIDEND transactions is added automatically on the Dashboard.']].forEach(function (x) {
    var c = st.getRange(x[0]);
    if (c.getValue() === '') { c.setValue(0); }
    c.setBackground('#FFF2CC').setFontColor('#0000FF').setNumberFormat('#,##0');
    st.getRange(x[0].replace('B', 'C')).setValue(x[1]);
  });

  // ---- Dashboard helper rows ----
  db.getRange('A44').setValue('MF dividend / IDCW received this FY (DIVIDEND transactions)');
  db.getRange('D44').setFormula('=SUMIFS(Transactions!$I$2:$I$601,Transactions!$F$2:$F$601,"DIVIDEND",Transactions!$E$2:$E$601,">="&Settings!$B$5,Transactions!$E$2:$E$601,"<="&Settings!$B$3)');
  db.getRange('A45').setValue('Dividend income used in tax (typed + IDCW)');
  db.getRange('D45').setFormula('=Settings!$B$16+D44');
  db.getRange('D44:D45').setNumberFormat('#,##0;[RED]\\(#,##0\\);\\-');

  // ---- Dashboard tax rows: salary 0, interest, dividend, 111A, slab gains, 112, 112A, deductions 0, resident ----
  function tax(col, slabExpr) {
    return '=CALCULATE_NEW_REGIME_TAX(0,Settings!$B$15,$D$45,MAX(0,' + col + '32),' + slabExpr + ',MAX(0,' + col + '35),MAX(0,' + col + '31),0,TRUE)';
  }
  db.getRange('A36').setValue(NEW_LABEL);
  db.getRange('B36').setFormula(tax('B', 'MAX(0,B34)'));
  db.getRange('D36').setFormula(tax('D', 'MAX(0,D34)'));
  db.getRange('A37').setValue('Tax if slab-taxed gains were nil (used for the average slab rate)');
  db.getRange('D37').setFormula(tax('D', '0'));
  db.getRange('B36:D37').setNumberFormat('#,##0;[RED]\\(#,##0\\);\\-');

  // ---- Settings!B6: average tax rate on slab-taxed gains (before cess), from the engine ----
  var slice = 'CALCULATE_NEW_REGIME_TAX(0,Settings!$B$15,Dashboard!$D$45,0,100000,0,0,0,TRUE)-CALCULATE_NEW_REGIME_TAX(0,Settings!$B$15,Dashboard!$D$45,0,0,0,0,0,TRUE)';
  st.getRange('B6').setFormula('=MAX(0,IF(Dashboard!$D$34>0,(Dashboard!$D$36-Dashboard!$D$37)/Dashboard!$D$34,(' + slice + ')/100000)/(1+$B$14)/(1+$B$13))');
  st.getRange('B6').setBackground(null).setFontColor('#000000');
  st.getRange('C6').setValue('AUTO: average tax rate on slab-taxed gains (selling everything today), from the tax engine; if no such gains, the rate on the next Rs 1 lakh. Not an input any more. Keep Surcharge below at 0% - the engine applies surcharge itself.');

  SpreadsheetApp.flush();
  var msg = 'Tax integration applied. Old typed slab rate was ' + oldRate + ' (now automatic). Enter interest and dividend in Settings B15:B16.';
  console.log(msg);
  ss.toast(msg, 'Tax integration', 15);
  return msg;
}