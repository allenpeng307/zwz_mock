#!/usr/bin/env node
/**
 * 题库 jsonl 体检工具（零依赖，Node 18+）
 *
 * 用途：在把一份新的题目 jsonl 导进系统之前，先判断它"能不能用、字段是否一致、有没有和已有题库重复"。
 *
 * 用法：
 *   node tools/inspect-jsonl.mjs <file1.jsonl> [file2.jsonl ...]
 *
 * 判读方式见 docs/11-题库导入规范.md 第 8 节。
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

// ---------- 常量 ----------

const ZERO_WIDTH = /[\u200b\u200c\u200d\ufeff\u2060\u00a0]/g;
const HTML_TAG = /<\/?([a-zA-Z][a-zA-Z0-9]*)[^>]*>/g;

/** 我们 schema 的净化白名单（docs/02 3.2 + 11 章 4.1 的 ita 映射前兼容） */
const ALLOWED_TAGS = new Set([
  'p', 'br', 'b', 'i', 'u', 'strong', 'em', 'sub', 'sup', 'span',
  'table', 'thead', 'tbody', 'tr', 'th', 'td', 'ul', 'ol', 'li', 'img', 'hr',
]);

/** 官方 4 个 R&W domain（用于判断 qtype 前缀是否可映射） */
const RW_DOMAINS = [
  'Craft and Structure',
  'Information and Ideas',
  'Standard English Conventions',
  'Expression of Ideas',
];

const MATH_DOMAINS = [
  'Algebra',
  'Advanced Math',
  'Problem-Solving and Data Analysis',
  'Geometry and Trigonometry',
];

const ALL_DOMAINS = [...RW_DOMAINS, ...MATH_DOMAINS];

// ---------- 工具函数 ----------

const stripTags = (s) => String(s ?? '').replace(HTML_TAG, ' ');
const stripZeroWidth = (s) => String(s ?? '').replace(ZERO_WIDTH, '');
const collapse = (s) => s.replace(/\s+/g, ' ').trim();

/** 仅用于比对指纹，不用于展示 */
function normalizeForFingerprint(s) {
  return collapse(
    stripZeroWidth(stripTags(s))
      .toLowerCase()
      .replace(/[\u2018\u2019]/g, "'")
      .replace(/[\u201c\u201d]/g, '"')
      .replace(/[\u2013\u2014]/g, '-')
  );
}

function contentFingerprint(q) {
  const passage = normalizeForFingerprint(q.readingMaterial);
  const stem = normalizeForFingerprint(q.content);
  const choices = (q.options ?? [])
    .map((o) => normalizeForFingerprint(o.option))
    .sort();
  const answer = choices.length
    ? normalizeForFingerprint(
        (q.options ?? []).find((o) => Number(o.isAnswer) === 1)?.option ?? ''
      )
    : '';
  const raw = [passage, stem, ...choices, 'ANSWER:' + answer].join('|');
  return crypto.createHash('sha256').update(raw).digest('hex').slice(0, 16);
}

function trigrams(s) {
  const t = normalizeForFingerprint(s).replace(/ /g, '');
  const set = new Set();
  for (let i = 0; i + 3 <= t.length; i++) set.add(t.slice(i, i + 3));
  return set;
}

function jaccard(a, b) {
  if (!a.size || !b.size) return 0;
  let inter = 0;
  for (const x of a) if (b.has(x)) inter++;
  return inter / (a.size + b.size - inter);
}

function findZeroWidthFields(obj, prefix = '', out = []) {
  if (obj === null || obj === undefined) return out;
  if (typeof obj === 'string') {
    if (ZERO_WIDTH.test(obj)) {
      ZERO_WIDTH.lastIndex = 0;
      out.push(prefix);
    }
  } else if (Array.isArray(obj)) {
    obj.forEach((v, i) => findZeroWidthFields(v, `${prefix}[${i}]`, out));
  } else if (typeof obj === 'object') {
    for (const k of Object.keys(obj)) findZeroWidthFields(obj[k], `${prefix}.${k}`, out);
  }
  return out;
}

function badTags(html) {
  const found = new Set();
  for (const m of String(html ?? '').matchAll(HTML_TAG)) {
    if (!ALLOWED_TAGS.has(m[1].toLowerCase())) found.add(m[1].toLowerCase());
  }
  return [...found];
}

function pad(s, n) {
  s = String(s);
  const w = [...s].reduce((acc, ch) => acc + (ch.charCodeAt(0) > 255 ? 2 : 1), 0);
  return s + ' '.repeat(Math.max(0, n - w));
}

const ok = (b) => (b ? 'OK  ' : 'FAIL');
const warn = (b) => (b ? 'OK  ' : 'WARN');

// ---------- 单文件解析 ----------

function parseFile(file) {
  const rel = path.basename(file);
  const result = { file: rel, path: file, fatal: null, meta: null, questions: [], raw: null };

  if (!fs.existsSync(file)) {
    result.fatal = '文件不存在';
    return result;
  }
  const buf = fs.readFileSync(file);
  result.sizeBytes = buf.length;
  result.hasBOM = buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf;

  const text = buf.toString('utf8');
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  result.lineCount = lines.length;

  const badLines = [];
  for (let i = 0; i < lines.length; i++) {
    try {
      const obj = JSON.parse(lines[i]);
      if (obj.__meta__) result.meta = obj.__meta__;
      else result.questions.push({ __line: i + 1, ...obj });
    } catch (e) {
      badLines.push(i + 1);
    }
  }
  result.badLines = badLines;
  result.parseRate = lines.length ? (lines.length - badLines.length) / lines.length : 0;

  if (!result.meta) result.fatal = '缺少 __meta__ 行（第一行应为元信息）';
  return result;
}

// ---------- 单文件检查 ----------

function checkFile(parsed) {
  const issues = { error: [], warn: [] };
  const qs = parsed.questions;

  // 文件级
  if (parsed.hasBOM) issues.warn.push('文件带 UTF-8 BOM，需要在读取时剥掉');
  if (parsed.badLines.length) issues.error.push(`${parsed.badLines.length} 行无法解析（行号 ${parsed.badLines.join(',')}）`);
  if (parsed.meta && parsed.meta.qsNum != null && parsed.meta.qsNum !== qs.length) {
    issues.error.push(`__meta__.qsNum=${parsed.meta.qsNum} 与实际题数 ${qs.length} 不一致（文件可能被截断）`);
  }

  const ids = new Set();
  const dupIds = [];
  for (const q of qs) {
    if (ids.has(q.id)) dupIds.push(q.id);
    ids.add(q.id);
  }
  if (dupIds.length) issues.error.push(`文件内 id 重复：${dupIds.slice(0, 5).join(',')}`);

  // 组分布（判断 module 数量）
  const groups = {};
  for (const q of qs) groups[q.ztgroup ?? 'null'] = (groups[q.ztgroup ?? 'null'] || 0) + 1;

  // 题号连续性
  const sorts = qs.map((q) => Number(q.ztsort)).filter((n) => Number.isFinite(n)).sort((a, b) => a - b);
  const sortGaps = [];
  for (let i = 1; i < sorts.length; i++) if (sorts[i] - sorts[i - 1] !== 1) sortGaps.push(`${sorts[i - 1]}→${sorts[i]}`);
  if (sortGaps.length) issues.warn.push(`ztsort 不连续：${sortGaps.join(', ')}`);

  // 逐题
  const domainPrefixes = new Map();
  const skillSubs = new Set();
  let optNot4 = 0, ansNot1 = 0, emptyBoth = 0, hasPic = 0, zwFields = 0, unknownTags = 0;
  let noExplanation = 0, noPassage = 0, levelAllZero = true;

  for (const q of qs) {
    const opts = Array.isArray(q.options) ? q.options : [];
    if (opts.length !== 4) optNot4++;
    const ansCount = opts.filter((o) => Number(o.isAnswer) === 1).length;
    if (ansCount !== 1) ansNot1++;
    if (!String(q.readingMaterial ?? '').trim() && !String(q.content ?? '').trim()) emptyBoth++;
    if (!String(q.readingMaterial ?? '').trim()) noPassage++;
    if (!String(q.answers ?? '').trim()) noExplanation++;
    if (q.pic || q.contentPic || q.titlePic || opts.some((o) => o.pic)) hasPic++;
    if (findZeroWidthFields(q, '').length) zwFields++;
    if (Number(q.level) !== 0) levelAllZero = false;

    const htmlBlobs = [q.readingMaterial, q.content, q.answers, ...opts.map((o) => o.option)];
    for (const b of htmlBlobs) if (badTags(b).length) { unknownTags++; break; }

    // domain 前缀
    const prefix = String(q.qtype ?? '').split('-')[0].trim();
    domainPrefixes.set(prefix, (domainPrefixes.get(prefix) || 0) + 1);

    for (const k of q.knowledges ?? []) skillSubs.add(stripZeroWidth(k.knowledge ?? ''));
  }

  if (optNot4) issues.error.push(`${optNot4} 题选项数 ≠ 4`);
  if (ansNot1) issues.error.push(`${ansNot1} 题的 isAnswer=1 数量 ≠ 1`);
  if (emptyBoth) issues.error.push(`${emptyBoth} 题的材料与题干都为空`);
  if (hasPic) issues.error.push(`${hasPic} 题含图片（MVP 不支持）`);
  if (zwFields) issues.warn.push(`${zwFields} 题的字段含零宽字符（必须 strip，见 11 章 4.2）`);
  if (unknownTags) issues.warn.push(`${unknownTags} 题含白名单外标签（需映射，如 <ita> → <i>）`);
  if (noExplanation) issues.warn.push(`${noExplanation} 题缺少解析`);
  if (noPassage) issues.warn.push(`${noPassage} 题缺少阅读材料（仅当为 Math 题时可接受）`);

  // domain 前缀可映射性
  const unmapped = [...domainPrefixes.keys()].filter((p) => !ALL_DOMAINS.includes(p));
  if (unmapped.length) {
    issues.error.push(`qtype 前缀无法映射到官方 domain：${unmapped.join(' | ')}`);
  }

  return {
    issues, groups, sorts, domainPrefixes, skillSubs,
    stats: { optNot4, ansNot1, emptyBoth, hasPic, zwFields, unknownTags, noExplanation, noPassage, levelAllZero },
  };
}

// ---------- 输出 ----------

function printFileReport(parsed, checked) {
  const { issues, groups, domainPrefixes, skillSubs, stats } = checked;

  console.log(`\n${'='.repeat(72)}`);
  console.log(`文件：${parsed.file}`);
  console.log('='.repeat(72));

  if (parsed.fatal) {
    console.log(`  ✗ 致命：${parsed.fatal}`);
    return;
  }

  const m = parsed.meta ?? {};
  console.log(`  体积        ${(parsed.sizeBytes / 1024).toFixed(1)} KB`);
  console.log(`  行数        ${parsed.lineCount}  （题 ${parsed.questions.length} + meta 1）`);
  console.log(`  可解析率    ${(parsed.parseRate * 100).toFixed(1)}%   ${ok(parsed.parseRate === 1)}`);
  console.log(`  meta.label  ${m.label ?? '(空)'}`);
  console.log(`  meta 题数   ${m.qsNum ?? '(空)'}  vs 实际 ${parsed.questions.length}   ${ok(m.qsNum === parsed.questions.length)}`);
  console.log(`  BOM         ${parsed.hasBOM ? '有' : '无'}   ${warn(!parsed.hasBOM)}`);

  const groupKeys = Object.keys(groups);
  console.log(`  ztgroup     ${groupKeys.map((k) => `${k}:${groups[k]}题`).join('  ')}`);
  console.log(`  → 推断      ${groupKeys.length} 个 group（若每 group = 1 module，则本文件含 ${groupKeys.length} 个 module）`);

  console.log('\n  领域前缀（qtype 映射依据）：');
  for (const [p, n] of [...domainPrefixes.entries()].sort((a, b) => b[1] - a[1])) {
    const mapped = ALL_DOMAINS.includes(p) ? '✓' : '✗ 无法映射';
    console.log(`    ${pad(p || '(空)', 42)} ${String(n).padStart(3)}  ${mapped}`);
  }

  if (skillSubs.size) {
    console.log(`\n  二级知识点（${skillSubs.size} 种）：`);
    for (const s of [...skillSubs].sort()) console.log(`    ${pad(s, 60)}`);
  }

  console.log('\n  逐题检查：');
  console.log(`    选项数≠4            ${stats.optNot4}            ${ok(!stats.optNot4)}`);
  console.log(`    isAnswer 数量≠1     ${stats.ansNot1}            ${ok(!stats.ansNot1)}`);
  console.log(`    材料与题干皆空      ${stats.emptyBoth}            ${ok(!stats.emptyBoth)}`);
  console.log(`    含图片              ${stats.hasPic}            ${ok(!stats.hasPic)}`);
  console.log(`    含零宽字符          ${stats.zwFields}            ${warn(!stats.zwFields)}`);
  console.log(`    含白名单外标签      ${stats.unknownTags}            ${warn(!stats.unknownTags)}`);
  console.log(`    缺解析              ${stats.noExplanation}            ${warn(!stats.noExplanation)}`);
  console.log(`    缺阅读材料          ${stats.noPassage}            ${warn(!stats.noPassage)}`);
  console.log(`    level 全为 0        ${stats.levelAllZero ? '是' : '否'}           ${warn(stats.levelAllZero)} (难度字段不可用)`);

  console.log('\n  结论：');
  if (!issues.error.length) {
    console.log(`    ✅ 可导入   ${issues.warn.length ? `（${issues.warn.length} 项警告，不阻断）` : '（无警告）'}`);
  } else {
    for (const e of issues.error) console.log(`    ❌ ${e}`);
  }
  for (const w of issues.warn) console.log(`    ⚠️  ${w}`);
}

function printDuplicateReport(all) {
  console.log(`\n${'='.repeat(72)}`);
  console.log('跨文件 / 文件内查重');
  console.log('='.repeat(72));

  const items = [];
  for (const { parsed } of all) {
    for (const q of parsed.questions) {
      items.push({
        file: parsed.file,
        line: q.__line,
        id: q.id,
        fp: contentFingerprint(q),
        tri: trigrams(q.readingMaterial ?? ''),
        passage: (q.readingMaterial ?? '').slice(0, 60),
      });
    }
  }

  if (!items.length) {
    console.log('  无可比对题目。');
    return;
  }

  // 强重复：内容指纹相同
  const byFp = new Map();
  for (const it of items) {
    if (!byFp.has(it.fp)) byFp.set(it.fp, []);
    byFp.get(it.fp).push(it);
  }
  const strong = [...byFp.values()].filter((g) => g.length > 1);
  console.log(`\n  强重复（内容指纹完全相同，应只保留 1 份）：${strong.length} 组`);
  for (const g of strong) {
    console.log(`    ${g.map((x) => `${x.file}#${x.line}(id ${x.id})`).join('  ==  ')}`);
  }

  // 疑似重复：passage trigram 相似度 > 0.95 且不是同一条
  const suspected = [];
  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      const a = items[i], b = items[j];
      if (a.fp === b.fp) continue;
      if (a.file === b.file && Math.abs(a.line - b.line) > 200) continue;
      const sim = jaccard(a.tri, b.tri);
      if (sim > 0.95) suspected.push({ a, b, sim });
    }
  }
  console.log(`\n  疑似重复（passage 相似度 > 0.95，需人工确认）：${suspected.length} 组`);
  for (const { a, b, sim } of suspected.slice(0, 20)) {
    console.log(`    ${sim.toFixed(3)}  ${a.file}#${a.line}  ~  ${b.file}#${b.line}`);
    console.log(`           A: ${a.passage}…`);
    console.log(`           B: ${b.passage}…`);
  }
  if (suspected.length > 20) console.log(`    …… 另有 ${suspected.length - 20} 组未显示`);

  console.log(`\n  共 ${items.length} 道题参与查重。`);
  console.log('  判定口径见 docs/11-题库导入规范.md 8.4 节。');
}

// ---------- 主流程 ----------

const files = process.argv.slice(2);
if (!files.length) {
  console.log('用法：node tools/inspect-jsonl.mjs <file1.jsonl> [file2.jsonl ...]');
  process.exit(1);
}

const all = files.map((f) => {
  const parsed = parseFile(f);
  const checked = parsed.fatal ? null : checkFile(parsed);
  return { parsed, checked };
});

for (const { parsed, checked } of all) {
  if (checked) printFileReport(parsed, checked);
  else printFileReport(parsed, { issues: { error: [], warn: [] }, groups: {}, domainPrefixes: new Map(), skillSubs: new Set(), stats: {} });
}

if (all.filter((x) => x.checked).length >= 1) printDuplicateReport(all);

console.log('');
