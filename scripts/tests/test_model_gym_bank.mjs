// 示范中学启蒙题：不超出三、四年级课本，选项只用希腊语，不带封存真卷线索
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const load = (n) => JSON.parse(readFileSync(new URL(`../../frontend/src/data/model_gymnasium_${n}.json`, import.meta.url), 'utf8'));
const math = load('math');
const greek = load('greek');
const all = [...math, ...greek];

assert.equal(new Set(all.map((q) => q.id)).size, all.length, '题号重复');
for (const q of all) {
  assert.equal(new Set(q.options).size, 4, `${q.id} 选项应为 4 个且不重复`);
  assert.ok(q.options[q.answerIndex], `${q.id} 没有正确答案`);
  assert.ok(!/[\u4e00-\u9fff]/.test(q.options.join('') + q.greekStem), `${q.id} 题干或选项带中文`);
  const { svgDiagram, ...text } = q;
  assert.ok(!/真题|202[1-6]/.test(JSON.stringify(text)), `${q.id} 还标着真题或年份`);
}
// 三、四年级课本没有的内容
const BEYOND = /%|μέσο[ςυ]? όρο|πιθαν|μοίρες|°|αμβλεία|ισοσκελ|ισόπλευρ|κοινό πολλαπλάσιο|κοινός διαιρέτης|εμβαδόν.{0,3}κύκλ/i;
for (const q of math) assert.ok(!BEYOND.test(q.greekStem + q.options.join(' ')), `${q.id} 超出课本：${q.greekStem}`);
for (const q of math.filter((x) => x.grade === 3)) assert.ok(!/περίμετρ|εμβαδ/i.test(q.greekStem), `${q.id} 周长、面积是四年级词`);
// 和封存真卷太像的题不能回来
for (const id of ['mg_math_g4_007', 'mg_math_g4_030', 'mg_math_g4_045', 'mg_gr_013', 'mg_gr_014', 'mg_gr_059', 'mg_gr_060', 'mg_gr_104'])
  assert.ok(!all.some((q) => q.id === id), `${id} 应已停用`);
// 每日 8 题每科要 3 道四年级 + 1 道三年级，两边都要够用
for (const [n, b] of [['数学', math], ['希腊语', greek]]) for (const g of [3, 4])
  assert.ok(b.filter((q) => q.grade === g).length >= 30, `${n} ${g} 年级题太少`);
console.log(`启蒙题检查通过：数学 ${math.length}，希腊语 ${greek.length}`);
