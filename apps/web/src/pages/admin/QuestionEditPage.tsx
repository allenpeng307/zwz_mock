import {
  CHOICE_KEYS,
  QUESTION_STATUSES,
  SKILL_DOMAINS,
  type ChoiceKey,
  type QuestionInput,
  type QuestionStatus,
  type SkillDomain,
} from '@satmock/contracts';
import {
  Button,
  Card,
  Form,
  Input,
  InputNumber,
  Radio,
  Select,
  Space,
  Spin,
  Typography,
  message,
} from 'antd';
import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { HtmlPreview } from '../../components/HtmlPreview';
import { api } from '../../lib/apiClient';
import { QUESTION_STATUS_LABELS, skillDomainLabel } from '../../lib/labels';
import { reportApiError } from '../../lib/report-error';

type QuestionFormValues = {
  status: QuestionStatus;
  skillDomain: SkillDomain;
  questionType?: string;
  knowledgePoint?: string;
  difficulty?: number | null;
  sourceNote?: string;
  passageHtml?: string;
  stemHtml: string;
  choices: { html: string }[];
  correct: ChoiceKey;
  explanationHtml?: string;
};

const EMPTY_VALUES: QuestionFormValues = {
  status: 'DRAFT',
  skillDomain: 'RW_INFORMATION_AND_IDEAS',
  questionType: '',
  knowledgePoint: '',
  difficulty: null,
  sourceNote: '',
  passageHtml: '',
  stemHtml: '<p></p>',
  choices: [{ html: '' }, { html: '' }, { html: '' }, { html: '' }],
  correct: 'A',
  explanationHtml: '',
};

export function QuestionEditPage() {
  const { id } = useParams<{ id: string }>();
  const isCreate = !id || id === 'new';
  const navigate = useNavigate();
  const [form] = Form.useForm<QuestionFormValues>();
  const [preview, setPreview] = useState<QuestionFormValues>(EMPTY_VALUES);
  const [loading, setLoading] = useState(!isCreate);
  const [questionNo, setQuestionNo] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (isCreate) {
      form.setFieldsValue(EMPTY_VALUES);
      setPreview(EMPTY_VALUES);
      return;
    }

    let cancelled = false;
    setLoading(true);
    api
      .getQuestion(id)
      .then((record) => {
        if (cancelled) return;
        const values: QuestionFormValues = {
          status: record.status,
          skillDomain: record.skillDomain,
          questionType: record.questionType ?? '',
          knowledgePoint: record.knowledgePoint ?? '',
          difficulty: record.difficulty,
          sourceNote: record.sourceNote ?? '',
          passageHtml: record.passageHtml ?? '',
          stemHtml: record.stemHtml,
          choices: record.choices.map((choice) => ({ html: choice.html })),
          correct: record.answerKey.correct,
          explanationHtml: record.explanationHtml ?? '',
        };
        form.setFieldsValue(values);
        setPreview(values);
        setQuestionNo(record.questionNo);
      })
      .catch((error: unknown) => {
        reportApiError(error, '加载题目失败');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [form, id, isCreate]);

  const submit = async () => {
    const values = await form.validateFields();
    const input: QuestionInput = {
      type: 'SINGLE_CHOICE',
      status: values.status,
      passageHtml: values.passageHtml?.trim() ? values.passageHtml : null,
      stemHtml: values.stemHtml,
      choices: CHOICE_KEYS.map((key, index) => ({ key, html: values.choices[index]?.html ?? '' })),
      answerKey: { type: 'single_choice', correct: values.correct },
      explanationHtml: values.explanationHtml?.trim() ? values.explanationHtml : null,
      skillDomain: values.skillDomain,
      questionType: values.questionType?.trim() ? values.questionType.trim() : null,
      knowledgePoint: values.knowledgePoint?.trim() ? values.knowledgePoint.trim() : null,
      difficulty: values.difficulty ?? null,
      sourceNote: values.sourceNote?.trim() ? values.sourceNote : null,
    };

    setSubmitting(true);
    try {
      if (isCreate) {
        await api.createQuestion(input);
      } else {
        await api.updateQuestion(id, input);
      }
      message.success('已保存');
      navigate('/admin/questions');
    } catch (error) {
      reportApiError(error, '保存失败');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="flex justify-center py-20">
        <Spin />
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
      <Card
        title={isCreate ? '新建题目' : `编辑题目 ${questionNo ?? ''}`}
        extra={
          <Space>
            <Button onClick={() => navigate('/admin/questions')}>返回</Button>
            <Button type="primary" loading={submitting} onClick={() => void submit()}>
              保存
            </Button>
          </Space>
        }
      >
        <Form<QuestionFormValues>
          form={form}
          layout="vertical"
          initialValues={EMPTY_VALUES}
          onValuesChange={(_, allValues) => setPreview(allValues)}
        >
          <Space className="w-full" size="middle" wrap>
            <Form.Item name="skillDomain" label="领域（A）" rules={[{ required: true, message: '请选择领域' }]}>
              <Select
                showSearch
                optionFilterProp="label"
                style={{ width: 300 }}
                options={SKILL_DOMAINS.map((domain) => ({ value: domain, label: skillDomainLabel(domain) }))}
              />
            </Form.Item>
            <Form.Item name="questionType" label="题型（B）">
              <Input style={{ width: 230 }} maxLength={120} placeholder="如 Words in Context" />
            </Form.Item>
            <Form.Item name="knowledgePoint" label="知识点（C）">
              <Input style={{ width: 260 }} maxLength={160} placeholder="如 Precise Word Meanings" />
            </Form.Item>
          </Space>

          <Space className="w-full" size="middle" wrap>
            <Form.Item name="status" label="状态" rules={[{ required: true }]}>
              <Select
                style={{ width: 140 }}
                options={QUESTION_STATUSES.map((status) => ({
                  value: status,
                  label: QUESTION_STATUS_LABELS[status],
                }))}
              />
            </Form.Item>
            <Form.Item name="difficulty" label="难度（1-5）">
              <InputNumber min={1} max={5} style={{ width: 120 }} />
            </Form.Item>
          </Space>

          <Form.Item name="sourceNote" label="来源说明">
            <Input placeholder="如 Digital SAT Prep Test 1 / Module 3" />
          </Form.Item>

          <Form.Item name="passageHtml" label="阅读材料（HTML，可留空）">
            <Input.TextArea rows={5} placeholder="<p>...</p>" />
          </Form.Item>

          <Form.Item name="stemHtml" label="题干（HTML）" rules={[{ required: true, message: '请填写题干' }]}>
            <Input.TextArea rows={3} placeholder="<p>Which choice completes the text ...</p>" />
          </Form.Item>

          <Typography.Text strong>选项</Typography.Text>
          {CHOICE_KEYS.map((key, index) => (
            <Form.Item
              key={key}
              name={['choices', index, 'html']}
              label={`选项 ${key}`}
              rules={[{ required: true, message: `请填写选项 ${key}` }]}
            >
              <Input.TextArea rows={2} />
            </Form.Item>
          ))}

          <Form.Item name="correct" label="正确答案" rules={[{ required: true }]}>
            <Radio.Group
              options={CHOICE_KEYS.map((key) => ({ value: key, label: key }))}
              optionType="button"
            />
          </Form.Item>

          <Form.Item name="explanationHtml" label="解析（HTML，可留空）">
            <Input.TextArea rows={4} placeholder="<p>...</p>" />
          </Form.Item>
        </Form>
      </Card>

      <Card title="预览" className="self-start xl:sticky xl:top-6">
        {preview.passageHtml?.trim() ? (
          <div className="mb-4 rounded border border-slate-200 bg-slate-50 p-3">
            <HtmlPreview html={preview.passageHtml} className="whitespace-pre-line" />
          </div>
        ) : null}
        <HtmlPreview html={preview.stemHtml ?? ''} />
        <div className="mt-4 space-y-2">
          {CHOICE_KEYS.map((key, index) => (
            <div key={key} className="flex gap-2">
              <span
                className={`mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-xs ${
                  preview.correct === key
                    ? 'border-emerald-500 bg-emerald-50 text-emerald-700'
                    : 'border-slate-300 text-slate-600'
                }`}
              >
                {key}
              </span>
              <HtmlPreview html={preview.choices?.[index]?.html ?? ''} />
            </div>
          ))}
        </div>
        {preview.explanationHtml?.trim() ? (
          <div className="mt-4 rounded border border-slate-200 bg-slate-50 p-3">
            <Typography.Text type="secondary" className="text-xs">
              解析
            </Typography.Text>
            <HtmlPreview html={preview.explanationHtml} className="mt-1" />
          </div>
        ) : null}
      </Card>
    </div>
  );
}
