import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Platform, Pressable, Text, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  buildRateAxisSeries,
  generateAutoRateMatrix,
  getRateMatrixAxisBounds,
  makeRateCellKey,
  revalidateEditableRateRows,
  type EditableRateMatrixCell,
  type MeasurementBoundsOverride,
} from '../../../../../packages/shared-types/src/rateChartBuilder';
import {
  evaluateRateChartEligibility,
  normalizeChartPricingAxesMode,
  selectActiveRateChartForCategory,
  validateChartAxesAgainstMeasurementConfig,
} from '../../../../../packages/shared-types/src/measurement';
import { ClayBadge, ClayButton, ClayCard, ClayInput } from '../../design-system';
import {
  OfflineSensitiveNoticeBanner,
  OperationConfirmModal,
  OperationFeedbackBanner,
  useBusinessOnlineStatus,
} from '../BusinessOperationFeedback';
import {
  canApproveRateChart,
  canCreateRateChart,
  canEditRateChart,
  canPublishRateChart,
  canSubmitRateChart,
} from '../../features/auth/unified/permissions';
import type {
  RateChartReadItem,
  StaffModuleQueryGates,
  StaffModuleSession,
} from '../../features/dashboard/useStaffModuleData';
import {
  formatLocalizedCurrency,
  formatLocalizedRatePerUnit,
} from '../../features/i18n/formatters';
import { useCustomerTranslation } from '../../features/i18n/useCustomerLanguage';
import {
  dairyBusinessService,
  type MilkRatePreviewResult,
} from '../../services/dairy-business.service';
import { isRequestCanceledError } from '../../services/api-client';
import { extractApiErrorMessage } from '../../utils/apiError';
import { moduleSharedStyles as s } from './moduleStyles';

type RateTab = 'OVERVIEW' | 'CALCULATOR' | 'FORMULA' | 'MANUAL' | 'AUTO' | 'OCR';
type AxesMode = 'FAT_ONLY' | 'FAT_SNF' | 'FAT_SNF_DEGREE';

const CELLS_PAGE_SIZE = 20;

function todayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export interface RateChartsModuleViewProps {
  session: StaffModuleSession;
  gates: StaffModuleQueryGates;
  rateChartsQuery: {
    data?: RateChartReadItem[];
    isLoading: boolean;
    isError: boolean;
    refetch: () => Promise<unknown>;
  };
  LoadingView: React.ReactNode;
  ErrorView: (onRetry: () => void) => React.ReactNode;
}

export const RateChartsModuleView: React.FC<RateChartsModuleViewProps> = ({
  session,
  gates,
  rateChartsQuery,
  LoadingView,
  ErrorView,
}) => {
  const { locale, t } = useCustomerTranslation();
  const qc = useQueryClient();
  const { isOffline } = useBusinessOnlineStatus();
  const perms = session?.permissions;

  const canCreate = canCreateRateChart(perms);
  const canEdit = canEditRateChart(perms);
  const canSubmit = canSubmitRateChart(perms);
  const canApprove = canApproveRateChart(perms);
  const canPublish = canPublishRateChart(perms);
  const scopedCenterId = gates.dataScope.isOrganizationWide
    ? null
    : gates.dataScope.verifiedCenterId;

  const [activeTab, setActiveTab] = useState<RateTab>('OVERVIEW');
  const [filterCategory, setFilterCategory] = useState<'ALL' | 'COW' | 'BUFFALO'>('ALL');
  const [filterScope, setFilterScope] = useState<'ALL' | 'ORGANIZATION_WIDE' | 'CENTER_SPECIFIC'>('ALL');

  const [selectedChart, setSelectedChart] = useState<RateChartReadItem | null>(null);
  const [cellsPage, setCellsPage] = useState(0);
  const [degreeSlice, setDegreeSlice] = useState<string>('');
  const [editingVersionId, setEditingVersionId] = useState<string | null>(null);

  const [confirmAction, setConfirmAction] = useState<{
    type: 'APPROVE' | 'ACTIVATE' | 'DEACTIVATE';
    targetId: string;
    label: string;
  } | null>(null);

  // Calculator state
  const [calcCategory, setCalcCategory] = useState<'COW' | 'BUFFALO'>('COW');
  const [calcFat, setCalcFat] = useState('4.5');
  const [calcSnf, setCalcSnf] = useState('8.5');
  const [calcDegree, setCalcDegree] = useState('28.0');
  const [calcQty, setCalcQty] = useState('10');
  const [calcPreview, setCalcPreview] = useState<MilkRatePreviewResult | null>(null);
  const calcPreviewSeqRef = useRef(0);
  const calcPreviewAbortRef = useRef<AbortController | null>(null);

  // Formula Builder / Edit Draft state (initializes from category's active chart or explicit selection)
  const [formTitle, setFormTitle] = useState('');
  const [formCategory, setFormCategory] = useState<'COW' | 'BUFFALO'>('COW');
  const [formAxesMode, setFormAxesMode] = useState<AxesMode | null>(null);
  const [formCenterScope, setFormCenterScope] = useState<'ORG' | 'CENTER'>(
    scopedCenterId ? 'CENTER' : 'ORG'
  );
  const [formBaseRate, setFormBaseRate] = useState('38');
  const [formBaseFat, setFormBaseFat] = useState('3.5');
  const [formBaseSnf, setFormBaseSnf] = useState('8.5');
  const [formBaseDegree, setFormBaseDegree] = useState('28.0');
  const [formFatFactor, setFormFatFactor] = useState('4.2');
  const [formSnfFactor, setFormSnfFactor] = useState('1.8');
  const [formDegreeFactor, setFormDegreeFactor] = useState('0.5');
  const [formMinFloor, setFormMinFloor] = useState('1.00');
  const [formEffectiveDate, setFormEffectiveDate] = useState(todayIsoDate);
  const [formNotes, setFormNotes] = useState('');

  // Manual Matrix Editor state (never auto-filled from formula; initializes from category's active chart or explicit selection)
  const [matTitle, setMatTitle] = useState('');
  const [matCategory, setMatCategory] = useState<'COW' | 'BUFFALO'>('COW');
  const [matAxesMode, setMatAxesMode] = useState<AxesMode | null>(null);
  const [matMinFat, setMatMinFat] = useState('3.0');
  const [matMaxFat, setMatMaxFat] = useState('4.5');
  const [matFatStep, setMatFatStep] = useState('0.5');
  const [matMinSnf, setMatMinSnf] = useState('8.0');
  const [matMaxSnf, setMatMaxSnf] = useState('9.0');
  const [matSnfStep, setMatSnfStep] = useState('0.5');
  const [matMinDeg, setMatMinDeg] = useState('26.0');
  const [matMaxDeg, setMatMaxDeg] = useState('30.0');
  const [matDegStep, setMatDegStep] = useState('2.0');
  const [matDegSlice, setMatDegSlice] = useState('28.0');
  const [matEffectiveDate, setMatEffectiveDate] = useState(todayIsoDate);
  const [matNotes, setMatNotes] = useState('');
  const [matInputs, setMatInputs] = useState<Record<string, string>>({});

  // Auto Builder state
  const [autoTitle, setAutoTitle] = useState('');
  const [autoCategory, setAutoCategory] = useState<'COW' | 'BUFFALO'>('COW');
  const [autoAxesMode, setAutoAxesMode] = useState<AxesMode | null>(null);
  const [autoOutputType, setAutoOutputType] = useState<'GRID' | 'FORMULA'>('GRID');
  const [autoBaseRate, setAutoBaseRate] = useState('36.00');
  const [autoBaseFat, setAutoBaseFat] = useState('3.5');
  const [autoBaseSnf, setAutoBaseSnf] = useState('8.5');
  const [autoBaseDegree, setAutoBaseDegree] = useState('28.0');
  const [autoFatFactor, setAutoFatFactor] = useState('4.2');
  const [autoSnfFactor, setAutoSnfFactor] = useState('1.8');
  const [autoDegreeFactor, setAutoDegreeFactor] = useState('0.5');
  const [autoMinFloor, setAutoMinFloor] = useState('1.00');
  const [autoMinFat, setAutoMinFat] = useState('3.0');
  const [autoMaxFat, setAutoMaxFat] = useState('5.0');
  const [autoFatStep, setAutoFatStep] = useState('0.5');
  const [autoMinSnf, setAutoMinSnf] = useState('7.5');
  const [autoMaxSnf, setAutoMaxSnf] = useState('9.5');
  const [autoSnfStep, setAutoSnfStep] = useState('0.5');
  const [autoMinDeg, setAutoMinDeg] = useState('26.0');
  const [autoMaxDeg, setAutoMaxDeg] = useState('30.0');
  const [autoDegStep, setAutoDegStep] = useState('2.0');
  const [autoEffectiveDate, setAutoEffectiveDate] = useState(todayIsoDate);
  const [autoNotes, setAutoNotes] = useState('');
  const [autoPreviewPage, setAutoPreviewPage] = useState(0);

  // Vision OCR Import state (detects source category & axes independently of global config)
  const [ocrTitle, setOcrTitle] = useState('');
  const [ocrCategory, setOcrCategory] = useState<'COW' | 'BUFFALO'>('COW');
  const [ocrReviewedAxesMode, setOcrReviewedAxesMode] = useState<AxesMode | null>(null);
  const [ocrEffectiveDate, setOcrEffectiveDate] = useState(todayIsoDate);
  const [ocrFileName, setOcrFileName] = useState<string>('');
  const [ocrMeta, setOcrMeta] = useState<{
    provider: string;
    modelId: string;
    axesMode: AxesMode;
    detectedMilkCategory: 'COW' | 'BUFFALO' | null;
    detectedAxesMode: AxesMode | null;
    sourceDocumentTitle: string | null;
    printedEffectiveDate: string | null;
    warnings: string[];
  } | null>(null);
  const [ocrRows, setOcrRows] = useState<EditableRateMatrixCell[]>([]);
  const [ocrPage, setOcrPage] = useState(0);

  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const mcQuery = useQuery({
    queryKey: ['staff-mod-measurement-config', session?.dairyId, scopedCenterId || 'ORG_WIDE'],
    enabled: Boolean(session?.token && session?.dairyId && !isOffline),
    staleTime: 60_000,
    queryFn: () => dairyBusinessService.getDairyMeasurementConfig(session!.dairyId!, scopedCenterId),
  });
  const mcBoundsOverride = useMemo<MeasurementBoundsOverride | null>(() => {
    const cfg = mcQuery.data;
    if (!cfg) return null;
    return {
      fatMin: cfg.fatMin ?? null,
      fatMax: cfg.fatMax ?? null,
      snfMin: cfg.snfMin ?? null,
      snfMax: cfg.snfMax ?? null,
      degreeMin: cfg.degreeMin ?? null,
      degreeMax: cfg.degreeMax ?? null,
    };
  }, [mcQuery.data]);

  const checkerMetaQuery = useQuery({
    queryKey: ['staff-mod-rate-checker-meta', session?.dairyId],
    enabled: Boolean(session?.token && gates.canQueryRateCharts && !isOffline),
    staleTime: 60_000,
    queryFn: () => dairyBusinessService.listRateChartsWithMeta(),
  });

  const selectedVersionId = selectedChart?.versionId || null;
  const cellsQuery = useQuery({
    queryKey: ['phase6-rate-cells', session?.dairyId, selectedVersionId],
    enabled: Boolean(
      session?.token && gates.canQueryRateCharts && selectedVersionId && !isOffline
    ),
    staleTime: 60_000,
    queryFn: () => dairyBusinessService.getRateChartVersionCells(selectedVersionId as string),
  });

  const refreshCharts = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ['staff-mod-rate-charts'] }),
      qc.invalidateQueries({ queryKey: ['phase6-rate-cells'] }),
      qc.invalidateQueries({ queryKey: ['staff-mod-rate-checker-meta'] }),
    ]);
  };

  const resolveCenterIdForCreate = (): string | null => {
    if (!gates.dataScope.isOrganizationWide) return gates.dataScope.verifiedCenterId || null;
    if (formCenterScope === 'CENTER') return session?.centerId || null;
    return null;
  };

  // Filtered charts list
  const charts = rateChartsQuery.data || [];
  const filteredCharts = useMemo(
    () =>
      charts.filter((c) => {
        if (filterCategory !== 'ALL' && c.milkCategory !== filterCategory) return false;
        if (filterScope !== 'ALL' && c.centerScope !== filterScope) return false;
        return true;
      }),
    [charts, filterCategory, filterScope]
  );

  // Only flag active approved charts that require a measurement disabled in global capture config.
  // Never compare COW and BUFFALO charts against a shared global pricingAxesMode.
  const mismatchedCharts = useMemo(() => {
    const cfg = mcQuery.data;
    if (!cfg) return [] as Array<{ chart: RateChartReadItem; chartAxes: AxesMode; reason: string }>;
    const hits: Array<{ chart: RateChartReadItem; chartAxes: AxesMode; reason: string }> = [];
    for (const c of charts) {
      const elig = evaluateRateChartEligibility(c);
      const chartAxes = normalizeChartPricingAxesMode(c.axesMode);
      if (!elig.isEligible || !chartAxes) continue;
      const compat = validateChartAxesAgainstMeasurementConfig(chartAxes, cfg);
      if (!compat.isCompatible) {
        hits.push({
          chart: c,
          chartAxes,
          reason:
            compat.reason ||
            `Active ${c.milkCategory} rate chart uses '${chartAxes}' axes, which requires a measurement disabled in global capture configuration.`,
        });
      }
    }
    return hits;
  }, [charts, mcQuery.data]);

  const activeCowSelection = useMemo(
    () =>
      selectActiveRateChartForCategory(charts, {
        milkCategory: 'COW',
        centerId: scopedCenterId || mcQuery.data?.centerId || null,
      }),
    [charts, mcQuery.data?.centerId, scopedCenterId]
  );
  const activeBuffaloSelection = useMemo(
    () =>
      selectActiveRateChartForCategory(charts, {
        milkCategory: 'BUFFALO',
        centerId: scopedCenterId || mcQuery.data?.centerId || null,
      }),
    [charts, mcQuery.data?.centerId, scopedCenterId]
  );

  const getActiveChartAxesForCategory = (cat: 'COW' | 'BUFFALO'): AxesMode | null => {
    const sel = cat === 'COW' ? activeCowSelection : activeBuffaloSelection;
    return normalizeChartPricingAxesMode(sel.chart?.axesMode);
  };

  const activeCalcSelection = calcCategory === 'COW' ? activeCowSelection : activeBuffaloSelection;
  const activeCalcPreview =
    calcPreview && calcPreview.milkCategory === calcCategory ? calcPreview : null;
  const calcChartAxes: AxesMode | null =
    normalizeChartPricingAxesMode(activeCalcPreview?.axesMode) ||
    normalizeChartPricingAxesMode(activeCalcSelection.chart?.axesMode) ||
    null;

  // Formula Builder initializes from its selected category's active chart or explicit user selection.
  const formAxes: AxesMode =
    formAxesMode || getActiveChartAxesForCategory(formCategory) || 'FAT_SNF';

  // Paginated matrix viewer with degree slices
  const availableDegreeSlices = useMemo(() => {
    const set = new Set<string>();
    for (const c of cellsQuery.data || []) {
      if (c.degreeValue !== null && c.degreeValue !== undefined) {
        set.add(String(c.degreeValue));
      }
    }
    return Array.from(set).sort((a, b) => Number(a) - Number(b));
  }, [cellsQuery.data]);

  const displayedCells = useMemo(() => {
    const raw = cellsQuery.data || [];
    if (availableDegreeSlices.length > 0 && degreeSlice) {
      return raw.filter((c) => String(c.degreeValue) === degreeSlice);
    }
    return raw;
  }, [cellsQuery.data, availableDegreeSlices, degreeSlice]);

  const totalCellPages = Math.max(1, Math.ceil(displayedCells.length / CELLS_PAGE_SIZE));
  const pagedCells = displayedCells.slice(
    cellsPage * CELLS_PAGE_SIZE,
    (cellsPage + 1) * CELLS_PAGE_SIZE
  );

  // Manual Matrix grid generation (uses explicit user selection or selected category's existing chart axes)
  const manualAxes: AxesMode =
    matAxesMode || getActiveChartAxesForCategory(matCategory) || 'FAT_SNF';
  const manualFatVals = useMemo(
    () => buildRateAxisSeries(Number(matMinFat), Number(matMaxFat), Number(matFatStep), 30),
    [matMinFat, matMaxFat, matFatStep]
  );
  const manualSnfVals = useMemo(
    () =>
      manualAxes === 'FAT_ONLY'
        ? []
        : buildRateAxisSeries(Number(matMinSnf), Number(matMaxSnf), Number(matSnfStep), 30),
    [manualAxes, matMinSnf, matMaxSnf, matSnfStep]
  );
  const manualDegVals = useMemo(
    () =>
      manualAxes === 'FAT_SNF_DEGREE'
        ? buildRateAxisSeries(Number(matMinDeg), Number(matMaxDeg), Number(matDegStep), 10)
        : [],
    [manualAxes, matMinDeg, matMaxDeg, matDegStep]
  );

  const manualEditableRows = useMemo<EditableRateMatrixCell[]>(() => {
    const dList = manualAxes === 'FAT_SNF_DEGREE' ? manualDegVals : [null];
    const sList = manualAxes === 'FAT_ONLY' ? [null] : manualSnfVals;
    const rows: EditableRateMatrixCell[] = [];
    for (const d of dList) {
      for (const f of manualFatVals) {
        for (const snf of sList) {
          const k = makeRateCellKey(f, snf, d);
          rows.push({
            id: k,
            fatPercentage: String(f),
            snfPercentage: snf === null ? '' : String(snf),
            degreePercentage: d === null ? '' : String(d),
            ratePerUnit: matInputs[k] ?? '',
            status: 'VALID',
            reasons: [],
          });
        }
      }
    }
    return rows;
  }, [manualAxes, manualFatVals, manualSnfVals, manualDegVals, matInputs]);

  const manualValidation = useMemo(
    () => revalidateEditableRateRows(manualEditableRows, matCategory, manualAxes, mcBoundsOverride),
    [manualEditableRows, matCategory, manualAxes, mcBoundsOverride]
  );

  // Auto Builder matrix generation (shared authoritative logic; uses explicit selection or category's chart axes)
  const autoAxes: AxesMode =
    autoAxesMode || getActiveChartAxesForCategory(autoCategory) || 'FAT_SNF';
  const autoGenerated = useMemo(
    () =>
      generateAutoRateMatrix({
        milkCategory: autoCategory,
        axesMode: autoAxes,
        baseRate: Number(autoBaseRate),
        baseFat: Number(autoBaseFat),
        baseSnf: autoAxes === 'FAT_ONLY' ? null : Number(autoBaseSnf),
        baseDegree: autoAxes === 'FAT_SNF_DEGREE' ? Number(autoBaseDegree) : null,
        fatFactor: Number(autoFatFactor),
        snfFactor: autoAxes === 'FAT_ONLY' ? 0 : Number(autoSnfFactor),
        degreeFactor: autoAxes === 'FAT_SNF_DEGREE' ? Number(autoDegreeFactor) : null,
        minFloorRate: Number(autoMinFloor) || 0.01,
        minFat: Number(autoMinFat),
        maxFat: Number(autoMaxFat),
        fatStep: Number(autoFatStep),
        minSnf: autoAxes === 'FAT_ONLY' ? null : Number(autoMinSnf),
        maxSnf: autoAxes === 'FAT_ONLY' ? null : Number(autoMaxSnf),
        snfStep: autoAxes === 'FAT_ONLY' ? null : Number(autoSnfStep),
        minDegree: autoAxes === 'FAT_SNF_DEGREE' ? Number(autoMinDeg) : null,
        maxDegree: autoAxes === 'FAT_SNF_DEGREE' ? Number(autoMaxDeg) : null,
        degreeStep: autoAxes === 'FAT_SNF_DEGREE' ? Number(autoDegStep) : null,
      }),
    [
      autoCategory,
      autoAxes,
      autoBaseRate,
      autoBaseFat,
      autoBaseSnf,
      autoBaseDegree,
      autoFatFactor,
      autoSnfFactor,
      autoDegreeFactor,
      autoMinFloor,
      autoMinFat,
      autoMaxFat,
      autoFatStep,
      autoMinSnf,
      autoMaxSnf,
      autoSnfStep,
      autoMinDeg,
      autoMaxDeg,
      autoDegStep,
    ]
  );

  // OCR validation summary — follows detected/reviewed source chart axes, NEVER forced global config
  const ocrAxesMode: AxesMode =
    ocrReviewedAxesMode || ocrMeta?.axesMode || ocrMeta?.detectedAxesMode || 'FAT_SNF';
  const ocrBounds = useMemo(
    () => getRateMatrixAxisBounds(ocrCategory, mcBoundsOverride),
    [ocrCategory, mcBoundsOverride]
  );
  const ocrValidation = useMemo(
    () =>
      revalidateEditableRateRows(ocrRows, ocrCategory, ocrAxesMode, mcBoundsOverride),
    [ocrRows, ocrCategory, ocrAxesMode, mcBoundsOverride]
  );

  const cancelCalcPreview = () => {
    if (calcPreviewAbortRef.current) {
      calcPreviewAbortRef.current.abort();
      calcPreviewAbortRef.current = null;
    }
    calcPreviewSeqRef.current += 1;
    setCalcPreview(null);
  };

  useEffect(() => {
    return () => {
      if (calcPreviewAbortRef.current) {
        calcPreviewAbortRef.current.abort();
        calcPreviewAbortRef.current = null;
      }
      calcPreviewSeqRef.current += 1;
    };
  }, []);

  // Mutations
  const previewMutation = useMutation({
    mutationFn: () => {
      const fat = Number(calcFat);
      const snf = calcSnf.trim() ? Number(calcSnf) : null;
      const deg = calcDegree.trim() ? Number(calcDegree) : null;
      const qty = Number(calcQty);
      if (!Number.isFinite(fat) || fat <= 0) throw new Error(t('opsMilkFatLabel'));
      if (!Number.isFinite(qty) || qty <= 0) throw new Error(t('opsMilkQuantityLitersLabel'));
      cancelCalcPreview();
      const requestSeq = calcPreviewSeqRef.current;
      const requestedCategory = calcCategory;
      const controller = new AbortController();
      calcPreviewAbortRef.current = controller;
      return dairyBusinessService
        .previewMilkRate(
          {
            milkCategory: requestedCategory,
            fatPercentage: fat,
            snfPercentage: calcChartAxes === 'FAT_ONLY' ? null : snf,
            degreeValue: calcChartAxes === 'FAT_SNF_DEGREE' ? deg : null,
            weightLiters: qty,
            centerId: scopedCenterId,
          },
          { signal: controller.signal }
        )
        .then((res) => ({ res, requestSeq, requestedCategory, controller }));
    },
    onSuccess: ({ res, requestSeq, requestedCategory, controller }) => {
      if (calcPreviewAbortRef.current === controller) {
        calcPreviewAbortRef.current = null;
      }
      if (
        controller.signal.aborted ||
        calcPreviewSeqRef.current !== requestSeq ||
        res.milkCategory !== requestedCategory
      ) {
        return;
      }
      setErrorMsg(null);
      setCalcPreview(res);
    },
    onError: (err: any) => {
      if (isRequestCanceledError(err)) return;
      setErrorMsg(extractApiErrorMessage(err, t('modShellErrorTitle')));
    },
  });

  const saveFormulaMutation = useMutation({
    mutationFn: async () => {
      const activeAxes = formAxes;
      const base = Number(formBaseRate);
      if (formTitle.trim().length < 3) throw new Error(t('opsRateChartNameLabel'));
      if (!Number.isFinite(base) || base <= 0) throw new Error(t('opsRateBaseRateLabel'));
      const isFatOnly = activeAxes === 'FAT_ONLY';
      const isDeg = activeAxes === 'FAT_SNF_DEGREE';
      const payload = {
        title: formTitle.trim(),
        milkCategory: formCategory,
        axesMode: activeAxes,
        pricingType: 'TWO_AXIS_FORMULA' as const,
        baseRatePerLiter: base,
        baseFat: Number(formBaseFat),
        baseSnf: isFatOnly ? null : Number(formBaseSnf),
        baseDegree: isDeg ? Number(formBaseDegree) : null,
        fatFactor: Number(formFatFactor),
        snfFactor: isFatOnly ? 0 : Number(formSnfFactor),
        degreeFactor: isDeg ? Number(formDegreeFactor) : null,
        minFloorRate: Number(formMinFloor) || 0.01,
        effectiveDate: formEffectiveDate.trim() || undefined,
        changeNotes: formNotes.trim() || undefined,
        centerId: resolveCenterIdForCreate(),
      };
      if (editingVersionId) {
        return dairyBusinessService.updateRateChartDraft(editingVersionId, payload);
      }
      return dairyBusinessService.createRateChartDraft(payload);
    },
    onSuccess: async (res) => {
      setErrorMsg(null);
      setSuccessMsg(res.message);
      setEditingVersionId(null);
      setFormTitle('');
      setFormNotes('');
      await refreshCharts();
      setActiveTab('OVERVIEW');
    },
    onError: (err: any) => {
      setSuccessMsg(null);
      setErrorMsg(extractApiErrorMessage(err, t('modShellErrorTitle')));
    },
  });

  const saveManualMatrixMutation = useMutation({
    mutationFn: async () => {
      if (matTitle.trim().length < 3) throw new Error(t('opsRateChartNameLabel'));
      const { summary, rows } = manualValidation;
      if (rows.length === 0) throw new Error('Generate at least one matrix cell first.');
      if (summary.missingCount > 0 || summary.invalidCount > 0 || summary.duplicateCount > 0) {
        throw new Error(
          `Matrix validation failed: ${summary.missingCount} missing, ${summary.invalidCount} invalid, ${summary.duplicateCount} duplicate cells.`
        );
      }
      const cells = rows.map((r) => ({
        fatPercentage: Number(r.fatPercentage),
        snfPercentage: manualAxes === 'FAT_ONLY' ? null : Number(r.snfPercentage),
        degreePercentage: manualAxes === 'FAT_SNF_DEGREE' ? Number(r.degreePercentage) : null,
        ratePerUnit: Number(r.ratePerUnit),
      }));
      if (editingVersionId) {
        return dairyBusinessService.updateRateChartDraft(editingVersionId, {
          title: matTitle.trim(),
          axesMode: manualAxes,
          effectiveDate: matEffectiveDate.trim() || undefined,
          changeNotes: matNotes.trim() || undefined,
          cells,
        });
      }
      return dairyBusinessService.createRateChartDraft({
        title: matTitle.trim(),
        milkCategory: matCategory,
        axesMode: manualAxes,
        pricingType: 'GRID',
        effectiveDate: matEffectiveDate.trim() || undefined,
        changeNotes: matNotes.trim() || undefined,
        centerId: resolveCenterIdForCreate(),
        cells,
      });
    },
    onSuccess: async (res) => {
      setErrorMsg(null);
      setSuccessMsg(res.message);
      setEditingVersionId(null);
      setMatTitle('');
      setMatNotes('');
      await refreshCharts();
      setActiveTab('OVERVIEW');
    },
    onError: (err: any) => {
      setSuccessMsg(null);
      setErrorMsg(extractApiErrorMessage(err, t('modShellErrorTitle')));
    },
  });

  const saveAutoBuilderMutation = useMutation({
    mutationFn: () => {
      if (autoTitle.trim().length < 3) throw new Error(t('opsRateChartNameLabel'));
      if (autoGenerated.errors.length > 0) {
        throw new Error(autoGenerated.errors.join(' '));
      }
      const isFatOnly = autoAxes === 'FAT_ONLY';
      const isDeg = autoAxes === 'FAT_SNF_DEGREE';
      return dairyBusinessService.createRateChartDraft({
        title: autoTitle.trim(),
        milkCategory: autoCategory,
        axesMode: autoAxes,
        pricingType: autoOutputType === 'GRID' ? 'GRID' : 'TWO_AXIS_FORMULA',
        baseRatePerLiter: Number(autoBaseRate),
        baseFat: Number(autoBaseFat),
        baseSnf: isFatOnly ? null : Number(autoBaseSnf),
        baseDegree: isDeg ? Number(autoBaseDegree) : null,
        fatFactor: Number(autoFatFactor),
        snfFactor: isFatOnly ? 0 : Number(autoSnfFactor),
        degreeFactor: isDeg ? Number(autoDegreeFactor) : null,
        minFat: Number(autoMinFat),
        maxFat: Number(autoMaxFat),
        fatStep: Number(autoFatStep),
        minSnf: isFatOnly ? null : Number(autoMinSnf),
        maxSnf: isFatOnly ? null : Number(autoMaxSnf),
        snfStep: isFatOnly ? undefined : Number(autoSnfStep),
        minDegree: isDeg ? Number(autoMinDeg) : null,
        maxDegree: isDeg ? Number(autoMaxDeg) : null,
        degreeStep: isDeg ? Number(autoDegStep) : undefined,
        minFloorRate: Number(autoMinFloor) || 0.01,
        effectiveDate: autoEffectiveDate.trim() || undefined,
        changeNotes: autoNotes.trim() || `Generated via Mobile Auto Builder (${autoAxes})`,
        centerId: resolveCenterIdForCreate(),
        ...(autoOutputType === 'GRID' ? { cells: autoGenerated.cells } : {}),
      });
    },
    onSuccess: async (res) => {
      setErrorMsg(null);
      setSuccessMsg(res.message);
      setAutoTitle('');
      setAutoNotes('');
      await refreshCharts();
      setActiveTab('OVERVIEW');
    },
    onError: (err: any) => {
      setSuccessMsg(null);
      setErrorMsg(extractApiErrorMessage(err, t('modShellErrorTitle')));
    },
  });

  const ocrExtractMutation = useMutation({
    mutationFn: (payload: { fileBase64: string; mimeType: string; fileName: string }) =>
      // Do NOT pass global effectiveAxesMode as targetAxesMode — let OCR detect source category & axes independently.
      dairyBusinessService.extractRateChartOcr({
        fileBase64: payload.fileBase64,
        mimeType: payload.mimeType,
        fileName: payload.fileName,
        centerId: resolveCenterIdForCreate(),
      }),
    onSuccess: (res) => {
      setErrorMsg(null);
      const detectedAxes =
        normalizeChartPricingAxesMode(res.detectedAxesMode) ||
        normalizeChartPricingAxesMode(res.axesMode) ||
        'FAT_SNF';
      const detectedCat = res.detectedMilkCategory || res.milkCategory || null;
      if (detectedCat) {
        setOcrCategory(detectedCat);
      }
      setOcrReviewedAxesMode(detectedAxes);
      setOcrMeta({
        provider: res.provider,
        modelId: res.modelId,
        axesMode: detectedAxes,
        detectedMilkCategory: res.detectedMilkCategory ?? null,
        detectedAxesMode: normalizeChartPricingAxesMode(res.detectedAxesMode),
        sourceDocumentTitle: res.sourceDocumentTitle ?? null,
        printedEffectiveDate: res.printedEffectiveDate ?? null,
        warnings: res.warnings,
      });
      setOcrRows(
        res.cells.map((c, idx) => ({
          id: `ocr-${idx}`,
          fatPercentage: c.fatPercentage != null ? String(c.fatPercentage) : '',
          snfPercentage: c.snfPercentage != null ? String(c.snfPercentage) : '',
          degreePercentage: c.degreePercentage != null ? String(c.degreePercentage) : '',
          ratePerUnit: c.ratePerUnit != null ? String(c.ratePerUnit) : '',
          confidence: c.confidence,
          status: c.status,
          reasons: c.reasons || [],
        }))
      );
      setOcrPage(0);
    },
    onError: (err: any) => {
      setErrorMsg(extractApiErrorMessage(err, 'Vision OCR extraction failed.'));
    },
  });

  const saveOcrDraftMutation = useMutation({
    mutationFn: () => {
      if (ocrTitle.trim().length < 3) throw new Error(t('opsRateChartNameLabel'));
      const { summary, rows } = ocrValidation;
      if (rows.length === 0) throw new Error('No OCR cells available to save.');
      if (summary.missingCount > 0 || summary.invalidCount > 0 || summary.duplicateCount > 0) {
        throw new Error(
          `Correct OCR cells before saving draft: ${summary.missingCount} missing, ${summary.invalidCount} invalid, ${summary.duplicateCount} duplicate.`
        );
      }
      const modeUsed = ocrAxesMode;
      return dairyBusinessService.createRateChartDraft({
        title: ocrTitle.trim(),
        milkCategory: ocrCategory,
        axesMode: modeUsed,
        pricingType: 'GRID',
        effectiveDate: ocrEffectiveDate.trim() || undefined,
        changeNotes: `Imported from Vision OCR (${ocrMeta?.provider || 'UNKNOWN'} / ${ocrMeta?.modelId || 'UNKNOWN'}). Draft only — requires review & approval.`,
        centerId: resolveCenterIdForCreate(),
        cells: rows.map((r) => ({
          fatPercentage: Number(r.fatPercentage),
          snfPercentage: modeUsed === 'FAT_ONLY' ? null : Number(r.snfPercentage),
          degreePercentage: modeUsed === 'FAT_SNF_DEGREE' ? Number(r.degreePercentage) : null,
          ratePerUnit: Number(r.ratePerUnit),
        })),
        ocrSourceMetadata: {
          provider: ocrMeta?.provider,
          modelId: ocrMeta?.modelId,
          fileName: ocrFileName,
          detectedMilkCategory: ocrMeta?.detectedMilkCategory ?? null,
          detectedAxesMode: ocrMeta?.detectedAxesMode ?? null,
        },
      });
    },
    onSuccess: async (res) => {
      setErrorMsg(null);
      setSuccessMsg(`${res.message} (Saved as DRAFT — never auto-published.)`);
      setOcrRows([]);
      setOcrMeta(null);
      setOcrReviewedAxesMode(null);
      setOcrTitle('');
      await refreshCharts();
      setActiveTab('OVERVIEW');
    },
    onError: (err: any) => {
      setSuccessMsg(null);
      setErrorMsg(extractApiErrorMessage(err, t('modShellErrorTitle')));
    },
  });

  const submitMutation = useMutation({
    mutationFn: (versionId: string) => dairyBusinessService.submitRateChartVersion(versionId),
    onSuccess: async (res) => {
      setErrorMsg(null);
      setSuccessMsg(res.message);
      await refreshCharts();
    },
    onError: (err: any) => {
      setSuccessMsg(null);
      setErrorMsg(extractApiErrorMessage(err, t('modShellErrorTitle')));
    },
  });

  const confirmGovernanceMutation = useMutation({
    mutationFn: async () => {
      if (!confirmAction) return;
      if (confirmAction.type === 'APPROVE') {
        return dairyBusinessService.approveRateChartVersion(confirmAction.targetId);
      }
      if (confirmAction.type === 'DEACTIVATE') {
        return dairyBusinessService.deactivateRateChart(
          confirmAction.targetId,
          'Deactivated from authorized mobile Rate Charts screen'
        );
      }
      return dairyBusinessService.activateRateChart(confirmAction.targetId);
    },
    onSuccess: async (res) => {
      setConfirmAction(null);
      setErrorMsg(null);
      if (res?.message) setSuccessMsg(res.message);
      await refreshCharts();
    },
    onError: (err: any) => {
      setConfirmAction(null);
      setSuccessMsg(null);
      setErrorMsg(extractApiErrorMessage(err, t('modShellErrorTitle')));
    },
  });

  const startEditDraft = (chart: RateChartReadItem) => {
    if (!chart.versionId || chart.versionStatus !== 'DRAFT') return;
    const persistedAxes: AxesMode = normalizeChartPricingAxesMode(chart.axesMode) || 'FAT_SNF';
    const cat: 'COW' | 'BUFFALO' = chart.milkCategory === 'BUFFALO' ? 'BUFFALO' : 'COW';
    setEditingVersionId(chart.versionId);

    if (String(chart.pricingType || '').toUpperCase() === 'GRID') {
      setMatTitle(chart.name);
      setMatCategory(cat);
      setMatAxesMode(persistedAxes);
      if (chart.effectiveFrom) setMatEffectiveDate(chart.effectiveFrom.slice(0, 10));
      if (chart.notes) setMatNotes(chart.notes);
      setMatInputs({});
      void dairyBusinessService
        .getRateChartVersionCells(chart.versionId)
        .then((cells) => {
          const nextInputs: Record<string, string> = {};
          const fats = cells.map((c) => c.fatPercentage).filter((n) => Number.isFinite(n));
          const snfs = cells
            .map((c) => c.snfPercentage)
            .filter((n): n is number => n !== null && Number.isFinite(n));
          const degs = cells
            .map((c) => c.degreeValue)
            .filter((n): n is number => n !== null && Number.isFinite(n));
          if (fats.length > 0) {
            setMatMinFat(String(Math.min(...fats)));
            setMatMaxFat(String(Math.max(...fats)));
          }
          if (snfs.length > 0) {
            setMatMinSnf(String(Math.min(...snfs)));
            setMatMaxSnf(String(Math.max(...snfs)));
          }
          if (degs.length > 0) {
            setMatMinDeg(String(Math.min(...degs)));
            setMatMaxDeg(String(Math.max(...degs)));
            setMatDegSlice(String(degs[0]));
          }
          for (const c of cells) {
            nextInputs[makeRateCellKey(c.fatPercentage, c.snfPercentage, c.degreeValue)] = String(
              c.ratePerLiter
            );
          }
          setMatInputs(nextInputs);
        })
        .catch(() => {});
      setActiveTab('MANUAL');
      return;
    }

    setFormTitle(chart.name);
    setFormCategory(cat);
    setFormAxesMode(persistedAxes);
    if (chart.baseRate != null) setFormBaseRate(String(chart.baseRate));
    if (chart.baseFat != null) setFormBaseFat(String(chart.baseFat));
    if (chart.baseSnf != null) setFormBaseSnf(String(chart.baseSnf));
    if (chart.baseDegree != null) setFormBaseDegree(String(chart.baseDegree));
    if (chart.fatFactor != null) setFormFatFactor(String(chart.fatFactor));
    if (chart.snfFactor != null) setFormSnfFactor(String(chart.snfFactor));
    if (chart.degreeFactor != null) setFormDegreeFactor(String(chart.degreeFactor));
    if (chart.effectiveFrom) setFormEffectiveDate(chart.effectiveFrom.slice(0, 10));
    if (chart.notes) setFormNotes(chart.notes);
    setActiveTab('FORMULA');
  };

  const handleOcrImagePick = async (source: 'GALLERY' | 'CAMERA') => {
    setErrorMsg(null);
    if (Platform.OS === 'web') {
      handleWebOcrFilePick();
      return;
    }
    try {
      const ImagePicker = require('expo-image-picker') as typeof import('expo-image-picker');
      const perm =
        source === 'CAMERA'
          ? await ImagePicker.requestCameraPermissionsAsync()
          : await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        setErrorMsg(
          source === 'CAMERA'
            ? 'Camera permission is required to capture a rate chart photo.'
            : 'Photo library permission is required to pick a rate chart image.'
        );
        return;
      }
      const result =
        source === 'CAMERA'
          ? await ImagePicker.launchCameraAsync({
              mediaTypes: ['images'],
              base64: true,
              quality: 0.9,
            })
          : await ImagePicker.launchImageLibraryAsync({
              mediaTypes: ['images'],
              base64: true,
              quality: 0.9,
            });
      if (result.canceled || !result.assets?.[0]) return;
      const asset = result.assets[0];
      let base64 = asset.base64 || '';
      if (!base64 && asset.uri) {
        const { File } = require('expo-file-system') as typeof import('expo-file-system');
        const file = new File(asset.uri);
        base64 = await file.base64();
      }
      if (!base64) {
        setErrorMsg('Could not read image data for OCR. Try another image or use PDF picker.');
        return;
      }
      const name = asset.fileName || `rate-chart-${Date.now()}.jpg`;
      const mimeType = asset.mimeType || (name.toLowerCase().endsWith('.png') ? 'image/png' : 'image/jpeg');
      setOcrFileName(name);
      ocrExtractMutation.mutate({ fileBase64: base64, mimeType, fileName: name });
    } catch (err: any) {
      setErrorMsg(
        err?.message?.includes('Cannot find native module') || err?.code === 'ERR_MODULE_NOT_FOUND'
          ? 'Native image picker module requires rebuilding the app dev client (expo-image-picker / expo-document-picker added). Rebuild or use Dairy Admin Web.'
          : extractApiErrorMessage(err, 'Failed to pick rate chart image.')
      );
    }
  };

  const handleOcrDocumentPick = async () => {
    setErrorMsg(null);
    if (Platform.OS === 'web') {
      handleWebOcrFilePick();
      return;
    }
    try {
      const DocumentPicker = require('expo-document-picker') as typeof import('expo-document-picker');
      const result = await DocumentPicker.getDocumentAsync({
        type: ['image/png', 'image/jpeg', 'image/webp', 'application/pdf'],
        copyToCacheDirectory: true,
      });
      if (result.canceled || !result.assets?.[0]) return;
      const asset = result.assets[0];
      const { File } = require('expo-file-system') as typeof import('expo-file-system');
      const file = new File(asset.uri);
      const base64 = await file.base64();
      if (!base64) {
        setErrorMsg('Could not read selected file data for OCR.');
        return;
      }
      const name = asset.name || `rate-chart-${Date.now()}`;
      const mimeType =
        asset.mimeType || (name.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'image/png');
      setOcrFileName(name);
      ocrExtractMutation.mutate({ fileBase64: base64, mimeType, fileName: name });
    } catch (err: any) {
      setErrorMsg(
        err?.message?.includes('Cannot find native module') || err?.code === 'ERR_MODULE_NOT_FOUND'
          ? 'Native document picker module requires rebuilding the app dev client (expo-document-picker added). Rebuild or use Dairy Admin Web.'
          : extractApiErrorMessage(err, 'Failed to pick rate chart document.')
      );
    }
  };

  const handleWebOcrFilePick = () => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') {
      void handleOcrDocumentPick();
      return;
    }
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/png,image/jpeg,image/webp,application/pdf';
    input.onchange = () => {
      const file = input.files?.[0];
      if (!file) return;
      setOcrFileName(file.name);
      const reader = new FileReader();
      reader.onload = () => {
        const result = String(reader.result || '');
        const base64 = result.includes(',') ? result.split(',')[1] || '' : result;
        if (!base64) return;
        ocrExtractMutation.mutate({
          fileBase64: base64,
          mimeType: file.type || 'image/png',
          fileName: file.name,
        });
      };
      reader.readAsDataURL(file);
    };
    input.click();
  };

  const availableTabs: Array<{ id: RateTab; label: string }> = [
    { id: 'OVERVIEW', label: 'Charts' },
    { id: 'CALCULATOR', label: 'Calculator' },
    ...(canCreate || canEdit ? [{ id: 'FORMULA' as const, label: 'Formula' }] : []),
    ...(canCreate || canEdit ? [{ id: 'MANUAL' as const, label: 'Manual Matrix' }] : []),
    ...(canCreate ? [{ id: 'AUTO' as const, label: 'Auto Builder' }] : []),
    ...(canCreate || canEdit ? [{ id: 'OCR' as const, label: 'OCR Import' }] : []),
  ];

  const renderAxesSelector = (value: AxesMode, onChange: (m: AxesMode) => void) => (
    <View style={s.chipRow}>
      {(['FAT_ONLY', 'FAT_SNF', 'FAT_SNF_DEGREE'] as const).map((m) => (
        <Pressable
          key={m}
          onPress={() => onChange(m)}
          style={[s.pill, value === m && s.pillActive]}
        >
          <Text style={[s.pillText, value === m && s.pillTextActive]}>{m}</Text>
        </Pressable>
      ))}
    </View>
  );

  const checkerMeta = checkerMetaQuery.data?.meta;

  return (
    <>
      <OfflineSensitiveNoticeBanner />
      <OperationFeedbackBanner
        successMessage={successMsg}
        errorMessage={
          errorMsg ||
          (mismatchedCharts.length > 0 ? mismatchedCharts[0]!.reason : null)
        }
        onDismiss={() => {
          setSuccessMsg(null);
          setErrorMsg(null);
        }}
      />

      {/* Mobile Tab Navigation */}
      <ClayCard variant="inset" style={s.sectionCard}>
        <View style={s.rowBetween}>
          <Text style={s.rowMeta}>
            Capture: FAT On · SNF {mcQuery.data ? (mcQuery.data.snfEnabled ? 'On' : 'Off') : '—'} · CLR{' '}
            {mcQuery.data ? (mcQuery.data.degreeEnabled ? 'On' : 'Off') : '—'}
          </Text>
          {checkerMeta ? (
            <ClayBadge
              label={
                checkerMeta.canSelfApprove
                  ? 'Sole / Primary Auth'
                  : `${checkerMeta.otherCheckersCount} Checker(s)`
              }
              variant={checkerMeta.canSelfApprove ? 'brass' : 'forest'}
            />
          ) : null}
        </View>
        <Text style={s.hintBody}>
          Active Charts — COW:{' '}
          {activeCowSelection.chart
            ? `${normalizeChartPricingAxesMode(activeCowSelection.chart.axesMode) || 'FAT_SNF'} v${activeCowSelection.chart.versionNumber ?? '—'}`
            : activeCowSelection.availabilityState}{' '}
          · BUFFALO:{' '}
          {activeBuffaloSelection.chart
            ? `${normalizeChartPricingAxesMode(activeBuffaloSelection.chart.axesMode) || 'FAT_SNF'} v${activeBuffaloSelection.chart.versionNumber ?? '—'}`
            : activeBuffaloSelection.availabilityState}
        </Text>
        <View style={s.chipRow}>
          {availableTabs.map((tab) => (
            <Pressable
              key={tab.id}
              onPress={() => {
                if (tab.id !== 'FORMULA' && tab.id !== 'MANUAL') setEditingVersionId(null);
                setActiveTab(tab.id);
              }}
              style={[s.pill, activeTab === tab.id && s.pillActive]}
            >
              <Text style={[s.pillText, activeTab === tab.id && s.pillTextActive]}>
                {tab.label}
              </Text>
            </Pressable>
          ))}
        </View>
      </ClayCard>

      {/* TAB 1: OVERVIEW & GOVERNANCE */}
      {activeTab === 'OVERVIEW' ? (
        <>
          <ClayCard variant="raised" style={s.sectionCard}>
            <View style={s.rowBetween}>
              <Text style={s.sectionTitle}>{t('modRatesOverviewTitle')}</Text>
              <ClayBadge
                label={
                  gates.dataScope.isOrganizationWide
                    ? t('modShellScopeOrgWide')
                    : t('modShellScopeCenterBound')
                }
                variant="forest"
              />
            </View>

            <View style={s.chipRow}>
              {(['ALL', 'COW', 'BUFFALO'] as const).map((cat) => (
                <Pressable
                  key={cat}
                  onPress={() => setFilterCategory(cat)}
                  style={[s.pill, filterCategory === cat && s.pillActive]}
                >
                  <Text style={[s.pillText, filterCategory === cat && s.pillTextActive]}>{cat}</Text>
                </Pressable>
              ))}
              {gates.dataScope.isOrganizationWide
                ? (['ALL', 'ORGANIZATION_WIDE', 'CENTER_SPECIFIC'] as const).map((sc) => (
                    <Pressable
                      key={sc}
                      onPress={() => setFilterScope(sc)}
                      style={[s.pill, filterScope === sc && s.pillActive]}
                    >
                      <Text style={[s.pillText, filterScope === sc && s.pillTextActive]}>
                        {sc === 'ORGANIZATION_WIDE' ? 'Org-Wide' : sc === 'CENTER_SPECIFIC' ? 'Center' : 'All Scopes'}
                      </Text>
                    </Pressable>
                  ))
                : null}
            </View>

            {!gates.canQueryRateCharts ? (
              <Text style={s.mutedBody}>{t('modShellPermissionRestrictedDesc')}</Text>
            ) : rateChartsQuery.isLoading ? (
              LoadingView
            ) : rateChartsQuery.isError ? (
              ErrorView(() => rateChartsQuery.refetch())
            ) : filteredCharts.length === 0 ? (
              <Text style={s.mutedBody}>{t('modRatesEmptyCharts')}</Text>
            ) : (
              filteredCharts.map((chart) => {
                const targetId = chart.versionId || chart.chartId;
                const isSel =
                  selectedChart?.chartId === chart.chartId &&
                  selectedChart?.versionNumber === chart.versionNumber;
                const chartAxesNorm = normalizeChartPricingAxesMode(chart.axesMode);
                const chartCompat =
                  mcQuery.data && chartAxesNorm && evaluateRateChartEligibility(chart).isEligible
                    ? validateChartAxesAgainstMeasurementConfig(chartAxesNorm, mcQuery.data)
                    : null;
                return (
                  <Pressable
                    key={`${chart.chartId}-${chart.versionId ?? chart.versionNumber ?? 0}`}
                    onPress={() => {
                      setSelectedChart(chart);
                      setCellsPage(0);
                      setDegreeSlice('');
                    }}
                    style={[s.listRow, isSel && s.listRowSelected]}
                  >
                    <View style={s.listRowMain}>
                      <Text style={s.rowTitle}>{chart.name}</Text>
                      <Text style={s.rowMeta}>
                        {chart.milkCategory} · {chart.axesMode || 'FAT_SNF'} · {chart.pricingType}
                        {chart.versionNumber !== null ? ` · v${chart.versionNumber}` : ''}
                      </Text>
                      {chartCompat && !chartCompat.isCompatible ? (
                        <Text style={s.hintBody}>
                          Conflict (RATE_CHART_REQUIRES_DISABLED_MEASUREMENT): {chartCompat.reason}
                        </Text>
                      ) : null}
                      <Text style={s.rowMeta}>
                        {chart.centerScope === 'CENTER_SPECIFIC'
                          ? `Center: ${chart.centerName || chart.centerId || 'Specific'}`
                          : 'Org-Wide'}
                        {chart.effectiveFrom ? ` · Eff: ${chart.effectiveFrom.slice(0, 10)}` : ''}
                        {chart.baseRate !== null
                          ? ` · Base: ${formatLocalizedCurrency(chart.baseRate, locale, { decimals: 2 })}`
                          : ''}
                      </Text>
                      {chart.approvedBy || chart.publishedAt ? (
                        <Text style={s.hintBody}>
                          {chart.approvedBy ? `Approved by ${chart.approvedBy}` : ''}
                          {chart.publishedAt ? ` · Pub ${chart.publishedAt.slice(0, 10)}` : ''}
                        </Text>
                      ) : null}
                    </View>
                    <View style={s.rowRightCol}>
                      <ClayBadge
                        label={chart.isActive ? 'ACTIVE' : chart.versionStatus}
                        variant={
                          chart.versionStatus === 'APPROVED' || chart.isActive ? 'success' : 'pending'
                        }
                      />
                      {canEdit && chart.versionStatus === 'DRAFT' && chart.versionId ? (
                        <ClayButton
                          title="Edit Draft"
                          onPress={() => startEditDraft(chart)}
                          variant="outline"
                          size="sm"
                          disabled={isOffline}
                        />
                      ) : null}
                      {canSubmit && chart.versionStatus === 'DRAFT' && chart.versionId ? (
                        <ClayButton
                          title={t('opsRateSubmitBtn')}
                          onPress={() => submitMutation.mutate(targetId)}
                          variant="outline"
                          size="sm"
                          disabled={isOffline || submitMutation.isPending}
                        />
                      ) : null}
                      {canApprove && chart.versionStatus === 'SUBMITTED' && chart.versionId ? (
                        <ClayButton
                          title={t('opsRateApproveBtn')}
                          onPress={() =>
                            setConfirmAction({
                              type: 'APPROVE',
                              targetId,
                              label: `${chart.name} (Maker-checker enforced on server)`,
                            })
                          }
                          variant="secondary"
                          size="sm"
                          disabled={isOffline}
                        />
                      ) : null}
                      {canPublish && chart.versionStatus === 'APPROVED' && !chart.isActive ? (
                        <ClayButton
                          title={t('opsRateActivateBtn')}
                          onPress={() =>
                            setConfirmAction({
                              type: 'ACTIVATE',
                              targetId,
                              label: chart.name,
                            })
                          }
                          variant="primary"
                          size="sm"
                          disabled={isOffline}
                        />
                      ) : null}
                      {canPublish && chart.isActive && chart.centerScope === 'CENTER_SPECIFIC' ? (
                        <ClayButton
                          title="Deactivate Override"
                          onPress={() =>
                            setConfirmAction({
                              type: 'DEACTIVATE',
                              targetId: chart.chartId,
                              label: `Deactivate center override "${chart.name}"?`,
                            })
                          }
                          variant="outline"
                          size="sm"
                          disabled={isOffline}
                        />
                      ) : null}
                    </View>
                  </Pressable>
                );
              })
            )}
          </ClayCard>

          {/* Full Paginated Matrix Viewer */}
          {selectedChart && (cellsQuery.data || []).length > 0 ? (
            <ClayCard variant="raised" style={s.sectionCard}>
              <View style={s.rowBetween}>
                <Text style={s.sectionTitle}>
                  {t('opsRateCellsTitle')} · {selectedChart.name}
                </Text>
                <ClayBadge label={`${displayedCells.length} cells`} variant="sage" />
              </View>
              {availableDegreeSlices.length > 0 ? (
                <View style={s.chipRow}>
                  <Pressable
                    onPress={() => {
                      setDegreeSlice('');
                      setCellsPage(0);
                    }}
                    style={[s.pill, !degreeSlice && s.pillActive]}
                  >
                    <Text style={[s.pillText, !degreeSlice && s.pillTextActive]}>All CLR</Text>
                  </Pressable>
                  {availableDegreeSlices.map((d) => (
                    <Pressable
                      key={d}
                      onPress={() => {
                        setDegreeSlice(d);
                        setCellsPage(0);
                      }}
                      style={[s.pill, degreeSlice === d && s.pillActive]}
                    >
                      <Text style={[s.pillText, degreeSlice === d && s.pillTextActive]}>
                        CLR {d}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              ) : null}
              {pagedCells.map((cell, idx) => (
                <View key={`cell-${cellsPage}-${idx}`} style={s.listRow}>
                  <Text style={s.rowMeta}>
                    FAT {cell.fatPercentage}%
                    {cell.snfPercentage !== null ? ` · SNF ${cell.snfPercentage}%` : ''}
                    {cell.degreeValue !== null ? ` · CLR ${cell.degreeValue}` : ''}
                  </Text>
                  <Text style={s.rowAmount}>
                    {formatLocalizedRatePerUnit(cell.ratePerLiter, 'LITER', locale)}
                  </Text>
                </View>
              ))}
              <View style={s.rowBetween}>
                <ClayButton
                  title="Prev"
                  size="sm"
                  variant="outline"
                  disabled={cellsPage === 0}
                  onPress={() => setCellsPage((p) => Math.max(0, p - 1))}
                />
                <Text style={s.rowMeta}>
                  Page {cellsPage + 1} / {totalCellPages}
                </Text>
                <ClayButton
                  title="Next"
                  size="sm"
                  variant="outline"
                  disabled={cellsPage + 1 >= totalCellPages}
                  onPress={() => setCellsPage((p) => Math.min(totalCellPages - 1, p + 1))}
                />
              </View>
            </ClayCard>
          ) : null}
        </>
      ) : null}

      {/* TAB 2: CALCULATOR */}
      {activeTab === 'CALCULATOR' && gates.canQueryRateCharts ? (
        <ClayCard variant="raised" style={s.sectionCard}>
          <View style={s.rowBetween}>
            <Text style={s.sectionTitle}>{t('opsRatePreviewTitle')}</Text>
            <ClayBadge
              label={
                calcChartAxes
                  ? `${calcCategory} · ${calcChartAxes} · v${
                      activeCalcPreview?.rateChartVersion ?? activeCalcSelection.chart?.versionNumber ?? '—'
                    }`
                  : `${calcCategory} · ${activeCalcSelection.availabilityState}`
              }
              variant={calcChartAxes ? 'sage' : 'brass'}
            />
          </View>
          <View style={s.chipRow}>
            {(['COW', 'BUFFALO'] as const).map((cat) => (
              <Pressable
                key={cat}
                onPress={() => {
                  setCalcCategory(cat);
                  cancelCalcPreview();
                }}
                style={[s.pill, calcCategory === cat && s.pillActive]}
              >
                <Text style={[s.pillText, calcCategory === cat && s.pillTextActive]}>
                  {cat === 'COW' ? t('opsMilkCategoryCow') : t('opsMilkCategoryBuffalo')}
                </Text>
              </Pressable>
            ))}
          </View>
          <View style={s.fieldRow}>
            <View style={s.fieldHalf}>
              <ClayInput label={t('opsMilkFatLabel')} value={calcFat} onChangeText={(v) => { setCalcFat(v); cancelCalcPreview(); }} keyboardType="decimal-pad" />
            </View>
            {calcChartAxes !== 'FAT_ONLY' ? (
              <View style={s.fieldHalf}>
                <ClayInput label={t('opsMilkSnfLabel')} value={calcSnf} onChangeText={(v) => { setCalcSnf(v); cancelCalcPreview(); }} keyboardType="decimal-pad" />
              </View>
            ) : null}
            {calcChartAxes === 'FAT_SNF_DEGREE' ? (
              <View style={s.fieldHalf}>
                <ClayInput label={`${t('opsMilkDegreeLabel')} (CLR)`} value={calcDegree} onChangeText={(v) => { setCalcDegree(v); cancelCalcPreview(); }} keyboardType="decimal-pad" />
              </View>
            ) : null}
            <View style={s.fieldHalf}>
              <ClayInput label={t('opsMilkQuantityLitersLabel')} value={calcQty} onChangeText={(v) => { setCalcQty(v); cancelCalcPreview(); }} keyboardType="decimal-pad" />
            </View>
          </View>
          {activeCalcPreview ? (
            <View style={s.previewBox}>
              <Text style={s.previewText}>
                {t('opsMilkPreviewBox', {
                  rate: formatLocalizedRatePerUnit(activeCalcPreview.ratePerLiter, 'LITER', locale),
                  total: formatLocalizedCurrency(activeCalcPreview.totalAmount, locale, { decimals: 2 }),
                })}
              </Text>
              <Text style={s.rowMeta}>
                Chart v{activeCalcPreview.rateChartVersion ?? '—'} · Axes: {activeCalcPreview.axesMode || '—'}
                {activeCalcPreview.calculationRule ? ` · ${activeCalcPreview.calculationRule}` : ''}
              </Text>
            </View>
          ) : null}
          <ClayButton
            title={previewMutation.isPending ? t('opsProcessingLabel') : t('opsMilkPreviewRateBtn')}
            onPress={() => previewMutation.mutate()}
            variant="outline"
            size="md"
            disabled={isOffline || previewMutation.isPending}
          />
        </ClayCard>
      ) : null}

      {/* TAB 3: FORMULA BUILDER / EDIT DRAFT */}
      {activeTab === 'FORMULA' && (canCreate || canEdit) ? (
        <ClayCard variant="raised" style={s.sectionCard}>
          <Text style={s.sectionTitle}>
            {editingVersionId ? 'Edit Draft Formula' : 'Formula Rate Chart Draft'}
          </Text>
          <ClayInput label={t('opsRateChartNameLabel')} value={formTitle} onChangeText={setFormTitle} placeholder="Monsoon Cow Formula 2026" />
          <View style={s.chipRow}>
            {(['COW', 'BUFFALO'] as const).map((cat) => (
              <Pressable key={cat} onPress={() => setFormCategory(cat)} style={[s.pill, formCategory === cat && s.pillActive]}>
                <Text style={[s.pillText, formCategory === cat && s.pillTextActive]}>{cat}</Text>
              </Pressable>
            ))}
            {gates.dataScope.isOrganizationWide && !editingVersionId ? (
              <>
                <Pressable onPress={() => setFormCenterScope('ORG')} style={[s.pill, formCenterScope === 'ORG' && s.pillActive]}>
                  <Text style={[s.pillText, formCenterScope === 'ORG' && s.pillTextActive]}>Org-Wide</Text>
                </Pressable>
                <Pressable onPress={() => setFormCenterScope('CENTER')} style={[s.pill, formCenterScope === 'CENTER' && s.pillActive]}>
                  <Text style={[s.pillText, formCenterScope === 'CENTER' && s.pillTextActive]}>Current Center</Text>
                </Pressable>
              </>
            ) : null}
          </View>
          {renderAxesSelector(formAxes, setFormAxesMode)}
          {mcQuery.data && !validateChartAxesAgainstMeasurementConfig(formAxes, mcQuery.data).isCompatible ? (
            <View style={s.previewBox}>
              <Text style={s.hintBody}>
                Warning: {validateChartAxesAgainstMeasurementConfig(formAxes, mcQuery.data).reason}
              </Text>
            </View>
          ) : null}
          <View style={s.fieldRow}>
            <View style={s.fieldHalf}><ClayInput label={t('opsRateBaseRateLabel')} value={formBaseRate} onChangeText={setFormBaseRate} keyboardType="decimal-pad" /></View>
            <View style={s.fieldHalf}><ClayInput label="Base Fat %" value={formBaseFat} onChangeText={setFormBaseFat} keyboardType="decimal-pad" /></View>
            <View style={s.fieldHalf}><ClayInput label="Fat Factor" value={formFatFactor} onChangeText={setFormFatFactor} keyboardType="decimal-pad" /></View>
            {formAxes !== 'FAT_ONLY' ? (
              <>
                <View style={s.fieldHalf}><ClayInput label="Base SNF %" value={formBaseSnf} onChangeText={setFormBaseSnf} keyboardType="decimal-pad" /></View>
                <View style={s.fieldHalf}><ClayInput label="SNF Factor" value={formSnfFactor} onChangeText={setFormSnfFactor} keyboardType="decimal-pad" /></View>
              </>
            ) : null}
            {formAxes === 'FAT_SNF_DEGREE' ? (
              <>
                <View style={s.fieldHalf}><ClayInput label="Base CLR" value={formBaseDegree} onChangeText={setFormBaseDegree} keyboardType="decimal-pad" /></View>
                <View style={s.fieldHalf}><ClayInput label="CLR Factor" value={formDegreeFactor} onChangeText={setFormDegreeFactor} keyboardType="decimal-pad" /></View>
              </>
            ) : null}
            <View style={s.fieldHalf}><ClayInput label="Min Floor Rate" value={formMinFloor} onChangeText={setFormMinFloor} keyboardType="decimal-pad" /></View>
            <View style={s.fieldHalf}><ClayInput label="Effective Date (YYYY-MM-DD)" value={formEffectiveDate} onChangeText={setFormEffectiveDate} /></View>
          </View>
          <ClayInput label="Change Notes / Audit Rationale" value={formNotes} onChangeText={setFormNotes} placeholder="Reason for revision" />
          <ClayButton
            title={saveFormulaMutation.isPending ? t('opsProcessingLabel') : editingVersionId ? 'Update Draft' : t('opsRateCreateDraftBtn')}
            onPress={() => saveFormulaMutation.mutate()}
            variant="primary"
            size="md"
            disabled={isOffline || saveFormulaMutation.isPending}
          />
        </ClayCard>
      ) : null}

      {/* TAB 4: MANUAL MATRIX EDITOR (No auto-fill from formula) */}
      {activeTab === 'MANUAL' && (canCreate || canEdit) ? (
        <ClayCard variant="raised" style={s.sectionCard}>
          <Text style={s.sectionTitle}>Manual Matrix Editor</Text>
          <Text style={s.mutedBody}>Cells are entered manually and validated strictly. No automatic formula fill is applied.</Text>
          <ClayInput label={t('opsRateChartNameLabel')} value={matTitle} onChangeText={setMatTitle} placeholder="Manual Cow Matrix 2026" />
          <View style={s.chipRow}>
            {(['COW', 'BUFFALO'] as const).map((cat) => (
              <Pressable key={cat} onPress={() => setMatCategory(cat)} style={[s.pill, matCategory === cat && s.pillActive]}>
                <Text style={[s.pillText, matCategory === cat && s.pillTextActive]}>{cat}</Text>
              </Pressable>
            ))}
          </View>
          {renderAxesSelector(manualAxes, setMatAxesMode)}
          {mcQuery.data && !validateChartAxesAgainstMeasurementConfig(manualAxes, mcQuery.data).isCompatible ? (
            <View style={s.previewBox}>
              <Text style={s.hintBody}>
                Warning: {validateChartAxesAgainstMeasurementConfig(manualAxes, mcQuery.data).reason}
              </Text>
            </View>
          ) : null}
          <View style={s.fieldRow}>
            <View style={s.fieldHalf}><ClayInput label="Min Fat" value={matMinFat} onChangeText={setMatMinFat} keyboardType="decimal-pad" /></View>
            <View style={s.fieldHalf}><ClayInput label="Max Fat" value={matMaxFat} onChangeText={setMatMaxFat} keyboardType="decimal-pad" /></View>
            <View style={s.fieldHalf}><ClayInput label="Fat Step" value={matFatStep} onChangeText={setMatFatStep} keyboardType="decimal-pad" /></View>
            {manualAxes !== 'FAT_ONLY' ? (
              <>
                <View style={s.fieldHalf}><ClayInput label="Min SNF" value={matMinSnf} onChangeText={setMatMinSnf} keyboardType="decimal-pad" /></View>
                <View style={s.fieldHalf}><ClayInput label="Max SNF" value={matMaxSnf} onChangeText={setMatMaxSnf} keyboardType="decimal-pad" /></View>
                <View style={s.fieldHalf}><ClayInput label="SNF Step" value={matSnfStep} onChangeText={setMatSnfStep} keyboardType="decimal-pad" /></View>
              </>
            ) : null}
            {manualAxes === 'FAT_SNF_DEGREE' ? (
              <>
                <View style={s.fieldHalf}><ClayInput label="Min CLR" value={matMinDeg} onChangeText={setMatMinDeg} keyboardType="decimal-pad" /></View>
                <View style={s.fieldHalf}><ClayInput label="Max CLR" value={matMaxDeg} onChangeText={setMatMaxDeg} keyboardType="decimal-pad" /></View>
                <View style={s.fieldHalf}><ClayInput label="CLR Step" value={matDegStep} onChangeText={setMatDegStep} keyboardType="decimal-pad" /></View>
              </>
            ) : null}
          </View>
          {manualAxes === 'FAT_SNF_DEGREE' && manualDegVals.length > 0 ? (
            <View style={s.chipRow}>
              {manualDegVals.map((d) => (
                <Pressable key={d} onPress={() => setMatDegSlice(String(d))} style={[s.pill, matDegSlice === String(d) && s.pillActive]}>
                  <Text style={[s.pillText, matDegSlice === String(d) && s.pillTextActive]}>CLR {d}</Text>
                </Pressable>
              ))}
            </View>
          ) : null}
          <View style={s.previewBox}>
            <Text style={s.rowMeta}>
              Validation: {manualValidation.summary.validCount} valid · {manualValidation.summary.missingCount} missing · {manualValidation.summary.invalidCount} invalid · {manualValidation.summary.duplicateCount} duplicates
            </Text>
          </View>
          {manualValidation.rows
            .filter((r) => manualAxes !== 'FAT_SNF_DEGREE' || r.degreePercentage === matDegSlice)
            .slice(0, 40)
            .map((row) => (
              <View key={row.id} style={s.fieldRow}>
                <View style={s.fieldHalf}>
                  <Text style={s.rowMeta}>
                    F {row.fatPercentage}%
                    {manualAxes !== 'FAT_ONLY' ? ` / S ${row.snfPercentage}%` : ''}
                    {manualAxes === 'FAT_SNF_DEGREE' ? ` / C ${row.degreePercentage}` : ''}
                  </Text>
                  {row.reasons.length > 0 ? (
                    <Text style={s.hintBody}>{row.reasons.join(', ')}</Text>
                  ) : null}
                </View>
                <View style={s.fieldHalf}>
                  <ClayInput
                    value={matInputs[row.id] ?? ''}
                    onChangeText={(v) => setMatInputs((prev) => ({ ...prev, [row.id]: v }))}
                    keyboardType="decimal-pad"
                    placeholder="Rate"
                  />
                </View>
              </View>
            ))}
          <ClayInput label="Effective Date (YYYY-MM-DD)" value={matEffectiveDate} onChangeText={setMatEffectiveDate} />
          <ClayInput label="Change Notes" value={matNotes} onChangeText={setMatNotes} />
          <ClayButton
            title={saveManualMatrixMutation.isPending ? t('opsProcessingLabel') : 'Save Manual Matrix Draft'}
            onPress={() => saveManualMatrixMutation.mutate()}
            variant="primary"
            size="md"
            disabled={isOffline || saveManualMatrixMutation.isPending}
          />
        </ClayCard>
      ) : null}

      {/* TAB 5: AUTOMATIC RATE CHART BUILDER */}
      {activeTab === 'AUTO' && canCreate ? (
        <ClayCard variant="raised" style={s.sectionCard}>
          <Text style={s.sectionTitle}>Automatic Rate Chart Builder</Text>
          <ClayInput label={t('opsRateChartNameLabel')} value={autoTitle} onChangeText={setAutoTitle} placeholder="Auto Cow Chart 2026" />
          <View style={s.chipRow}>
            {(['COW', 'BUFFALO'] as const).map((cat) => (
              <Pressable key={cat} onPress={() => setAutoCategory(cat)} style={[s.pill, autoCategory === cat && s.pillActive]}>
                <Text style={[s.pillText, autoCategory === cat && s.pillTextActive]}>{cat}</Text>
              </Pressable>
            ))}
            {(['GRID', 'FORMULA'] as const).map((ot) => (
              <Pressable key={ot} onPress={() => setAutoOutputType(ot)} style={[s.pill, autoOutputType === ot && s.pillActive]}>
                <Text style={[s.pillText, autoOutputType === ot && s.pillTextActive]}>{ot}</Text>
              </Pressable>
            ))}
          </View>
          {renderAxesSelector(autoAxes, setAutoAxesMode)}
          {mcQuery.data && !validateChartAxesAgainstMeasurementConfig(autoAxes, mcQuery.data).isCompatible ? (
            <View style={s.previewBox}>
              <Text style={s.hintBody}>
                Warning: {validateChartAxesAgainstMeasurementConfig(autoAxes, mcQuery.data).reason}
              </Text>
            </View>
          ) : null}
          <View style={s.fieldRow}>
            <View style={s.fieldHalf}><ClayInput label="Base Rate" value={autoBaseRate} onChangeText={setAutoBaseRate} keyboardType="decimal-pad" /></View>
            <View style={s.fieldHalf}><ClayInput label="Base Fat %" value={autoBaseFat} onChangeText={setAutoBaseFat} keyboardType="decimal-pad" /></View>
            <View style={s.fieldHalf}><ClayInput label="Fat Factor" value={autoFatFactor} onChangeText={setAutoFatFactor} keyboardType="decimal-pad" /></View>
            <View style={s.fieldHalf}><ClayInput label="Min Floor Rate" value={autoMinFloor} onChangeText={setAutoMinFloor} keyboardType="decimal-pad" /></View>
            <View style={s.fieldHalf}><ClayInput label="Min Fat" value={autoMinFat} onChangeText={setAutoMinFat} keyboardType="decimal-pad" /></View>
            <View style={s.fieldHalf}><ClayInput label="Max Fat" value={autoMaxFat} onChangeText={setAutoMaxFat} keyboardType="decimal-pad" /></View>
            <View style={s.fieldHalf}><ClayInput label="Fat Step" value={autoFatStep} onChangeText={setAutoFatStep} keyboardType="decimal-pad" /></View>
            {autoAxes !== 'FAT_ONLY' ? (
              <>
                <View style={s.fieldHalf}><ClayInput label="Base SNF %" value={autoBaseSnf} onChangeText={setAutoBaseSnf} keyboardType="decimal-pad" /></View>
                <View style={s.fieldHalf}><ClayInput label="SNF Factor" value={autoSnfFactor} onChangeText={setAutoSnfFactor} keyboardType="decimal-pad" /></View>
                <View style={s.fieldHalf}><ClayInput label="Min SNF" value={autoMinSnf} onChangeText={setAutoMinSnf} keyboardType="decimal-pad" /></View>
                <View style={s.fieldHalf}><ClayInput label="Max SNF" value={autoMaxSnf} onChangeText={setAutoMaxSnf} keyboardType="decimal-pad" /></View>
                <View style={s.fieldHalf}><ClayInput label="SNF Step" value={autoSnfStep} onChangeText={setAutoSnfStep} keyboardType="decimal-pad" /></View>
              </>
            ) : null}
            {autoAxes === 'FAT_SNF_DEGREE' ? (
              <>
                <View style={s.fieldHalf}><ClayInput label="Base CLR" value={autoBaseDegree} onChangeText={setAutoBaseDegree} keyboardType="decimal-pad" /></View>
                <View style={s.fieldHalf}><ClayInput label="CLR Factor" value={autoDegreeFactor} onChangeText={setAutoDegreeFactor} keyboardType="decimal-pad" /></View>
                <View style={s.fieldHalf}><ClayInput label="Min CLR" value={autoMinDeg} onChangeText={setAutoMinDeg} keyboardType="decimal-pad" /></View>
                <View style={s.fieldHalf}><ClayInput label="Max CLR" value={autoMaxDeg} onChangeText={setAutoMaxDeg} keyboardType="decimal-pad" /></View>
                <View style={s.fieldHalf}><ClayInput label="CLR Step" value={autoDegStep} onChangeText={setAutoDegStep} keyboardType="decimal-pad" /></View>
              </>
            ) : null}
          </View>
          <View style={s.previewBox}>
            <Text style={s.rowMeta}>
              {autoGenerated.errors.length > 0
                ? autoGenerated.errors.join(' ')
                : `Generated ${autoGenerated.cells.length} cells using shared authoritative formula`}
            </Text>
          </View>
          {autoGenerated.cells
            .slice(autoPreviewPage * CELLS_PAGE_SIZE, (autoPreviewPage + 1) * CELLS_PAGE_SIZE)
            .map((c, idx) => (
              <View key={`auto-${idx}`} style={s.listRow}>
                <Text style={s.rowMeta}>
                  FAT {c.fatPercentage}%
                  {c.snfPercentage !== null ? ` · SNF ${c.snfPercentage}%` : ''}
                  {c.degreePercentage !== null ? ` · CLR ${c.degreePercentage}` : ''}
                </Text>
                <Text style={s.rowAmount}>
                  {formatLocalizedRatePerUnit(c.ratePerUnit, 'LITER', locale)}
                </Text>
              </View>
            ))}
          {autoGenerated.cells.length > CELLS_PAGE_SIZE ? (
            <View style={s.rowBetween}>
              <ClayButton title="Prev" size="sm" variant="outline" disabled={autoPreviewPage === 0} onPress={() => setAutoPreviewPage((p) => Math.max(0, p - 1))} />
              <Text style={s.rowMeta}>
                Page {autoPreviewPage + 1} / {Math.ceil(autoGenerated.cells.length / CELLS_PAGE_SIZE)}
              </Text>
              <ClayButton
                title="Next"
                size="sm"
                variant="outline"
                disabled={(autoPreviewPage + 1) * CELLS_PAGE_SIZE >= autoGenerated.cells.length}
                onPress={() => setAutoPreviewPage((p) => p + 1)}
              />
            </View>
          ) : null}
          <ClayInput label="Effective Date (YYYY-MM-DD)" value={autoEffectiveDate} onChangeText={setAutoEffectiveDate} />
          <ClayInput label="Change Notes" value={autoNotes} onChangeText={setAutoNotes} />
          <ClayButton
            title={saveAutoBuilderMutation.isPending ? t('opsProcessingLabel') : 'Create Draft From Auto Builder'}
            onPress={() => saveAutoBuilderMutation.mutate()}
            variant="primary"
            size="md"
            disabled={isOffline || autoGenerated.errors.length > 0 || saveAutoBuilderMutation.isPending}
          />
        </ClayCard>
      ) : null}

      {/* TAB 6: VISION OCR IMPORT (Draft only — never auto-published) */}
      {activeTab === 'OCR' && (canCreate || canEdit) ? (
        <ClayCard variant="raised" style={s.sectionCard}>
          <Text style={s.sectionTitle}>Vision OCR Rate Chart Import</Text>
          <Text style={s.mutedBody}>
            Extracts draft rate cells via backend OCR provider for human review &amp; correction. OCR drafts never auto-publish.
            Source chart category and axes (Degree = CLR Lactometer Degrees) are detected independently of global target configuration.
          </Text>
          <View style={s.previewBox}>
            <Text style={s.rowMeta}>
              Draft Bounds ({ocrCategory}): Fat {ocrBounds.fat.min}–{ocrBounds.fat.max}%
              {ocrAxesMode !== 'FAT_ONLY' ? ` · SNF ${ocrBounds.snf.min}–${ocrBounds.snf.max}%` : ''}
              {ocrAxesMode === 'FAT_SNF_DEGREE' ? ` · CLR ${ocrBounds.degree.min}–${ocrBounds.degree.max}` : ''}
            </Text>
            {ocrFileName ? <Text style={s.hintBody}>Selected File: {ocrFileName}</Text> : null}
          </View>
          <Text style={s.rowMeta}>Reviewed Draft Category</Text>
          <View style={s.chipRow}>
            {(['COW', 'BUFFALO'] as const).map((cat) => (
              <Pressable key={cat} onPress={() => setOcrCategory(cat)} style={[s.pill, ocrCategory === cat && s.pillActive]}>
                <Text style={[s.pillText, ocrCategory === cat && s.pillTextActive]}>{cat}</Text>
              </Pressable>
            ))}
          </View>
          <Text style={s.rowMeta}>Reviewed Draft Pricing Axes</Text>
          {renderAxesSelector(ocrAxesMode, setOcrReviewedAxesMode)}
          <ClayInput label={t('opsRateChartNameLabel')} value={ocrTitle} onChangeText={setOcrTitle} placeholder="OCR Imported Rate Chart" />
          <ClayInput label="Effective Date (YYYY-MM-DD)" value={ocrEffectiveDate} onChangeText={setOcrEffectiveDate} />
          {Platform.OS === 'web' ? (
            <ClayButton
              title={ocrExtractMutation.isPending ? 'Extracting...' : 'Select Image / PDF for OCR'}
              onPress={handleWebOcrFilePick}
              variant="outline"
              size="md"
              disabled={isOffline || ocrExtractMutation.isPending}
            />
          ) : (
            <View style={{ gap: 8 }}>
              <View style={s.fieldRow}>
                <View style={s.fieldHalf}>
                  <ClayButton
                    title={ocrExtractMutation.isPending ? 'Extracting...' : 'Pick Image'}
                    onPress={() => handleOcrImagePick('GALLERY')}
                    variant="primary"
                    size="sm"
                    disabled={isOffline || ocrExtractMutation.isPending}
                  />
                </View>
                <View style={s.fieldHalf}>
                  <ClayButton
                    title="Take Photo"
                    onPress={() => handleOcrImagePick('CAMERA')}
                    variant="secondary"
                    size="sm"
                    disabled={isOffline || ocrExtractMutation.isPending}
                  />
                </View>
              </View>
              <ClayButton
                title="Pick PDF / Image File"
                onPress={handleOcrDocumentPick}
                variant="outline"
                size="sm"
                disabled={isOffline || ocrExtractMutation.isPending}
              />
            </View>
          )}
          {ocrMeta ? (
            <View style={s.previewBox}>
              <Text style={s.rowMeta}>
                Provider: {ocrMeta.provider} ({ocrMeta.modelId}) · Draft Axes: {ocrAxesMode}
                {ocrMeta.sourceDocumentTitle ? ` · Title: "${ocrMeta.sourceDocumentTitle}"` : ''}
              </Text>
              <Text style={s.hintBody}>
                Detected Source Category: {ocrMeta.detectedMilkCategory || 'Unknown (confirm manually)'} · Detected Source Axes:{' '}
                {ocrMeta.detectedAxesMode || ocrMeta.axesMode} (Degree = CLR Lactometer Degrees)
              </Text>
              {mcQuery.data && !validateChartAxesAgainstMeasurementConfig(ocrAxesMode, mcQuery.data).isCompatible ? (
                <Text style={s.hintBody}>
                  Capture Config Notice: {validateChartAxesAgainstMeasurementConfig(ocrAxesMode, mcQuery.data).reason}
                </Text>
              ) : null}
              <Text style={s.rowMeta}>
                Valid: {ocrValidation.summary.validCount} · Uncertain: {ocrValidation.summary.uncertainCount} · Missing: {ocrValidation.summary.missingCount} · Invalid: {ocrValidation.summary.invalidCount} · Duplicates: {ocrValidation.summary.duplicateCount}
              </Text>
              {ocrMeta.detectedMilkCategory && ocrMeta.detectedMilkCategory !== ocrCategory ? (
                <View style={{ marginTop: 4, gap: 4 }}>
                  <Text style={s.hintBody}>
                    Detected document category is {ocrMeta.detectedMilkCategory}, while draft category is {ocrCategory}.
                  </Text>
                  <ClayButton
                    title={`Use Detected Category (${ocrMeta.detectedMilkCategory})`}
                    size="sm"
                    variant="outline"
                    onPress={() => setOcrCategory(ocrMeta.detectedMilkCategory!)}
                  />
                </View>
              ) : null}
              {ocrMeta.detectedAxesMode && ocrMeta.detectedAxesMode !== ocrAxesMode ? (
                <View style={{ marginTop: 4, gap: 4 }}>
                  <Text style={s.hintBody}>
                    Detected source axes is {ocrMeta.detectedAxesMode}, while reviewed draft axes is {ocrAxesMode}.
                  </Text>
                  <ClayButton
                    title={`Use Detected Axes (${ocrMeta.detectedAxesMode})`}
                    size="sm"
                    variant="outline"
                    onPress={() => setOcrReviewedAxesMode(ocrMeta.detectedAxesMode!)}
                  />
                </View>
              ) : null}
              {ocrCategory === 'COW' && ocrRows.some((r) => Number(r.fatPercentage) > 8.5) ? (
                <View style={{ marginTop: 4, gap: 4 }}>
                  <Text style={s.hintBody}>
                    Some rows have Fat &gt; 8.5%. If this chart is for Buffalo milk, switch category:
                  </Text>
                  <ClayButton
                    title="Switch Category to Buffalo"
                    size="sm"
                    variant="outline"
                    onPress={() => setOcrCategory('BUFFALO')}
                  />
                </View>
              ) : null}
              {ocrMeta.warnings.map((w, i) => (
                <Text key={`w-${i}`} style={s.hintBody}>Warning: {w}</Text>
              ))}
            </View>
          ) : null}
          {ocrValidation.rows
            .slice(ocrPage * CELLS_PAGE_SIZE, (ocrPage + 1) * CELLS_PAGE_SIZE)
            .map((row) => (
              <View key={row.id} style={[s.listRow, { flexDirection: 'column', alignItems: 'stretch', gap: 6 }]}>
                <View style={s.rowBetween}>
                  <Text style={s.rowMeta}>
                    Status: {row.status}
                  </Text>
                  <ClayButton
                    title="Remove"
                    size="sm"
                    variant="outline"
                    onPress={() => setOcrRows((prev) => prev.filter((r) => r.id !== row.id))}
                  />
                </View>
                <View style={s.fieldRow}>
                  <View style={s.fieldHalf}>
                    <ClayInput
                      label="Fat %"
                      value={row.fatPercentage}
                      onChangeText={(val) =>
                        setOcrRows((prev) =>
                          prev.map((r) => (r.id === row.id ? { ...r, fatPercentage: val } : r))
                        )
                      }
                      keyboardType="decimal-pad"
                      placeholder="Fat"
                    />
                  </View>
                  {ocrAxesMode !== 'FAT_ONLY' ? (
                    <View style={s.fieldHalf}>
                      <ClayInput
                        label="SNF %"
                        value={row.snfPercentage}
                        onChangeText={(val) =>
                          setOcrRows((prev) =>
                            prev.map((r) => (r.id === row.id ? { ...r, snfPercentage: val } : r))
                          )
                        }
                        keyboardType="decimal-pad"
                        placeholder="SNF"
                      />
                    </View>
                  ) : null}
                  {ocrAxesMode === 'FAT_SNF_DEGREE' ? (
                    <View style={s.fieldHalf}>
                      <ClayInput
                        label="Degree (CLR)"
                        value={row.degreePercentage}
                        onChangeText={(val) =>
                          setOcrRows((prev) =>
                            prev.map((r) => (r.id === row.id ? { ...r, degreePercentage: val } : r))
                          )
                        }
                        keyboardType="decimal-pad"
                        placeholder="CLR"
                      />
                    </View>
                  ) : null}
                  <View style={s.fieldHalf}>
                    <ClayInput
                      label="Rate ₹/L"
                      value={row.ratePerUnit}
                      onChangeText={(val) =>
                        setOcrRows((prev) =>
                          prev.map((r) => (r.id === row.id ? { ...r, ratePerUnit: val } : r))
                        )
                      }
                      keyboardType="decimal-pad"
                      placeholder="Rate"
                    />
                  </View>
                </View>
                {row.reasons.length > 0 ? <Text style={s.hintBody}>{row.reasons.join(', ')}</Text> : null}
              </View>
            ))}
          {ocrValidation.rows.length > 0 ? (
            <>
              {ocrValidation.rows.length > CELLS_PAGE_SIZE ? (
                <View style={s.rowBetween}>
                  <ClayButton title="Prev" size="sm" variant="outline" disabled={ocrPage === 0} onPress={() => setOcrPage((p) => Math.max(0, p - 1))} />
                  <Text style={s.rowMeta}>
                    Page {ocrPage + 1} / {Math.ceil(ocrValidation.rows.length / CELLS_PAGE_SIZE)}
                  </Text>
                  <ClayButton
                    title="Next"
                    size="sm"
                    variant="outline"
                    disabled={(ocrPage + 1) * CELLS_PAGE_SIZE >= ocrValidation.rows.length}
                    onPress={() => setOcrPage((p) => p + 1)}
                  />
                </View>
              ) : null}
              <ClayButton
                title={saveOcrDraftMutation.isPending ? t('opsProcessingLabel') : 'Save OCR Cells as DRAFT'}
                onPress={() => saveOcrDraftMutation.mutate()}
                variant="primary"
                size="md"
                disabled={isOffline || saveOcrDraftMutation.isPending}
              />
            </>
          ) : null}
        </ClayCard>
      ) : null}

      <OperationConfirmModal
        visible={Boolean(confirmAction)}
        title={
          confirmAction?.type === 'APPROVE'
            ? t('opsRateApproveBtn')
            : confirmAction?.type === 'DEACTIVATE'
            ? 'Deactivate Center Override'
            : t('opsRateActivateBtn')
        }
        message={confirmAction?.label || ''}
        confirmLabel={t('opsConfirmBtn')}
        confirmVariant={confirmAction?.type === 'DEACTIVATE' ? 'danger' : 'primary'}
        loading={confirmGovernanceMutation.isPending}
        onCancel={() => setConfirmAction(null)}
        onConfirm={() => confirmGovernanceMutation.mutate()}
      />
    </>
  );
};
