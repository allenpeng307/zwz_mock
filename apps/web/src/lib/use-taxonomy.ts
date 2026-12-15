import type { QuestionTaxonomyResponse } from '@satmock/contracts';
import { useEffect, useState } from 'react';
import { api } from './apiClient';
import { reportApiError } from './report-error';

const EMPTY: QuestionTaxonomyResponse = { questionTypes: [], knowledgePoints: [] };

// 题库里实际出现过的题型与知识点，供筛选下拉框使用
export function useTaxonomy(): QuestionTaxonomyResponse {
  const [taxonomy, setTaxonomy] = useState<QuestionTaxonomyResponse>(EMPTY);

  useEffect(() => {
    let cancelled = false;
    api
      .questionTaxonomy()
      .then((result) => {
        if (!cancelled) setTaxonomy(result);
      })
      .catch((error: unknown) => reportApiError(error, '加载题型与知识点失败'));
    return () => {
      cancelled = true;
    };
  }, []);

  return taxonomy;
}
