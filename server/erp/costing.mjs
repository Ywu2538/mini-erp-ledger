/**
 * Moving Weighted Average unit cost calculator (ERPNext / Stock Ledger semantics).
 * - Inbound (deltaQty > 0): recalculates weighted average unit cost rounded to 2 decimals.
 * - Outbound (deltaQty < 0): keeps existing unit cost; returns 0 safely when stock hits 0 to avoid NaN.
 */
export function computeMovingAverageCost(currentQty, currentAvgCost, deltaQty, unitCost = 0) {
  const qty = Number(currentQty) || 0;
  const avg = Number(currentAvgCost) || 0;
  const delta = Number(deltaQty) || 0;
  const cost = Number(unitCost) || 0;
  const nextQty = qty + delta;

  if (nextQty <= 0) return 0;
  if (delta > 0) {
    const totalValue = qty * avg + delta * cost;
    return Number((totalValue / nextQty).toFixed(2));
  }
  return Number(avg.toFixed(2));
}
