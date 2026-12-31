export function createPrinter(stages) {
  return function print(job) {
    const item = stages.lookup(job);
    const page = stages.layout(item, job);
    return stages.stamp(page, job.copies);
  };
}
