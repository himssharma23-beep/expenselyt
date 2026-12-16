// Use saved currency amounts, never today's exchange rate, when displaying a row.
function tripExpenseMoney(expense, baseCurrency = 'INR', locale = 'en-IN') {
  const code = String(expense.original_currency_code || '').trim().toUpperCase();
  const hasOriginal = /^[A-Z]{3}$/.test(code) && expense.original_amount != null
    && expense.original_amount !== '' && Number.isFinite(Number(expense.original_amount));
  const currency = hasOriginal ? code : baseCurrency;
  const baseAmount = Number(expense.amount) || 0;
  const originalAmount = hasOriginal ? Number(expense.original_amount) : baseAmount;
  const foreign = hasOriginal && code !== baseCurrency;
  const quantity = Number(expense.quantity);
  let unitPrice = expense.unit_price == null ? null : Number(expense.unit_price) || 0;
  // The API uses the converted total as the unit price when a client omits it.
  if (foreign && unitPrice === baseAmount) {
    unitPrice = originalAmount / (Number.isFinite(quantity) && quantity > 0 ? quantity : 1);
  }
  function format(value, currencyCode = currency) {
    try {
      return new Intl.NumberFormat(locale || 'en-IN', { style: 'currency', currency: currencyCode,
        minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);
    } catch (_) { return `${currencyCode} ${Number(value).toFixed(2)}`; }
  }
  return {
    currency, total: format(originalAmount),
    price: unitPrice == null ? null : format(unitPrice),
    converted: foreign ? format(baseAmount, baseCurrency) : null,
    share: value => format(hasOriginal && baseAmount !== 0 ? Number(value) * originalAmount / baseAmount : Number(value)),
  };
}
// Keep the exact booked total even if the stored rate was rounded.
function savedTripConversion(expense) {
  const original = Number(expense.original_amount ?? expense.amount);
  const total = Number(expense.amount);
  const rate = Number(expense.conversion_rate);
  return { original, total, rate: rate > 0 ? rate : (original > 0 ? total / original : 1) };
}

function tripConvertedAmount(value, rate, saved) {
  if (value === '' || value == null) return '';
  if (saved && Number(value) === saved.original) return saved.total;
  return rate > 0 ? Math.round(Number(value) * rate * 100) / 100 : '';
}
if (typeof module !== 'undefined' && module.exports) module.exports = { tripExpenseMoney, savedTripConversion, tripConvertedAmount };
