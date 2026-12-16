import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import sanitizeHtml from 'sanitize-html';
import type { SkillDomain } from '@satmock/contracts';
import { QuestionInputSchema, type QuestionInput } from '@satmock/contracts';
import { buildDemoExam, prisma, toPlainText } from '@satmock/db';

const ALLOWED_TAGS = [
  'p', 'br', 'b', 'i', 'u', 'strong', 'em', 'sub', 'sup', 'span',
  'table', 'caption', 'thead', 'tbody', 'tr', 'th', 'td', 'ul', 'ol', 'li', 'img', 'hr',
];

const ALLOWED_ATTRIBUTES = {
  img: ['src', 'alt', 'width', 'height'],
  td: ['colspan', 'rowspan'],
  th: ['colspan', 'rowspan'],
  span: [],
};

const DOMAIN_MAP: Record<string, SkillDomain> = {
  'Craft and Structure': 'RW_CRAFT_AND_STRUCTURE',
  'Information and Ideas': 'RW_INFORMATION_AND_IDEAS',
  'Standard English Conventions': 'RW_STANDARD_ENGLISH_CONVENTIONS',
  'Expression of Ideas': 'RW_EXPRESSION_OF_IDEAS',
  'Algebra': 'MATH_ALGEBRA',
  'Advanced Math': 'MATH_ADVANCED_MATH',
  'Problem-Solving and Data Analysis': 'MATH_PROBLEM_SOLVING_AND_DATA_ANALYSIS',
  'Geometry and Trigonometry': 'MATH_GEOMETRY_AND_TRIGONOMETRY',
};

// 部分题目 qtype 为空时，按 knowledge 的题型前缀反查所属领域
const QUESTION_TYPE_DOMAIN: Record<string, string> = {
  'Words in Context': 'Craft and Structure',
  'Text Structure and Purpose': 'Craft and Structure',
  'Cross-Text Connections': 'Craft and Structure',
  'Central Ideas and Details': 'Information and Ideas',
  'Command of Evidence': 'Information and Ideas',
  'Inferences': 'Information and Ideas',
  'Quantitative Evidence': 'Information and Ideas',
  'Boundaries': 'Standard English Conventions',
  'Form, Structure, and Sense': 'Standard English Conventions',
  'Transitions': 'Expression of Ideas',
  'Rhetorical Synthesis': 'Expression of Ideas',
};

const QTYPE_ALIASES: Record<string, { domain: string; questionType: string }> = {
  '动词时态/语气/语态': {
    domain: 'Standard English Conventions',
    questionType: 'Form, Structure, and Sense',
  },
};

const CHOICE_KEYS = ['A', 'B', 'C', 'D'] as const;
type ChoiceKey = (typeof CHOICE_KEYS)[number];

const ZERO_WIDTH = /[\u200b\u200c\u200d\ufeff\u2060]/g;
const IMG_SRC = /(<img\b[^>]*?\bsrc\s*=\s*)(["'])([^"']*)\2/gi;

// 图片按内容哈希命名后统一存放，API 用这个固定前缀对外提供
const IMAGE_DIR = resolve(process.cwd(), 'data/uploads/question-images');
const IMAGE_URL_PREFIX = '/api/static/question-images';

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function cleanHtml(input: unknown): string | null {
  if (typeof input !== 'string' || input.trim() === '') return null;
  const mapped = input.replace(/<ita>/gi, '<i>').replace(/<\/ita>/gi, '</i>');
  const stripped = mapped.replace(ZERO_WIDTH, '');
  const sanitized = sanitizeHtml(stripped, {
    allowedTags: ALLOWED_TAGS,
    allowedAttributes: ALLOWED_ATTRIBUTES,
  }).trim();
  return sanitized === '' ? null : sanitized;
}

function textToHtml(input: unknown): string | null {
  if (typeof input !== 'string' || input.trim() === '') return null;
  const stripped = input.replace(ZERO_WIDTH, '');
  const paragraphs = stripped
    .split(/\r?\n\s*\r?\n/)
    .map((part) => part.trim())
    .filter((part) => part !== '');
  if (paragraphs.length === 0) return null;
  return paragraphs
    .map((part) => `<p>${escapeHtml(part).replace(/\r?\n/g, '<br>')}</p>`)
    .join('');
}

function cleanText(input: unknown): string | null {
  if (typeof input !== 'string') return null;
  const stripped = input.replace(ZERO_WIDTH, '').replace(/\s+/g, ' ').trim();
  return stripped === '' ? null : stripped;
}

function numberOrNull(input: unknown): number | null {
  if (input === null || input === undefined || input === '') return null;
  const value = Number(input);
  return Number.isFinite(value) ? value : null;
}

function integerOrNull(input: unknown): number | null {
  const value = numberOrNull(input);
  return value !== null && Number.isInteger(value) ? value : null;
}

function percentOrNull(input: unknown): number | null {
  const value = numberOrNull(input);
  if (value === null) return null;
  return Math.round(Math.min(100, Math.max(0, value)));
}

function imageHtml(servedUrl: string): string {
  return `<p><img src="${servedUrl}" alt=""></p>`;
}

type RawQuestion = Record<string, any>;

type SourceMeta = {
  sourceExamExternalId: string;
  sourceExamTitle: string;
  series: string | null;
  category: string | null;
  moduleExternalKey: string;
  moduleTitle: string;
  subject: string;
  orderIndex: number;
  questionCount: number;
  refCorrectRate: number | null;
  refMedianScore: number | null;
  refDiscrimination: number | null;
  refLevel: number | null;
};

function parseMeta(rawMeta: RawQuestion, label: string | null): SourceMeta {
  const zhentiId = integerOrNull(rawMeta.zhentiId);
  if (zhentiId === null || zhentiId <= 0) {
    throw new Error('__meta__.zhentiId 缺失或不是正整数，无法确定真题卷');
  }

  const inclz1 = integerOrNull(rawMeta.inclz1);
  const inclz2 = integerOrNull(rawMeta.inclz2);
  if (inclz2 === null || inclz2 <= 0) {
    throw new Error('__meta__.inclz2 缺失或不是正整数，无法确定真题 module');
  }
  const slot = inclz2 % 10;
  if (slot < 1) {
    throw new Error(`__meta__.inclz2=${inclz2} 无法换算成 module 顺序`);
  }

  if (label === null) {
    throw new Error('缺少 __meta__.label，无法确定真题卷标题');
  }
  const parts = label
    .split('/')
    .map((part) => part.trim())
    .filter((part) => part !== '');
  const sourceExamTitle = parts[0] ?? label;
  const moduleTitle = parts.length > 1 ? parts.slice(1).join(' / ') : label;

  const level = integerOrNull(rawMeta.level);
  return {
    sourceExamExternalId: String(zhentiId),
    sourceExamTitle,
    series: cleanText(rawMeta.source),
    category: cleanText(rawMeta.category),
    moduleExternalKey: String(inclz2),
    moduleTitle,
    subject: cleanText(rawMeta.parentInstruction?.label) ?? (inclz1 === 3 ? '数学' : '读写'),
    // 读写 module 11/12/13 排在前三，数学 31/32/33 接在后面
    orderIndex: (inclz1 === 3 ? 3 : 0) + slot,
    questionCount: integerOrNull(rawMeta.qsNum) ?? 0,
    refCorrectRate: percentOrNull(rawMeta.cratepercent),
    refMedianScore: integerOrNull(rawMeta.medianScore),
    refDiscrimination: numberOrNull(rawMeta.discrimination),
    refLevel: level !== null && level >= 1 && level <= 5 ? level : null,
  };
}

type ImageEntry = {
  questionId: string;
  field: string;
  sourceUrl: string | null;
  file: string;
  md5: string;
  ext: string;
  byteSize: number;
  sourcePath: string;
};

type ImportedImage = Omit<ImageEntry, 'questionId' | 'sourcePath'> & { sourcePath: string };

function normalizeExt(input: unknown): string | null {
  if (typeof input !== 'string') return null;
  const ext = input.trim().toLowerCase().replace(/^\./, '');
  return /^[a-z0-9]{1,5}$/.test(ext) ? ext : null;
}

function md5OfFile(path: string): string {
  return createHash('md5').update(readFileSync(path)).digest('hex');
}

// images.jsonl 由取题脚本生成，记录了每张图的原始地址与本地文件，这里按 questionId 归并
function loadImageManifest(questionsPath: string): {
  byQuestion: Map<string, ImageEntry[]>;
  errors: string[];
} {
  const moduleDir = dirname(questionsPath);
  const manifestPath = join(moduleDir, 'images.jsonl');
  const byQuestion = new Map<string, ImageEntry[]>();
  const errors: string[] = [];
  if (!existsSync(manifestPath)) {
    return { byQuestion, errors };
  }

  const lines = readFileSync(manifestPath, 'utf8')
    .split(/\r?\n/)
    .filter((line) => line.trim() !== '');

  lines.forEach((line, index) => {
    const position = index + 1;
    const raw = JSON.parse(line) as RawQuestion;
    if (raw.status !== 'ok') {
      errors.push(
        `images.jsonl 第 ${position} 行状态为 ${String(raw.status)}，图片未落盘（${
          String(raw.error ?? '无错误信息')
        }）`
      );
      return;
    }
    const questionId =
      raw.questionId === null || raw.questionId === undefined ? null : String(raw.questionId);
    const relativeFile = cleanText(raw.file);
    if (questionId === null || relativeFile === null) {
      errors.push(`images.jsonl 第 ${position} 行缺少 questionId 或 file`);
      return;
    }
    const sourcePath = join(moduleDir, relativeFile);
    if (!existsSync(sourcePath)) {
      errors.push(`images.jsonl 第 ${position} 行的文件不存在：${relativeFile}`);
      return;
    }
    const ext = normalizeExt(raw.format) ?? normalizeExt(raw.ext);
    if (ext === null) {
      errors.push(`images.jsonl 第 ${position} 行缺少可识别的图片后缀`);
      return;
    }
    const md5 = md5OfFile(sourcePath);
    const declaredMd5 = cleanText(raw.md5);
    if (declaredMd5 !== null && declaredMd5 !== md5) {
      errors.push(`images.jsonl 第 ${position} 行的 md5 与文件内容不一致：${relativeFile}`);
      return;
    }

    const entry: ImageEntry = {
      questionId,
      field: cleanText(raw.field) ?? 'unknown',
      sourceUrl: cleanText(raw.url),
      file: `${md5}.${ext}`,
      md5,
      ext,
      byteSize: statSync(sourcePath).size,
      sourcePath,
    };
    const list = byQuestion.get(questionId) ?? [];
    list.push(entry);
    byQuestion.set(questionId, list);
  });

  return { byQuestion, errors };
}

type ConvertedRow = {
  lineNumber: number;
  sourceId: string;
  sourceOrder: number;
  externalId: string;
  payload: QuestionInput | null;
  refCorrectRate: number | null;
  refSampleSize: number | null;
  refDiscrimination: number | null;
  images: ImportedImage[];
  errors: string[];
  warnings: string[];
};

function convert(
  raw: RawQuestion,
  lineNumber: number,
  meta: SourceMeta,
  images: ImageEntry[],
  seenIds: Set<string>
): ConvertedRow {
  const errors: string[] = [];
  const warnings: string[] = [];

  const sourceId = String(raw.id ?? '');
  const sourceOrder = Number(raw.ztsort ?? 0);
  if (!sourceId) errors.push('缺少 id');
  if (!Number.isInteger(sourceOrder) || sourceOrder <= 0) errors.push('缺少 ztsort');
  if (sourceId && seenIds.has(sourceId)) errors.push(`id ${sourceId} 在文件内重复`);
  if (sourceId) seenIds.add(sourceId);

  if (integerOrNull(raw.zhentiId) !== Number(meta.sourceExamExternalId)) {
    errors.push('题目的 zhentiId 与 __meta__ 不一致');
  }
  const ztgroup = integerOrNull(raw.ztgroup);
  if (ztgroup !== null && String(ztgroup) !== meta.moduleExternalKey) {
    errors.push(`题目的 ztgroup=${ztgroup} 与 __meta__.inclz2 不一致`);
  }

  const options = Array.isArray(raw.options) ? raw.options : [];
  if (options.length !== 4) errors.push(`选项数为 ${options.length}，要求 4 个`);

  const answers = options.filter((option: RawQuestion) => Number(option.isAnswer) === 1);
  if (answers.length !== 1) errors.push(`正确选项数为 ${answers.length}，要求 1 个`);

  const importedImages = new Map<string, ImportedImage>();
  const takeImage = (url: string, field: string): string | null => {
    const entry = images.find((item) => item.sourceUrl === url);
    if (!entry) {
      errors.push(`图片地址没有对应的 images.jsonl 记录：${url}`);
      return null;
    }
    if (!importedImages.has(entry.file)) {
      importedImages.set(entry.file, {
        file: entry.file,
        md5: entry.md5,
        ext: entry.ext,
        byteSize: entry.byteSize,
        field,
        sourceUrl: entry.sourceUrl,
        sourcePath: entry.sourcePath,
      });
    }
    return `${IMAGE_URL_PREFIX}/${entry.file}`;
  };

  const rewriteImages = (html: string, field: string): string =>
    html.replace(IMG_SRC, (match, prefix: string, quote: string, url: string) => {
      const served = takeImage(url.replace(/&amp;/g, '&'), field);
      return served === null ? match : `${prefix}${quote}${served}${quote}`;
    });

  // 旧导出把 HTML 内容放在 *JME 字段里，普通字段为空；两套字段都读，优先普通字段
  let passageHtml = cleanHtml(raw.readingMaterial) ?? cleanHtml(raw.readingMaterialJME);
  if (passageHtml !== null) passageHtml = rewriteImages(passageHtml, 'readingMaterial');
  const titlePic = cleanText(raw.titlePic);
  if (titlePic) {
    const served = takeImage(titlePic, 'titlePic');
    if (served) passageHtml = `${imageHtml(served)}${passageHtml ?? ''}`;
  }

  let stemHtml = cleanHtml(raw.content) ?? cleanHtml(raw.contentJME);
  if (stemHtml !== null) stemHtml = rewriteImages(stemHtml, 'content');
  const contentPic = cleanText(raw.contentPic);
  if (contentPic) {
    const served = takeImage(contentPic, 'contentPic');
    if (served) stemHtml = `${stemHtml ?? ''}${imageHtml(served)}`;
  }
  const pic = cleanText(raw.pic);
  if (pic) {
    const served = takeImage(pic, 'pic');
    if (served) stemHtml = `${stemHtml ?? ''}${imageHtml(served)}`;
  }

  if (raw.pics !== null && raw.pics !== undefined && !Array.isArray(raw.pics)) {
    errors.push('pics 字段结构无法识别');
  }
  if (Array.isArray(raw.pics)) {
    for (const item of raw.pics) {
      const url =
        typeof item === 'string' ? cleanText(item) : cleanText(item?.url ?? item?.pic ?? item?.src);
      if (url === null) {
        errors.push('pics 中存在无法识别的图片地址');
        continue;
      }
      const served = takeImage(url, 'pics');
      if (served) stemHtml = `${stemHtml ?? ''}${imageHtml(served)}`;
    }
  }

  if (!passageHtml && !stemHtml) errors.push('阅读材料与题干都为空');

  // knowledge 形如 B-C 或 A-B，A 与 B 都可能自带连字符，优先按已知题型前缀切分
  const knowledgeList = Array.isArray(raw.knowledges) ? raw.knowledges : [];
  const knowledgeRaw = cleanText(knowledgeList[0]?.knowledge) ?? '';

  const qtypeRaw = cleanText(raw.qtype) ?? '';
  let domainPrefix = '';
  let questionType: string | null = null;
  let qtypeMissing = false;
  const qtypeAlias = qtypeRaw === '' ? undefined : QTYPE_ALIASES[qtypeRaw];
  if (qtypeAlias) {
    domainPrefix = qtypeAlias.domain;
    questionType = qtypeAlias.questionType;
    warnings.push(`qtype ${qtypeRaw} 已按别名映射为 ${domainPrefix} / ${questionType}`);
  } else if (qtypeRaw !== '') {
    const domainDash = qtypeRaw.indexOf('-');
    domainPrefix = (domainDash >= 0 ? qtypeRaw.slice(0, domainDash) : qtypeRaw).trim();
    const typePart = domainDash >= 0 ? qtypeRaw.slice(domainDash + 1).trim() : '';
    questionType = typePart === '' ? null : typePart;
    if (questionType === null) errors.push(`qtype 缺少题型（B 部分）：${qtypeRaw}`);
  } else {
    qtypeMissing = true;
  }

  let knowledgeDomain = '';
  let knowledgeBody = knowledgeRaw;
  if (knowledgeRaw !== '') {
    const matchedDomain = Object.keys(DOMAIN_MAP).find((domain) => knowledgeRaw.startsWith(`${domain}-`));
    if (matchedDomain) {
      knowledgeDomain = matchedDomain;
      knowledgeBody = knowledgeRaw.slice(matchedDomain.length + 1).trim();
    }
  }

  let knowledgeType = '';
  let knowledgePoint: string | null = null;
  if (knowledgeBody !== '') {
    const knownTypes = [questionType, ...Object.keys(QUESTION_TYPE_DOMAIN)]
      .filter((item): item is string => typeof item === 'string' && item !== '')
      .sort((left, right) => right.length - left.length);
    const matchedType = knownTypes.find(
      (item) => knowledgeBody === item || knowledgeBody.startsWith(`${item}-`)
    );
    if (matchedType !== undefined) {
      knowledgeType = matchedType;
      const rest = knowledgeBody === matchedType ? '' : knowledgeBody.slice(matchedType.length + 1).trim();
      knowledgePoint = rest === '' ? null : rest;
    } else {
      const pointDash = knowledgeBody.indexOf('-');
      knowledgeType = (pointDash >= 0 ? knowledgeBody.slice(0, pointDash) : knowledgeBody).trim();
      const rest = pointDash >= 0 ? knowledgeBody.slice(pointDash + 1).trim() : '';
      knowledgePoint = rest === '' ? null : rest;
    }
  }

  if (qtypeMissing) {
    if (knowledgeType !== '') {
      // 部分题目 qtype 为空，按 knowledge 的题型前缀补出题型并反查领域
      questionType = knowledgeType;
      domainPrefix = knowledgeDomain || QUESTION_TYPE_DOMAIN[knowledgeType] || '';
      if (domainPrefix === '') {
        errors.push(`knowledge 的题型无法推断领域：${knowledgeRaw}`);
      } else {
        warnings.push(`qtype 为空，已按题型 ${knowledgeType} 推断领域 ${domainPrefix}`);
      }
    } else {
      errors.push('qtype 与 knowledge 都为空，无法确定题型与领域');
    }
  }
  const skillDomain = DOMAIN_MAP[domainPrefix];
  if (!skillDomain) errors.push(`qtype 前缀无法映射到官方 domain：${domainPrefix || '(空)'}`);

  if (knowledgeRaw === '') {
    warnings.push('缺少知识点（knowledges 为空）');
  } else if (knowledgePoint === null) {
    warnings.push(`knowledge 缺少知识点（C 部分）：${knowledgeRaw}`);
  } else if (questionType !== null && knowledgeType !== '' && knowledgeType !== questionType) {
    warnings.push(`知识点前缀与题型不一致：${knowledgeType} / ${questionType}`);
  }

  const sortedOptions = options
    .slice()
    .sort((a: RawQuestion, b: RawQuestion) => Number(a.order) - Number(b.order));

  const choices = sortedOptions.map((option: RawQuestion, index: number) => {
    let html = cleanHtml(option.option) ?? cleanHtml(option.optJME) ?? '';
    if (html !== '') html = rewriteImages(html, 'option');
    const optionPic = cleanText(option.pic);
    if (optionPic) {
      const served = takeImage(optionPic, 'option');
      if (served) html = `${html}${imageHtml(served)}`;
    }
    return { key: CHOICE_KEYS[index] as ChoiceKey, html };
  });

  if (choices.some((choice) => choice.html === '')) warnings.push('存在空选项文本');

  const correctIndex = sortedOptions.findIndex(
    (option: RawQuestion) => Number(option.isAnswer) === 1
  );
  const correct = correctIndex >= 0 ? (CHOICE_KEYS[correctIndex] as ChoiceKey) : null;

  const explanationHtml = textToHtml(raw.answers);
  if (!explanationHtml) warnings.push('缺少解析');

  if (passageHtml && passageHtml.length > 3000) warnings.push('阅读材料偏长');

  const level = integerOrNull(raw.level);
  const difficulty = level !== null && level >= 1 && level <= 5 ? level : null;
  const refSampleSize = integerOrNull(raw.cotdone);
  const refCorrectRate =
    refSampleSize !== null && refSampleSize === 0 ? null : percentOrNull(raw.cratepercent);
  const refDiscrimination = numberOrNull(raw.discrimination);

  const externalId = `${meta.sourceExamExternalId}:${meta.moduleExternalKey}:${sourceId}`;

  if (errors.length > 0 || !skillDomain || !correct) {
    return {
      lineNumber,
      sourceId,
      sourceOrder,
      externalId,
      payload: null,
      refCorrectRate,
      refSampleSize,
      refDiscrimination,
      images: [...importedImages.values()],
      errors,
      warnings,
    };
  }

  const candidate = {
    externalId,
    type: 'SINGLE_CHOICE',
    status: 'ACTIVE',
    passageHtml,
    stemHtml: stemHtml ?? '',
    choices,
    answerKey: { type: 'single_choice', correct },
    explanationHtml,
    skillDomain,
    questionType,
    knowledgePoint,
    difficulty,
    sourceNote: `${cleanText(raw.zhenti) ?? meta.sourceExamTitle} · 原题号 ${sourceOrder}`,
  };

  const parsed = QuestionInputSchema.safeParse(candidate);
  if (!parsed.success) {
    const details = parsed.error.issues.map((issue) => `${issue.path.join('.')} ${issue.message}`);
    return {
      lineNumber,
      sourceId,
      sourceOrder,
      externalId,
      payload: null,
      refCorrectRate,
      refSampleSize,
      refDiscrimination,
      images: [...importedImages.values()],
      errors: details,
      warnings,
    };
  }

  return {
    lineNumber,
    sourceId,
    sourceOrder,
    externalId,
    payload: parsed.data,
    refCorrectRate,
    refSampleSize,
    refDiscrimination,
    images: [...importedImages.values()],
    errors,
    warnings,
  };
}

function printReport(
  rows: ConvertedRow[],
  meta: SourceMeta,
  fileName: string,
  manifestErrors: string[]
): boolean {
  const ok = rows.filter((row) => row.payload !== null);
  const failed = rows.filter((row) => row.payload === null);
  const warned = rows.filter((row) => row.payload !== null && row.warnings.length > 0);
  const imageCount = new Set(rows.flatMap((row) => row.images.map((image) => image.file))).size;

  console.log('');
  console.log(`文件：${fileName}`);
  console.log(`真题卷：${meta.sourceExamTitle}（考号 ${meta.sourceExamExternalId}）`);
  console.log(
    `真题 module：${meta.moduleTitle}（inclz2=${meta.moduleExternalKey}，第 ${meta.orderIndex} 个）`
  );
  console.log(`来源系列：${meta.series ?? '(未标注)'}`);
  console.log(
    `外部统计：正确率 ${meta.refCorrectRate ?? '—'}% · 中位分 ${meta.refMedianScore ?? '—'} · ` +
      `区分度 ${meta.refDiscrimination ?? '—'} · 难度等级 ${meta.refLevel ?? '—'}`
  );
  console.log(`解析：${rows.length} 题，图片 ${imageCount} 张`);
  console.log(`  可导入 ${ok.length}`);
  console.log(`  带警告 ${warned.length}`);
  console.log(`  有错误 ${failed.length}`);

  if (meta.questionCount > 0 && meta.questionCount !== rows.length) {
    console.log('');
    console.log(`注意：__meta__.qsNum=${meta.questionCount}，实际 ${rows.length} 题`);
  }

  if (warned.length > 0) {
    console.log('');
    console.log('警告：');
    for (const row of warned) {
      console.log(`  第 ${row.lineNumber} 行（id ${row.sourceId}）：${row.warnings.join('；')}`);
    }
  }

  if (failed.length > 0) {
    console.log('');
    console.log('错误：');
    for (const row of failed) {
      console.log(`  第 ${row.lineNumber} 行（id ${row.sourceId}）：${row.errors.join('；')}`);
    }
  }

  if (manifestErrors.length > 0) {
    console.log('');
    console.log('图片清单错误：');
    for (const message of manifestErrors) {
      console.log(`  ${message}`);
    }
  }

  const domainCount = new Map<string, number>();
  for (const row of ok) {
    const domain = row.payload!.skillDomain;
    domainCount.set(domain, (domainCount.get(domain) ?? 0) + 1);
  }
  console.log('');
  console.log('领域分布：');
  for (const [domain, count] of [...domainCount.entries()].sort((a, b) => b[1] - a[1])) {
    console.log(`  ${domain.padEnd(40, ' ')} ${count}`);
  }

  return failed.length === 0 && manifestErrors.length === 0;
}

async function commit(
  rows: ConvertedRow[],
  meta: SourceMeta,
  fileName: string,
  rebuildDemo: boolean
): Promise<void> {
  const ready = rows.filter((row) => row.payload !== null);
  const teacher = await prisma.user.findUniqueOrThrow({ where: { username: 'teacher' } });

  mkdirSync(IMAGE_DIR, { recursive: true });

  const sourceExam = await prisma.sourceExam.upsert({
    where: { externalId: meta.sourceExamExternalId },
    update: {
      title: meta.sourceExamTitle,
      series: meta.series,
      category: meta.category,
    },
    create: {
      externalId: meta.sourceExamExternalId,
      title: meta.sourceExamTitle,
      series: meta.series,
      category: meta.category,
    },
  });

  const sourceModule = await prisma.sourceModule.upsert({
    where: {
      sourceExamId_externalKey: {
        sourceExamId: sourceExam.id,
        externalKey: meta.moduleExternalKey,
      },
    },
    update: {
      subject: meta.subject,
      title: meta.moduleTitle,
      orderIndex: meta.orderIndex,
      questionCount: meta.questionCount,
      refCorrectRate: meta.refCorrectRate,
      refMedianScore: meta.refMedianScore,
      refDiscrimination: meta.refDiscrimination,
      refLevel: meta.refLevel,
    },
    create: {
      sourceExamId: sourceExam.id,
      externalKey: meta.moduleExternalKey,
      subject: meta.subject,
      title: meta.moduleTitle,
      orderIndex: meta.orderIndex,
      questionCount: meta.questionCount,
      refCorrectRate: meta.refCorrectRate,
      refMedianScore: meta.refMedianScore,
      refDiscrimination: meta.refDiscrimination,
      refLevel: meta.refLevel,
    },
  });

  let created = 0;
  let updated = 0;
  let skipped = 0;
  let imagesCopied = 0;

  for (const row of ready) {
    const existing = await prisma.question.findUnique({ where: { externalId: row.externalId } });
    if (existing) {
      // 只补原先缺失的内容（旧版导入漏读 *JME 字段），不覆盖老师改过的内容
      const payload = row.payload!;
      const patch: {
        passageHtml?: string;
        passagePlain?: string;
        stemHtml?: string;
        stemPlain?: string;
        questionType?: string;
        knowledgePoint?: string;
      } = {};
      if (existing.passageHtml === null && payload.passageHtml !== null) {
        patch.passageHtml = payload.passageHtml;
        patch.passagePlain = toPlainText(payload.passageHtml);
      }
      if (existing.stemHtml.trim() === '' && payload.stemHtml.trim() !== '') {
        patch.stemHtml = payload.stemHtml;
        patch.stemPlain = toPlainText(payload.stemHtml);
      }
      if (existing.questionType === null && payload.questionType) {
        patch.questionType = payload.questionType;
      }
      if (existing.knowledgePoint === null && payload.knowledgePoint) {
        patch.knowledgePoint = payload.knowledgePoint;
      }
      if (Object.keys(patch).length > 0) {
        await prisma.question.update({ where: { id: existing.id }, data: patch });
        updated += 1;
      } else {
        skipped += 1;
      }
      continue;
    }

    for (const image of row.images) {
      const target = join(IMAGE_DIR, image.file);
      if (!existsSync(target)) {
        copyFileSync(image.sourcePath, target);
        imagesCopied += 1;
      }
    }

    await prisma.question.create({
      data: {
        ...row.payload!,
        passagePlain: toPlainText(row.payload!.passageHtml),
        stemPlain: toPlainText(row.payload!.stemHtml),
        importBatchId: fileName,
        createdById: teacher.id,
        sourceModuleId: sourceModule.id,
        sourceOrder: row.sourceOrder,
        refCorrectRate: row.refCorrectRate,
        refSampleSize: row.refSampleSize,
        refDiscrimination: row.refDiscrimination,
        images:
          row.images.length === 0
            ? undefined
            : {
                create: row.images.map((image) => ({
                  file: image.file,
                  md5: image.md5,
                  ext: image.ext,
                  byteSize: image.byteSize,
                  field: image.field,
                  sourceUrl: image.sourceUrl,
                })),
              },
      },
    });
    created += 1;
  }

  await prisma.importBatch.create({
    data: {
      sourceFile: fileName,
      sourceLabel: meta.moduleTitle,
      totalCount: rows.length,
      importedCount: created,
      skippedCount: skipped,
      errorCount: rows.length - ready.length,
    },
  });

  console.log('');
  console.log(
    `真题卷 ${sourceExam.title} · ${sourceModule.title}：新建 ${created} 题，补全缺失内容 ${updated} 题，跳过 ${skipped} 题（已存在且完整）`
  );
  console.log(`图片落盘 ${imagesCopied} 张（同内容只存一份）`);
  if (rebuildDemo) {
    const demo = await buildDemoExam();
    console.log(`演示卷已重建：${demo.examTitle}，${demo.questionCount} 题 / ${demo.durationSec} 秒`);
    console.log(`演示卷短码：${demo.code}`);
  } else {
    console.log('已跳过演示卷重建（--no-demo）');
  }
}

export type ImportLegacyFileOptions = {
  labelOverride?: string | null;
  commit: boolean;
  rebuildDemo?: boolean;
  skipInvalidRows?: boolean;
};

export type ImportLegacyFileResult = {
  clean: boolean;
  failedRows: number;
  manifestErrorCount: number;
};

export async function importLegacyFile(
  filePath: string,
  options: ImportLegacyFileOptions
): Promise<ImportLegacyFileResult> {
  const raw = readFileSync(filePath, 'utf8');
  const entries = raw
    .split(/\r?\n/)
    .map((line, index) => ({ lineNumber: index + 1, line }))
    .filter((entry) => entry.line.trim() !== '')
    .map((entry) => ({ lineNumber: entry.lineNumber, raw: JSON.parse(entry.line) as RawQuestion }));

  const metaEntry = entries.find((entry) => entry.raw.__meta__);
  if (!metaEntry) {
    throw new Error('首行缺少 __meta__，无法确定真题卷与真题 module');
  }
  const labelOverride = options.labelOverride ?? null;
  const meta = parseMeta(metaEntry.raw.__meta__, labelOverride ?? cleanText(metaEntry.raw.__meta__.label));

  const manifest = loadImageManifest(filePath);
  const seenIds = new Set<string>();
  const rows = entries
    .filter((entry) => !entry.raw.__meta__)
    .map((entry) =>
      convert(
        entry.raw,
        entry.lineNumber,
        meta,
        manifest.byQuestion.get(String(entry.raw.id ?? '')) ?? [],
        seenIds
      )
    );

  const failedRows = rows.filter((row) => row.payload === null).length;
  const clean = printReport(rows, meta, basename(filePath), manifest.errors);
  const result: ImportLegacyFileResult = {
    clean,
    failedRows,
    manifestErrorCount: manifest.errors.length,
  };

  if (!options.commit) {
    console.log('');
    console.log('当前为预览模式，未写入数据库。确认无误后加 --commit 执行导入。');
    return result;
  }

  const skipInvalidRows = options.skipInvalidRows === true && manifest.errors.length === 0;
  if (!clean && !skipInvalidRows) {
    throw new Error('存在无法转换的题目或图片，已中止导入。请先修正数据或补齐 images.jsonl。');
  }
  if (failedRows > 0) {
    console.log(`按 --skip-invalid-rows 跳过 ${failedRows} 道存在阻断错误的题目。`);
  }

  await commit(rows, meta, basename(filePath), options.rebuildDemo !== false);
  return result;
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const labelIndex = args.indexOf('--label');
  const labelValueIndex = labelIndex >= 0 ? labelIndex + 1 : -1;
  const filePath = args.find(
    (arg, index) => !arg.startsWith('--') && index !== labelValueIndex
  );
  const shouldCommit = args.includes('--commit');
  const rebuildDemo = !args.includes('--no-demo');
  const skipInvalidRows = args.includes('--skip-invalid-rows');

  if (!filePath) {
    throw new Error(
      '用法：tsx tools/import-legacy-jsonl.ts <文件路径> [--label 来源标签] [--commit] [--no-demo] [--skip-invalid-rows]'
    );
  }

  const labelOverride = labelIndex >= 0 ? args[labelIndex + 1] ?? null : null;
  await importLegacyFile(filePath, {
    labelOverride,
    commit: shouldCommit,
    rebuildDemo,
    skipInvalidRows,
  });
}

const isEntryPoint =
  process.argv[1] !== undefined && pathToFileURL(resolve(process.argv[1])).href === import.meta.url;

if (isEntryPoint) {
  main()
    .then(async () => {
      await prisma.$disconnect();
    })
    .catch(async (error) => {
      await prisma.$disconnect();
      throw error;
    });
}
