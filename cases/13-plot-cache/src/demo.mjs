import { open } from './session.mjs';
let calls = 0;
const draw = open(({ trace, overlay }) => {
  calls++;
  return `${trace.name}:${trace === overlay ? 'linked' : 'free'}`;
});
for (let frame = 0; frame < 3; frame++) {
  const trace = { name: 'speed' };
  console.log(draw({ trace, overlay: trace }));
}
console.log({ calls });
