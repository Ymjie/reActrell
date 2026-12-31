export function audit(stock, report) {
  const cancel = stock.watch(value => report(value, stock.total()));
  return { receive: n => stock.add(n), close: cancel };
}
