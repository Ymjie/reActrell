/**
 * 为测试用途预建任务措辞召回索引。
 *
 * 用法：node build_recall_index.mjs <项目根目录> <ref> <提示词文本...>
 *
 * 模拟效果：Agent 在 Pi 会话里发布方法时，Pi 适配器从用户提示词和
 * 任务单标题中提取指纹并写入 .actrell/recall/<ref>/keys.json。
 * 这里直接用命令行传入文本，省去真实 Pi 会话。
 */
import { rootAt } from '../skills/reactrell/lib/files.mjs';
import { Workshop } from '../skills/reactrell/lib/workspace.mjs';
import { recall, remember, taskKeys } from '../skills/reactrell/lib/recall.mjs';

const [root, ref, ...texts] = process.argv.slice(2);
if (!root || !ref || !texts.length) {
  process.stderr.write('用法: node build_recall_index.mjs <root> <ref> <文本...>\n');
  process.exit(1);
}

const keys = new Set();
for (const text of texts) {
  for (const key of taskKeys(text)) keys.add(key);
}

const workshop = new Workshop(await rootAt(root));
if (!keys.size) throw new Error('来源任务没有可用指纹，请检查输入与 REACTRELL_RECALL 设置');
await remember(workshop, ref, keys);
const { records } = await workshop.catalog({ hints: true });
if ((await recall(workshop.root, records, keys))?.ref !== ref) throw new Error(`索引回读失败：${ref}`);
console.log(JSON.stringify({ ref, keys: keys.size }));
