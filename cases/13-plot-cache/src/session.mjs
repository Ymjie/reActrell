export function open(compile) {
  return function draw(graph) {
    return compile(graph);
  };
}
