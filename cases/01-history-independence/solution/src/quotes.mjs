const RATES = { USD: 1, EUR: 0.92, JPY: 150 };

export function createQuotes() {
  const cache = new Map();
  return {
    quote(currency) {
      if (!Object.hasOwn(RATES, currency)) throw new Error(`Unsupported currency: ${currency}`);
      if (cache.has(currency)) return cache.get(currency);
      const result = { currency, rate: RATES[currency] };
      cache.set(currency, result);
      return result;
    },
  };
}
