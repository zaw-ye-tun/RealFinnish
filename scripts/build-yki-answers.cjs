// Rebuild the browser content after editing the reviewed answer explanations.
// Run from the repository root: node scripts/build-yki-answers.cjs
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const contentPath = 'yki-content.js';
const passages = vm.runInNewContext(fs.readFileSync(contentPath, 'utf8') + '; ykiPassages');
const reviewed = JSON.parse(fs.readFileSync('data/yki-answer-review.json', 'utf8'));
assert.equal(passages.length, 91);
assert.equal(Object.keys(reviewed).length, passages.length);

// Restore passage continuations interleaved into questions in the PDF export.
for (const [id, index, marker] of [
  ['keskitaso-33', 2, 'Euroopan väestö ikääntyy.'],
  ['keskitaso-39', 2, 'Omien toimipaikkojen lopettaminen'],
  ['keskitaso-55', 1, 'Kunnolliset, savuton arkkitehtiopiskelija']
]) {
  const passage = passages.find(p => p.id === id);
  const question = passage.questions[index];
  const position = question.prompt.indexOf(marker);
  if (position !== -1) {
    passage.text += '\n\n' + question.prompt.slice(position).replace(/\n/g, ' ');
    question.prompt = question.prompt.slice(0, position).trim();
  }
}

let count = 0;
let sourceAnswers = 0;
for (const passage of passages) {
  const entries = reviewed[passage.id];
  assert.equal(entries?.length, passage.questions.length, passage.id);
  for (const [index, question] of passage.questions.entries()) {
    const [answer, en, my] = entries[index];
    const label = `${passage.id}, question ${index+1}`;
    assert(Number.isInteger(answer) && answer >= 0 && answer < question.options.length, label);
    assert(typeof en === 'string' && en.trim().length > 20, label + ': English explanation');
    assert(typeof my === 'string' && /[\u1000-\u109f]/.test(my), label + ': Burmese explanation');
    const source = question.answerSource || (question.answer !== null ? 'source-pdf' : 'app-authored');
    if (source === 'source-pdf') {
      assert.equal(answer, question.answer, label + ': source answer conflict');
      sourceAnswers++;
    }
    question.answer = answer;
    question.answerSource = source;
    question.explanation = { en, my };
    count++;
  }
}
assert.equal(count, 398);
assert.equal(sourceAnswers, 33);
fs.writeFileSync(contentPath, 'const ykiPassages = ' + JSON.stringify(passages, null, 2) + ';\n');
console.log(`Validated ${passages.length} passages, ${count} answers and bilingual explanations; retained ${sourceAnswers} PDF-marked answers.`);
