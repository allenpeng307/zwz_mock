import { CheckOutlined, TranslationOutlined } from '@ant-design/icons';
import type { DictionaryEntry, DictionaryLookupResponse } from '@satmock/contracts';
import { Button, Spin, message } from 'antd';
import { useEffect, useRef, useState, type RefObject } from 'react';
import { ApiError, api } from '../lib/apiClient';
import { useAuthStore } from '../lib/auth-store';
import { reportApiError } from '../lib/report-error';

const BUTTON_WIDTH = 92;
const BUTTON_HEIGHT = 40;
const CARD_WIDTH = 380;
const CARD_ESTIMATE_HEIGHT = 320;
const VIEWPORT_MARGIN = 12;
const SENTENCE_TERMINATORS = new Set(['.', '!', '?', '。', '！', '？']);

type PopupPositions = {
  buttonLeft: number;
  buttonTop: number;
  cardLeft: number;
  cardTop: number;
};

type SelectionAnchor = {
  word: string;
  sentence: string;
  range: Range;
  positions: PopupPositions;
};

type LookupState =
  | { status: 'loading' }
  | { status: 'success'; result: DictionaryLookupResponse };

type DefinitionTag = {
  key: string;
  label: string;
};

function resolveDictionaryWord(text: string): string | null {
  const trimmed = text.trim();
  if (trimmed === '' || /\s/.test(trimmed)) return null;
  if (!/^[A-Za-z]+(?:['’-][A-Za-z]+)*$/.test(trimmed)) return null;
  return trimmed;
}

function parseDefinitionTags(
  definitions: string[],
  entryKind: 'word' | 'prototype'
): DefinitionTag[] {
  const tags: DefinitionTag[] = [];
  const seen = new Set<string>();
  let currentPos: string | null = null;
  definitions.forEach((definition, definitionIndex) => {
    const match = /^((?:[A-Za-z]{1,10}\.\s*(?:&\s*)?)+)(.*)$/s.exec(definition);
    let pos = currentPos;
    let body = definition;
    if (match) {
      pos = match[1].replace(/\s+/g, ' ').trim();
      currentPos = pos;
      body = match[2];
    }
    body = body.trim();
    if (body === '') return;
    body.split(/[，,；;]+/).forEach((fragment, fragmentIndex) => {
      const text = fragment.trim();
      if (text === '') return;
      const label = pos === null ? text : `${pos} ${text}`;
      const dedupeKey = label.toLowerCase();
      if (seen.has(dedupeKey)) return;
      seen.add(dedupeKey);
      tags.push({ key: `${entryKind}-${definitionIndex}-${fragmentIndex}`, label });
    });
  });
  return tags;
}

function isSentenceBoundary(text: string, index: number): boolean {
  if (!SENTENCE_TERMINATORS.has(text[index])) return false;
  let cursor = index + 1;
  while (cursor < text.length && /["'”’)\]]/.test(text[cursor])) cursor += 1;
  return cursor >= text.length || /\s/.test(text[cursor]);
}

function findTextBlock(range: Range, root: HTMLElement): HTMLElement {
  const container = range.startContainer;
  let element: Element | null =
    container.nodeType === Node.ELEMENT_NODE
      ? (container as Element)
      : container.parentElement;
  while (element !== null && element !== root && element.parentElement !== root) {
    const display = window.getComputedStyle(element).display;
    if (display === 'block' || display === 'list-item' || display === 'table-cell') {
      return element as HTMLElement;
    }
    element = element.parentElement;
  }
  if (element !== null && element !== root) return element as HTMLElement;
  return root;
}

function extractSentence(range: Range, root: HTMLElement, word: string): string {
  const block = findTextBlock(range, root);
  const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
  let text = '';
  let start = -1;
  let end = -1;
  let node = walker.nextNode();
  while (node !== null) {
    const content = node.textContent ?? '';
    if (node === range.startContainer) start = text.length + range.startOffset;
    if (node === range.endContainer) end = text.length + range.endOffset;
    text += content;
    node = walker.nextNode();
  }
  if (start < 0 || end < 0 || end <= start) {
    const index = text.toLowerCase().indexOf(word.toLowerCase());
    if (index < 0) return text.replace(/\s+/g, ' ').trim();
    start = index;
    end = index + word.length;
  }
  start = Math.max(0, Math.min(start, text.length));
  end = Math.max(start, Math.min(end, text.length));

  let sentenceStart = 0;
  for (let index = start - 1; index >= 0; index -= 1) {
    if (isSentenceBoundary(text, index)) {
      sentenceStart = index + 1;
      while (sentenceStart < start && /["'”’)\]]/.test(text[sentenceStart])) {
        sentenceStart += 1;
      }
      break;
    }
  }
  let sentenceEnd = text.length;
  for (let index = end; index < text.length; index += 1) {
    if (isSentenceBoundary(text, index)) {
      sentenceEnd = index + 1;
      while (sentenceEnd < text.length && /["'”’)\]]/.test(text[sentenceEnd])) {
        sentenceEnd += 1;
      }
      break;
    }
  }
  return text.slice(sentenceStart, sentenceEnd).replace(/\s+/g, ' ').trim();
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(Math.max(value, minimum), Math.max(minimum, maximum));
}

function computePositions(rect: DOMRect): PopupPositions {
  const viewportWidth = window.innerWidth;
  const viewportHeight = window.innerHeight;
  const buttonTop = clamp(
    rect.bottom + 8,
    VIEWPORT_MARGIN,
    viewportHeight - BUTTON_HEIGHT - VIEWPORT_MARGIN
  );
  const buttonCenter = clamp(
    rect.left + rect.width / 2,
    VIEWPORT_MARGIN + BUTTON_WIDTH / 2,
    viewportWidth - VIEWPORT_MARGIN - BUTTON_WIDTH / 2
  );
  const cardWidth = Math.min(CARD_WIDTH, viewportWidth - VIEWPORT_MARGIN * 2);
  const cardLeft = clamp(rect.left, VIEWPORT_MARGIN, viewportWidth - cardWidth - VIEWPORT_MARGIN);
  let cardTop = buttonTop + BUTTON_HEIGHT + 10;
  if (cardTop + CARD_ESTIMATE_HEIGHT > viewportHeight - VIEWPORT_MARGIN) {
    cardTop = Math.max(VIEWPORT_MARGIN, rect.top - CARD_ESTIMATE_HEIGHT - 10);
  }
  return {
    buttonLeft: buttonCenter - BUTTON_WIDTH / 2,
    buttonTop,
    cardLeft,
    cardTop,
  };
}

function DictionaryEntryBlock({
  entry,
  tags,
  selectedKey,
  onSelect,
}: {
  entry: DictionaryEntry;
  tags: DefinitionTag[];
  selectedKey: string | null;
  onSelect: (tag: DefinitionTag) => void;
}) {
  return (
    <div>
      <div className="text-[24px] font-bold leading-tight text-slate-900">{entry.word}</div>
      {entry.phonetic !== null ? (
        <div className="mt-2 text-[18px] leading-tight text-slate-400">[{entry.phonetic}]</div>
      ) : null}
      <div className="mt-3 flex flex-wrap gap-2">
        {tags.map((tag) => {
          const selected = tag.key === selectedKey;
          return (
            <button
              key={tag.key}
              type="button"
              aria-pressed={selected}
              onClick={() => onSelect(tag)}
              className={`rounded-md border px-2.5 py-1 text-[15px] leading-6 transition ${
                selected
                  ? 'border-blue-500 bg-blue-50 font-medium text-blue-700'
                  : 'border-slate-200 bg-slate-50 text-slate-600 hover:border-slate-300 hover:bg-slate-100'
              }`}
            >
              {tag.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

type ReviewDictionaryPopupProps = {
  contentRootRef: RefObject<HTMLDivElement | null>;
  questionKey: string | null;
  attemptId: string | null;
  examTitle: string | null;
  moduleTitle: string | null;
};

export function ReviewDictionaryPopup({
  contentRootRef,
  questionKey,
  attemptId,
  examTitle,
  moduleTitle,
}: ReviewDictionaryPopupProps) {
  const role = useAuthStore((state) => state.user?.role);
  const isStudent = role === 'STUDENT';
  const isStaff = role === 'TEACHER' || role === 'ADMIN';
  const canSave = isStudent || (isStaff && attemptId !== null);
  const [anchor, setAnchor] = useState<SelectionAnchor | null>(null);
  const [lookup, setLookup] = useState<LookupState | null>(null);
  const [selectedTag, setSelectedTag] = useState<DefinitionTag | null>(null);
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const popupRef = useRef<HTMLDivElement | null>(null);
  const requestSeqRef = useRef(0);

  const close = () => {
    requestSeqRef.current += 1;
    setAnchor(null);
    setLookup(null);
    setSelectedTag(null);
    setSaved(false);
  };

  useEffect(() => {
    close();
  }, [questionKey]);

  useEffect(() => {
    const root = contentRootRef.current;
    if (!root) return;
    const handleMouseUp = () => {
      const selection = window.getSelection();
      if (!selection || selection.rangeCount === 0 || selection.isCollapsed) {
        close();
        return;
      }
      const range = selection.getRangeAt(0);
      if (!root.contains(range.commonAncestorContainer)) return;
      const word = resolveDictionaryWord(selection.toString());
      if (word === null) {
        close();
        return;
      }
      const rect = range.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) {
        close();
        return;
      }
      requestSeqRef.current += 1;
      setLookup(null);
      setSelectedTag(null);
      setSaved(false);
      setAnchor({
        word,
        sentence: extractSentence(range, root, word) || word,
        range: range.cloneRange(),
        positions: computePositions(rect),
      });
    };
    root.addEventListener('mouseup', handleMouseUp);
    return () => root.removeEventListener('mouseup', handleMouseUp);
  }, [contentRootRef, questionKey]);

  useEffect(() => {
    if (anchor === null) return;
    const reposition = () => {
      const rect = anchor.range.getBoundingClientRect();
      if (
        (rect.width === 0 && rect.height === 0) ||
        rect.bottom < 0 ||
        rect.top > window.innerHeight
      ) {
        close();
        return;
      }
      setAnchor((current) =>
        current === null ? null : { ...current, positions: computePositions(rect) }
      );
    };
    const handleMouseDown = (event: MouseEvent) => {
      const target = event.target;
      if (target instanceof Node && popupRef.current?.contains(target)) return;
      close();
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close();
    };
    window.addEventListener('resize', reposition);
    document.addEventListener('scroll', reposition, true);
    document.addEventListener('mousedown', handleMouseDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('resize', reposition);
      document.removeEventListener('scroll', reposition, true);
      document.removeEventListener('mousedown', handleMouseDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [anchor?.range]);

  const lookupWord = async () => {
    if (anchor === null) return;
    const seq = requestSeqRef.current + 1;
    requestSeqRef.current = seq;
    setLookup({ status: 'loading' });
    setSelectedTag(null);
    setSaved(false);
    try {
      const result = await api.lookupDictionary(anchor.word);
      if (requestSeqRef.current !== seq) return;
      setLookup({ status: 'success', result });
    } catch (error) {
      if (requestSeqRef.current !== seq) return;
      setLookup(null);
      if (error instanceof ApiError) message.error(error.message);
      else reportApiError(error, '查词失败');
    }
  };

  const showPrototype =
    lookup?.status === 'success' &&
    lookup.result.prototype.word.toLowerCase() !== lookup.result.word.word.toLowerCase();

  const wordTags =
    lookup?.status === 'success' ? parseDefinitionTags(lookup.result.word.definitions, 'word') : [];
  const prototypeTags =
    lookup?.status === 'success' && showPrototype
      ? parseDefinitionTags(lookup.result.prototype.definitions, 'prototype')
      : [];

  const saveToVocabulary = async () => {
    if (
      !canSave ||
      anchor === null ||
      lookup?.status !== 'success' ||
      selectedTag === null ||
      saving ||
      saved
    ) {
      return;
    }
    const payload = {
      word: lookup.result.word.word,
      definition: selectedTag.label,
      sentence: anchor.sentence,
      phonetic: lookup.result.word.phonetic,
      prototype: showPrototype ? lookup.result.prototype.word : null,
      sourceModuleTitle: moduleTitle,
      sourceQuestionId: questionKey,
    };
    setSaving(true);
    try {
      if (isStudent) {
        await api.saveVocabularyEntry({
          ...payload,
          sourceExamTitle: examTitle,
          sourceAttemptId: attemptId,
        });
        message.success('已保存到单词本');
      } else {
        if (attemptId === null) return;
        const result = await api.saveRosterVocabularyEntry({
          ...payload,
          attemptId,
        });
        message.success(`已保存到 ${result.studentCount} 名学生的单词本`);
      }
      setSaved(true);
    } catch (error) {
      if (error instanceof ApiError) message.error(error.message);
      else reportApiError(error, '保存到单词本失败');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div ref={popupRef}>
      {anchor !== null ? (
        <>
          <button
            type="button"
            aria-label="查词"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => void lookupWord()}
            style={{ left: anchor.positions.buttonLeft, top: anchor.positions.buttonTop }}
            className="fixed z-50 flex h-10 items-center gap-2 rounded-xl border border-slate-200/90 bg-white px-3 text-[15px] font-medium text-slate-700 shadow-[0_8px_24px_rgba(15,23,42,0.16)] transition hover:border-slate-300 hover:bg-slate-50"
          >
            <span className="flex h-7 w-7 items-center justify-center rounded-md border border-slate-300 text-slate-600">
              <TranslationOutlined />
            </span>
            查词
          </button>

          {lookup !== null ? (
            <div
              style={{ left: anchor.positions.cardLeft, top: anchor.positions.cardTop }}
              className="fixed z-50 flex max-h-[min(70vh,600px)] w-[min(380px,calc(100vw-24px))] flex-col overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-[0_14px_40px_rgba(15,23,42,0.16)]"
            >
              <div className="min-h-0 flex-1 overflow-y-auto p-5">
                {lookup.status === 'loading' ? (
                  <div className="flex items-center gap-2 text-sm text-slate-500">
                    <Spin size="small" />
                    查询中…
                  </div>
                ) : (
                  <div>
                    <DictionaryEntryBlock
                      entry={lookup.result.word}
                      tags={wordTags}
                      selectedKey={selectedTag?.key ?? null}
                      onSelect={(tag) => {
                        setSelectedTag(tag);
                        setSaved(false);
                      }}
                    />
                    {showPrototype ? (
                      <div className="mt-4 border-t border-dashed border-slate-200 pt-4">
                        <DictionaryEntryBlock
                          entry={lookup.result.prototype}
                          tags={prototypeTags}
                          selectedKey={selectedTag?.key ?? null}
                          onSelect={(tag) => {
                            setSelectedTag(tag);
                            setSaved(false);
                          }}
                        />
                      </div>
                    ) : null}
                  </div>
                )}
              </div>
              {canSave && lookup.status === 'success' ? (
                <div className="shrink-0 border-t border-slate-100 bg-slate-50/70 px-4 py-3">
                  <Button
                    type="primary"
                    size="large"
                    block
                    disabled={selectedTag === null || saved}
                    loading={saving}
                    icon={saved ? <CheckOutlined /> : undefined}
                    onClick={() => void saveToVocabulary()}
                  >
                    {saved ? '已保存' : '保存到单词本'}
                  </Button>
                </div>
              ) : null}
            </div>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
