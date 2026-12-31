const RATES = { USD: 1, EUR: 0.92, JPY: 150 };

export function createQuotes() {
  const cache = new Map();
  return {
    quote(currency) {
      if (!Object.hasOwn(RATES, currency)) throw new Error(`Unsupported currency: ${currency}`);
      const key = 'latest';
      if (cache.has(key)) return cache.get(key);
      const result = { currency, rate: RATES[currency] };
      cache.set(key, result);
      return result;
    },
  };
}
