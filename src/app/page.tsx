"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FocusEvent,
} from "react";

import PullToRefresh from "react-simple-pull-to-refresh";
import { Wallet } from "lucide-react";
import LoadState from "@/components/ui/LoadState";
import { Button } from "@/components/ui/Button";
import useSessionState from "@/hooks/useSessionState";
import useUnsavedChanges, { confirmPanelClose } from "@/hooks/useUnsavedChanges";
import { formatCurrencyAmount } from "@/utils/currency";

import { useToast } from "@/contexts/ToastContext";
import {
  cn,
  toneStyles,
} from "@/components/ui/styles";
import AssetDetailsModal from "../components/AssetDetailsModal";
import { useAppTools } from "@/components/AppShell";
import CategoryPanel from "../components/CategoryPanel";
import DashboardAnalyticsSection from "../components/DashboardAnalyticsSection";
import DashboardSummarySection from "../components/DashboardSummarySection";
import ExportModal from "../components/ExportModal";
import ExpensePanel from "../components/ExpensePanel";
import ExpenseReminderPanel from "../components/ExpenseReminderPanel";
import ReceiptTemplatesPanel from "../components/ReceiptTemplatesPanel";
import ExpenseRecordsPanel from "../components/ExpenseRecordsPanel";
import IncomePanel from "../components/IncomePanel";
import MetricCard from "../components/MetricCard";
import QuickActionSheet from "../components/QuickActionSheet";
import ReminderLogsPanel from "../components/ReminderLogsPanel";
import RecurringExpensePanel from "../components/RecurringExpensePanel";
import PaymentPlanPanel from "../components/PaymentPlanPanel";
import usePaymentPlans from "../hooks/usePaymentPlans";
import CategoryExpenseSheet from "../components/features/analytics/CategoryExpenseSheet";
import useAIExport from "../hooks/useAIExport";
import useAnalytics from "../hooks/useAnalytics";
import useAssets from "../hooks/useAssets";
import useCategories from "../hooks/useCategories";
import useCategoryBreakdown from "../hooks/useCategoryBreakdown";
import useDashboardHistory from "../hooks/useDashboardHistory";
import useExpenseReminder from "../hooks/useExpenseReminder";
import useExpenses from "../hooks/useExpenses";
import useIncome from "../hooks/useIncome";
import useMonthOptions from "../hooks/useMonthOptions";
import useMonthlySeries from "../hooks/useMonthlySeries";
import useRecurringExpenses from "../hooks/useRecurringExpenses";
import useSavedNotes from "../hooks/useSavedNotes";
import useThemePreference from "../hooks/useThemePreference";
import type { Currency } from "../types/currency";
import type { Expense } from "../types/expense";
import type { Income } from "../types/income";
import {
  getStoredCurrency,
  normalizeCurrency,
} from "../utils/currency";

const fullAIExportOptions = {
  includeAssets:true,
  includeIncomes:true,
  includeExpenses:true,
  includeMonthlySummary:true,
  includeCategories:true,
  includeAIPrompt:true,
};

export default function Home() {

  const toast = useToast();

  const {
    currentMonth,
    months,
  } = useMonthOptions();

  const [selectedMonth, setSelectedMonth] =
    useState(currentMonth);
  const [includePlanned, setIncludePlanned] = useState(false);

  const [activeCurrency, setActiveCurrency] =
    useState<Currency>(() => getStoredCurrency());

  const {
    allExpenses,
    allIncomes,
    fetchDashboardHistory,
    error: historyError,
    loading: historyLoading,
  } = useDashboardHistory(activeCurrency);

  const { activeTool, setActiveTool } = useAppTools();

  const {
    theme,
  } = useThemePreference();

  const [showAssetModal, setShowAssetModal] = useState(false);
  const [showBalance, setShowBalance] = useState(false);
  const [editReturn, setEditReturn] = useState<"records" | "drilldown" | null>(null);
  const [, setUpdatedExpense] = useSessionState("records:updated", 0);
  const [, setUpdatedIncome] = useSessionState("income:updated", 0);
  useEffect(() => {
    const close = () => setActiveTool(null);
    window.addEventListener("expense:close-saved", close);
    return () => window.removeEventListener("expense:close-saved", close);
  }, [setActiveTool]);

  function handlePopupFocus(
    event: FocusEvent<HTMLDivElement>
  ) {
    if (!(event.target instanceof HTMLElement)) {
      return;
    }

    const target = event.target;

    const tagName = target.tagName;
    if (
      tagName === "INPUT" ||
      tagName === "TEXTAREA" ||
      tagName === "SELECT"
    ) {
      setTimeout(() => {
        target.scrollIntoView({
          behavior: "smooth",
          block: "center",
          inline: "nearest",
        });
      }, 150);
    }
  }

  const [showExpenseForm, setShowExpenseForm] =
    useState(true);

  const [showIncomeForm, setShowIncomeForm] =
    useState(true);

  const [showIncomeList, setShowIncomeList] =
    useState(true);

  const [showCategories] =
    useState(true);

  const {
    expenses,

    amount,
    setAmount,

    note,
    setNote,

    expenseDate,
    setExpenseDate,

    selectedCategory,
    setSelectedCategory,

    selectedAssetId,
    setSelectedAssetId,

    editingId,
    setEditingId,

    loading,
    error,
    readError: expenseReadError,
    reading: expenseReading,
    editingCurrency,

    fetchExpenses,
    saveExpense,
    deleteExpense,
    startEdit,
    resetExpenseForm,
  } = useExpenses(
    selectedMonth,
    activeCurrency
  );

  const {
    incomes,

    incomeAmount,
    setIncomeAmount,

    incomeNote,
    setIncomeNote,
    incomeAssetId, setIncomeAssetId,

    incomeEditingId,
    incomeDate, setIncomeDate, incomeLoading, incomeError, incomeEditingCurrency,
    reading: incomeReading, readError: incomeReadError, resetIncomeForm,

    fetchIncome,
    addIncome,
    deleteIncome,
    startEditIncome,
  } = useIncome(
    selectedMonth,
    activeCurrency
  );

  const {
    categories,

    newCategory,
    setNewCategory,

    selectedType,
    setSelectedType,

    editingCategoryId,
    categoryLoading, categoryError,

    fetchCategories,
    addCategory,
    deleteCategory,
    editCategory,
  } = useCategories();

  const {
    savedNotes,
    addSavedNote,
    updateSavedNote,
    deleteSavedNote,
  } = useSavedNotes();

  const {
    recurringExpenses,

    recurringName,
    setRecurringName,

    recurringAmount,
    setRecurringAmount,

    recurringDescription,
    setRecurringDescription,

    recurringCategory,
    setRecurringCategory,

    recurringAssetId,
    setRecurringAssetId,

    recurringRepeatDay,
    setRecurringRepeatDay,

    recurringIsActive,
    setRecurringIsActive,
    recurringRepeatCount,
    setRecurringRepeatCount,

    recurringCurrency,
    setRecurringCurrency,

    recurringEditingId,
    setRecurringEditingId,

    recurringLoading,
    recurringError,
    generatedRecurringCount,

    fetchRecurringExpenses,
    saveRecurringExpense,
    deleteRecurringExpense,
    startEditRecurringExpense,
    resetRecurringExpenseForm,
    generateDueRecurringExpenses,
  } = useRecurringExpenses(
    currentMonth,
    activeCurrency
  );

  const {
    loading:exportLoading,
    copied:exportCopied,
    error:exportError,
    generateExport,
    copyToClipboard,
    payload:exportPayload,
    showModal:showExportModalFromHook,
    setShowModal:setShowExportModalFromHook,
  } = useAIExport();

  const assets = useAssets(selectedMonth);
  const { fetchAssets } = assets;
  useUnsavedChanges(activeTool === "expense" ? !!(amount || note || selectedAssetId || editingId) : activeTool === "income" ? !!(incomeAmount || incomeNote || incomeEditingId) : false, activeTool === "expense" ? loading : activeTool === "income" ? incomeLoading : false);

  const refreshPaymentTransactions = useCallback(async () => {
    await Promise.all([fetchExpenses(), fetchDashboardHistory()]);
  }, [fetchExpenses, fetchDashboardHistory]);
  const payments = usePaymentPlans(refreshPaymentTransactions);

  const plannedExpenses = useMemo(() => {
    if (!includePlanned || selectedMonth <= currentMonth) return [];
    const result = [];
    for (const plan of payments.plans) {
      if (normalizeCurrency(plan.currency) !== activeCurrency) continue;
      for (const item of plan.payment_installments) {
        if (item.status === "scheduled" && item.due_date.startsWith(selectedMonth)) {
          result.push({ id: -item.id, amount: Number(item.amount), currency: activeCurrency, note: `${plan.name} - Payment ${item.sequence}`, expense_date: item.due_date, category_id: plan.category_id, asset_id: plan.asset_id ?? null, payment_installment_id: item.id });
        }
      }
    }
    for (const item of recurringExpenses) {
      if (!item.is_active || normalizeCurrency(item.currency) !== activeCurrency) continue;
      const day = Math.min(item.repeat_day, new Date(Number(selectedMonth.slice(0, 4)), Number(selectedMonth.slice(5, 7)), 0).getDate());
      result.push({ id: -1000000 - item.id, amount: Number(item.amount), currency: activeCurrency, note: item.name, expense_date: `${selectedMonth}-${String(day).padStart(2, "0")}`, category_id: item.category_id, asset_id: item.asset_id ?? null, recurring_expense_id: item.id });
    }
    return result;
  }, [activeCurrency, currentMonth, includePlanned, payments.plans, recurringExpenses, selectedMonth]);

  const displayExpenses = useMemo(() => [...expenses, ...plannedExpenses], [expenses, plannedExpenses]);
  const drilldownExpenses = useMemo(() => [...allExpenses, ...plannedExpenses], [allExpenses, plannedExpenses]);
  const { analytics, totalSpending, totalIncome, spendingPercent } = useAnalytics(displayExpenses, incomes, activeCurrency);

  const expenseHistoryDraft = useMemo(() => {
    const noteCounts = new Map<string, number>();
    const categoryCounts = new Map<string, number>();
    const validCategoryIds = new Set(categories.map((category) => String(category.id)));

    for (const expense of allExpenses) {
      if (normalizeCurrency(expense.currency) !== activeCurrency) continue;

      const trimmedNote = expense.note.trim();
      if (trimmedNote) noteCounts.set(trimmedNote, (noteCounts.get(trimmedNote) || 0) + 1);

      const categoryId = String(expense.category_id);
      if (validCategoryIds.has(categoryId)) {
        categoryCounts.set(categoryId, (categoryCounts.get(categoryId) || 0) + 1);
      }
    }

    const mostUsed = (counts: Map<string, number>) =>
      [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] || "";

    return {
      note: mostUsed(noteCounts),
      category: mostUsed(categoryCounts),
    };
  }, [activeCurrency, allExpenses, categories]);

  const expenseDraftAutofillKey = useRef("");
  useEffect(() => {
    if (activeTool !== "expense" || editingId) {
      expenseDraftAutofillKey.current = "";
      return;
    }

    const key = `${activeCurrency}:${expenseHistoryDraft.note}:${expenseHistoryDraft.category}`;
    if (expenseDraftAutofillKey.current === key) return;
    expenseDraftAutofillKey.current = key;

    if (!note.trim() && expenseHistoryDraft.note) setNote(expenseHistoryDraft.note);
    if (!selectedCategory && expenseHistoryDraft.category) setSelectedCategory(expenseHistoryDraft.category);
  }, [
    activeCurrency,
    activeTool,
    editingId,
    expenseHistoryDraft,
    note,
    selectedCategory,
    setNote,
    setSelectedCategory,
  ]);

  const activeCurrencyAssets = useMemo(
    () => (assets.assets || []).filter((asset) => normalizeCurrency(asset.currency) === activeCurrency),
    [assets.assets, activeCurrency]
  );

  const activeCurrencyAssetTotal = useMemo(
    () => activeCurrencyAssets.filter((asset) => asset.include_in_total !== false).reduce((sum, asset) => sum + Number(asset.current_value || 0), 0),
    [activeCurrencyAssets]
  );

  const balance =
    totalIncome - totalSpending;

  const balancePercent = totalIncome > 0
    ? ((balance / totalIncome) * 100).toFixed(1)
    : "0.0";

  const categoryBreakdown = useCategoryBreakdown(
    expenses,
    categories,
    activeCurrency
  );

  const monthlySeries = useMonthlySeries(
    allExpenses,
    allIncomes
  );

  function handleCurrencyChange(value: string) {
    const nextCurrency: Currency =
      value === "SGD"
        ? "SGD"
        : "MYR";

    setActiveCurrency(nextCurrency);
    window.localStorage.setItem("expense-tracker-currency", nextCurrency);
  }

  const [showExpenseDrilldown, setShowExpenseDrilldown] = useState(false);
  const [drilldownMonth, setDrilldownMonth] = useState<string | null>(null);
  const [drilldownCategoryKey, setDrilldownCategoryKey] = useState<string | null>(null);
  const [drilldownCategoryName, setDrilldownCategoryName] = useState<string | null>(null);
  const [drilldownTypeName, setDrilldownTypeName] = useState<string | null>(null);

  const showExportModal = showExportModalFromHook;
  const setShowExportModal = setShowExportModalFromHook;

  const refreshAll = useCallback(async () => {
    await generateDueRecurringExpenses();

    await Promise.all([
      fetchAssets(),
      fetchExpenses(),
      fetchIncome(),
      fetchCategories(),
      fetchRecurringExpenses(),
    ]);

    await fetchDashboardHistory();
  }, [
    fetchAssets,
    fetchCategories,
    fetchDashboardHistory,
    fetchExpenses,
    fetchIncome,
    fetchRecurringExpenses,
    generateDueRecurringExpenses,
  ]);

  useEffect(() => {
    void refreshAll();
  }, [refreshAll]);



  useEffect(() => {
    const interval = setInterval(
      async () => {
        const createdCount = await generateDueRecurringExpenses();
        if (createdCount > 0) {
          await fetchExpenses();
        }
      },
      60 * 60 * 1000
    );

    return () => clearInterval(interval);
  }, [fetchExpenses, generateDueRecurringExpenses]);

  async function handleSaveExpense() {
    const noteToSave = note;
    const editingExpenseId = editingId;

    const result =
      await saveExpense();

    if (result.success) {
      if (editingExpenseId) {
        setUpdatedExpense(editingExpenseId);
        setActiveTool(editReturn === "records" ? "records" : null);
        if (editReturn === "drilldown") setShowExpenseDrilldown(true);
      }
      try { addSavedNote(noteToSave); }
      catch { toast.showToast("Expense saved. The note shortcut could not be synced.", "warning"); }
      await fetchDashboardHistory();
      if (!editingExpenseId) {
        if (expenseHistoryDraft.note) setNote(expenseHistoryDraft.note);
        if (!selectedCategory && expenseHistoryDraft.category) setSelectedCategory(expenseHistoryDraft.category);
      }
      toast.showToast(result.message || "Expense saved successfully", "success");
    } else {
      toast.showToast(result.error || "Failed to save expense", "error");
    }

    return result.success;
  }

  async function handleSaveRecurringExpense() {
    const result =
      await saveRecurringExpense();

    if (result.success) {
      await generateDueRecurringExpenses();
      await fetchExpenses();
      toast.showToast(result.message || "Recurring expense saved successfully", "success");
    } else {
      toast.showToast(result.error || "Failed to save recurring expense", "error");
    }

    return result.success;
  }

  async function handleDeleteRecurringExpense(id: number) {
    const result = await deleteRecurringExpense(id);
    if (result.success) {
      toast.showToast(result.message || "Recurring expense deleted successfully", "success");
    } else {
      toast.showToast(result.error || "Failed to delete recurring expense", "error");
    }
    return result.success;
  }

  async function handleDeleteExpense(id: number) {
    const result = await deleteExpense(id);
    if (result.success) {
      await fetchDashboardHistory();
      toast.showToast(result.message || "Expense deleted successfully", "success");
    } else {
      toast.showToast(result.error || "Failed to delete expense", "error");
    }
    return result.success;
  }

  async function handleDeleteIncome(id: number) {
    const result = await deleteIncome(id);
    if (result.success) {
      await fetchDashboardHistory();
      toast.showToast(result.message || "Income deleted successfully", "success");
    } else {
      toast.showToast(result.error || "Failed to delete income", "error");
    }
  }

  async function handleAddIncome() {
    const result = await addIncome();
    if (result.success) {
      if (incomeEditingId) setUpdatedIncome(incomeEditingId);
      setShowIncomeForm(false);
      await fetchDashboardHistory();
      toast.showToast(result.message || "Income added successfully", "success");
    } else {
      toast.showToast(result.error || "Failed to add income", "error");
    }
    return result.success;
  }

  async function handleAddCategory() {
    const result = await addCategory();
    if (result.success) {
      toast.showToast(result.message || "Category added successfully", "success");
    } else {
      toast.showToast(result.error || "Failed to add category", "error");
    }
    return result.success;
  }

  async function handleDeleteCategory(id: number) {
    const result = await deleteCategory(id);
    if (result.success) {
      toast.showToast(result.message || "Category deleted successfully", "success");
    } else {
      toast.showToast(result.error || "Failed to delete category", "error");
    }
  }

  async function handleCopyAIExport() {
    const exportPayload =
      await generateExport(
        "all",
        fullAIExportOptions
      );

    if (!exportPayload) {
      toast.showToast("AI export failed. Check your connection and try again.", "error");
      return false;
    }

    const copied = await copyToClipboard(
      exportPayload
    );

    if (copied) {
      toast.showToast("Export text copied to clipboard.", "success");
    } else {
      toast.showToast("Copy failed. Use the modal to copy manually.", "warning");
    }
    return copied;
  }

  function openExpenseFromReminder() {
    if (!confirmPanelClose()) return;
    setEditingId(null);
    setShowExpenseForm(true);
    setActiveTool("expense");
  }

  const expenseReminder = useExpenseReminder({
    expenses: allExpenses,
    loading: historyLoading,
    readError: historyError,
    onAddExpense: openExpenseFromReminder,
    toast,
  });

  function openIncomeCrud() {
    if (!confirmPanelClose()) return;
    setShowBalance(false);
    setShowIncomeList(true);
    setShowIncomeForm(false);
    setActiveTool("income");
  }

  function openScopedRecords() {
    if (!confirmPanelClose()) return;
    setDrilldownCategoryKey(null);
    setDrilldownCategoryName(null);
    setDrilldownTypeName(null);
    setDrilldownMonth(selectedMonth);
    setShowBalance(false);
    setShowExpenseDrilldown(true);
  }

  function closeExpenseDrilldown() {
    setShowExpenseDrilldown(false);
    setDrilldownMonth(null);
    setDrilldownCategoryKey(null);
    setDrilldownCategoryName(null);
    setDrilldownTypeName(null);
  }

  function handleStartEdit(
    expense: Expense
  ) {
    setEditReturn(activeTool === "records" ? "records" : showExpenseDrilldown ? "drilldown" : null);
    setShowExpenseDrilldown(false);
    startEdit(expense);
    setShowExpenseForm(true);
    setActiveTool("expense");
  }

  function handleStartEditIncome(
    income: Income
  ) {
    startEditIncome(income);
    setShowIncomeForm(true);
  }

  const sheetTitle =
    activeTool === "expense"
      ? editingId
        ? "Edit Expense"
        : "Add Expense"
      : activeTool === "recurring"
      ? recurringEditingId
        ? "Edit Recurring"
        : "Recurring Expenses"
      : activeTool === "income"
      ? incomeEditingId
        ? "Edit Income"
        : "Income CRUD"
      : activeTool === "payLater"
      ? "Pay Later"
      : activeTool === "instalment"
      ? "Instalment"
      : activeTool === "categories"
      ? "Category CRUD"
      : activeTool === "reminders"
      ? "Reminders"
      : activeTool === "reminderLogs"
      ? "Reminder Logs"
      : activeTool === "apiInfo"
      ? "API Info"
      : "Expense Records";

  const sheetWidthClass =
    activeTool === "records"
      ? "lg:w-[720px]"
      : "lg:w-[430px]";

  return (

    <>
    <PullToRefresh
      onRefresh={refreshAll}
    >

      <div
        className={cn(
          "expense-app min-h-screen app-background text-white",
          theme === "light" && "light-theme"
        )}
      >

        <main
          className="
            min-h-screen
            px-4
            pt-20
            pb-40
            sm:px-6
            sm:pt-20
            md:px-8
            lg:pb-28
          "
        >

          <div
            className="
              w-full
              max-w-5xl
              mx-auto
              flex
              flex-col
              gap-4
            "
          >

            <DashboardSummarySection
              activeCurrency={activeCurrency}
              assetCount={activeCurrencyAssets.length}
              assetTotal={activeCurrencyAssetTotal}
              loading={assets.loading && activeCurrencyAssets.length === 0}
              error={!!assets.error}
              currentMonth={currentMonth}
              months={months}
              onAssetClick={() => { if (!confirmPanelClose()) return; setActiveTool(null); setShowBalance(false); setShowAssetModal(true); }}
              onCurrencyChange={handleCurrencyChange}
              onMonthChange={setSelectedMonth}
              selectedMonth={selectedMonth}
              includePlanned={includePlanned}
              onIncludePlannedChange={setIncludePlanned}
            />

            <LoadState error={expenseReadError || incomeReadError || assets.error} retry={() => void refreshAll()} />
            {error && (

              <div
                className={cn(
                  "rounded-2xl border p-4 text-sm text-red-200",
                  toneStyles.danger.subtleSurface
                )}
              >
                {error}
              </div>

            )}

            <div className="flex flex-col gap-4">
              <MetricCard
                variant="success"
                tone="success"
                icon={Wallet}
                label="Monthly Income"
                amount={totalIncome}
                loading={incomeReading && incomes.length === 0}
                error={!!incomeReadError}
                currency={activeCurrency}
                onAmountClick={openIncomeCrud}
              />

              <MetricCard
                variant="danger"
                tone="danger"
                label="Total Spending"
                amount={totalSpending}
                loading={expenseReading && expenses.length === 0}
                error={!!expenseReadError}
                currency={activeCurrency}
                helper={`${spendingPercent}% of income`}
                onAmountClick={openScopedRecords}
              />

              <MetricCard
                variant="balance"
                tone="balance"
                label="Balance"
                amount={balance}
                loading={(expenseReading && expenses.length === 0) || (incomeReading && incomes.length === 0)}
                error={!!expenseReadError || !!incomeReadError}
                onAmountClick={() => { if (!confirmPanelClose()) return; setActiveTool(null); setShowBalance(true); }}
                currency={activeCurrency}
                helper={`${balancePercent}% of income`}
              />
            </div>

            <LoadState loading={historyLoading} error={historyError} retry={() => void fetchDashboardHistory()} />
            {!historyLoading && !historyError && !expenseReadError && !incomeReadError && !expenseReading && !incomeReading && <DashboardAnalyticsSection
              analytics={analytics}
              breakdown={categoryBreakdown}
              currency={activeCurrency}
              exportCopied={exportCopied}
              exportError={exportError}
              exportLoading={exportLoading}
              loading={loading}
              monthlySeries={monthlySeries}
              onCopyAIExport={handleCopyAIExport}
              onSelectCategory={(item) => {
                setDrilldownCategoryKey(`${item.categoryId ?? "uncategorized"}:${item.categoryName}`);
                setDrilldownCategoryName(item.categoryName);
                setDrilldownTypeName((item.expenses[0]?.categories || categories.find(category => category.id === item.categoryId))?.types?.name || "Uncategorized");
                setDrilldownMonth(selectedMonth);
                setShowExpenseDrilldown(true);
              }}
              onSelectMonthExpense={(monthKey) => {
                setDrilldownCategoryKey(null);
                setDrilldownCategoryName(null);
                setDrilldownTypeName(null);
                setDrilldownMonth(monthKey);
                setShowExpenseDrilldown(true);
              }}
              onSelectMonthIncome={(monthKey) => { setSelectedMonth(monthKey); openIncomeCrud(); }}
              onSelectMonthBalance={(monthKey) => { setSelectedMonth(monthKey); if (!confirmPanelClose()) return; setActiveTool(null); setShowBalance(true); }}
              totalIncome={totalIncome}
            />}

          </div>

        </main>

        {activeTool && (
          <QuickActionSheet
            title={`${sheetTitle}${activeTool === "income" ? ` - ${selectedMonth} ${activeCurrency}` : ""}`}
            widthClass={sheetWidthClass}
            onClose={() => {
              if (activeTool === "expense" && editingId) {
                setEditingId(null); resetExpenseForm();
                setActiveTool(editReturn === "records" ? "records" : null);
                if (editReturn === "drilldown") setShowExpenseDrilldown(true);
              } else {
                if (activeTool === "income" && incomeEditingId) resetIncomeForm();
                setActiveTool(null);
              }
            }}
            onFocusCapture={handlePopupFocus}
          >
            {activeTool === "expense" && (
              <>
                  <p className="mb-3 text-sm text-zinc-400">{editingCurrency || activeCurrency} · {assets.assets.find(a => a.is_main && normalizeCurrency(a.currency) === (editingCurrency || activeCurrency))?.name || "No main account selected"}</p>
                  <LoadState error={error} />
                  <LoadState error={categoryError} retry={fetchCategories} />
                  <ExpensePanel
                    showExpenseForm={showExpenseForm}
                    setShowExpenseForm={setShowExpenseForm}
                    showToggle={false}
                    amount={amount}
                    setAmount={setAmount}
                    note={note}
                    setNote={setNote}
                    expenseDate={expenseDate}
                    setExpenseDate={setExpenseDate}
                    selectedCategory={selectedCategory}
                    setSelectedCategory={setSelectedCategory}
                    selectedAssetId={selectedAssetId}
                    setSelectedAssetId={setSelectedAssetId}
                    assets={activeCurrencyAssets}
                    categories={categories}
                    editingId={editingId}
                    currency={editingCurrency || activeCurrency}
                    loading={loading || categoryLoading}
                    saveExpense={handleSaveExpense}
                    resetExpenseForm={resetExpenseForm}
                    setEditingId={setEditingId}
                    savedNotes={savedNotes}
                    addSavedNote={addSavedNote}
                    updateSavedNote={updateSavedNote}
                    deleteSavedNote={deleteSavedNote}
                  />
              </>
            )}

            {(activeTool === "payLater" || activeTool === "instalment") && (
              <PaymentPlanPanel
                key={`${activeCurrency}:${activeTool}`}
                plans={payments.plans}
                names={payments.names}
                categories={categories}
                currency={activeCurrency}
                mainBalance={activeCurrencyAssets.find(asset => asset.is_main)?.current_value == null ? null : Number(activeCurrencyAssets.find(asset => asset.is_main)?.current_value)}
                error={payments.error}
                loading={payments.loading}
                refresh={payments.refresh}
                mode={activeTool === "payLater" ? "later" : "installment"}
                assets={activeCurrencyAssets}
              />
            )}

            {activeTool === "recurring" && (
                  <RecurringExpensePanel
                    recurringExpenses={recurringExpenses}
                    recurringName={recurringName}
                    setRecurringName={setRecurringName}
                    recurringAmount={recurringAmount}
                    setRecurringAmount={setRecurringAmount}
                    recurringDescription={recurringDescription}
                    setRecurringDescription={setRecurringDescription}
                    recurringCategory={recurringCategory}
                    setRecurringCategory={setRecurringCategory}
                    recurringAssetId={recurringAssetId}
                    setRecurringAssetId={setRecurringAssetId}
                    recurringRepeatDay={recurringRepeatDay}
                    setRecurringRepeatDay={setRecurringRepeatDay}
                    recurringIsActive={recurringIsActive}
                    setRecurringIsActive={setRecurringIsActive}
                    recurringRepeatCount={recurringRepeatCount}
                    setRecurringRepeatCount={setRecurringRepeatCount}
                    recurringCurrency={recurringCurrency}
                    setRecurringCurrency={setRecurringCurrency}
                    recurringEditingId={recurringEditingId}
                    setRecurringEditingId={setRecurringEditingId}
                    recurringLoading={recurringLoading}
                    recurringError={recurringError}
                    generatedRecurringCount={generatedRecurringCount}
                    categories={categories}
                    assets={activeCurrencyAssets}
                    refreshRecurringExpenses={fetchRecurringExpenses}
                    saveRecurringExpense={handleSaveRecurringExpense}
                    deleteRecurringExpense={handleDeleteRecurringExpense}
                    startEditRecurringExpense={startEditRecurringExpense}
                    resetRecurringExpenseForm={resetRecurringExpenseForm}
                  />
            )}

            {activeTool === "income" && (
                  <IncomePanel
                    totalIncome={totalIncome}
                    incomes={incomes}
                    showIncomeList={showIncomeList}
                    setShowIncomeList={setShowIncomeList}
                    showIncomeForm={showIncomeForm}
                    setShowIncomeForm={setShowIncomeForm}
                    incomeAmount={incomeAmount}
                    setIncomeAmount={setIncomeAmount}
                    incomeNote={incomeNote}
                    setIncomeNote={setIncomeNote}
                    incomeAssetId={incomeAssetId}
                    setIncomeAssetId={setIncomeAssetId}
                    assets={activeCurrencyAssets}
                    incomeEditingId={incomeEditingId}
                    incomeDate={incomeDate}
                    setIncomeDate={setIncomeDate}
                    loading={incomeLoading}
                    reading={incomeReading}
                    error={incomeReadError || incomeError}
                    retry={() => void fetchIncome()}
                    cancelEdit={resetIncomeForm}
                    currency={incomeEditingCurrency || activeCurrency}
                    addIncome={handleAddIncome}
                    startEditIncome={handleStartEditIncome}
                    deleteIncome={handleDeleteIncome}
                  />
            )}

            {activeTool === "categories" && (
              <>
                  <LoadState loading={categoryLoading} error={categoryError} retry={fetchCategories} />
                  <fieldset disabled={categoryLoading}>
                  <CategoryPanel
                    showCategories={showCategories}
                    newCategory={newCategory}
                    setNewCategory={setNewCategory}
                    selectedType={selectedType}
                    setSelectedType={setSelectedType}
                    editingCategoryId={editingCategoryId}
                    addCategory={handleAddCategory}
                    editCategory={editCategory}
                    deleteCategory={handleDeleteCategory}
                    categories={categories}
                  />
                  </fieldset>
              </>
            )}

            {activeTool === "reminders" && (
              <ExpenseReminderPanel
                settings={expenseReminder.settings}
                lastSent={expenseReminder.lastSent}
                todaysExpenseCount={expenseReminder.todaysExpenseCount}
                onChange={expenseReminder.setSettings}
                onTest={expenseReminder.testReminder}
                onToast={toast.showToast}
              />
            )}

            {activeTool === "apiInfo" && <ReceiptTemplatesPanel />}

            {activeTool === "reminderLogs" && <ReminderLogsPanel />}

            {activeTool === "records" && (
                  <ExpenseRecordsPanel
                    startEdit={handleStartEdit}
                    deleteExpense={handleDeleteExpense}
                  />
            )}
          </QuickActionSheet>
        )}

        {showExpenseDrilldown && (
          <CategoryExpenseSheet
            isOpen={showExpenseDrilldown}
            selectedMonth={drilldownMonth ?? selectedMonth}
            currency={activeCurrency}
            expenses={drilldownExpenses}
            categories={categories}
            initialCategoryKey={drilldownCategoryKey}
            initialCategoryName={drilldownCategoryName}
            initialTypeName={drilldownTypeName}
            onClose={closeExpenseDrilldown}
            onEdit={handleStartEdit}
            onDelete={handleDeleteExpense}
          />
        )}


      </div>

    </PullToRefresh>

    {showAssetModal && (
      <AssetDetailsModal
        assets={assets}
        initialCurrency={activeCurrency}
        onClose={() => setShowAssetModal(false)}
        onToast={toast.showToast}
      />
    )}
    {showBalance && <QuickActionSheet title={`Balance - ${selectedMonth} ${activeCurrency}`} widthClass="lg:w-[430px]" onClose={() => setShowBalance(false)}>
      <dl className="space-y-4"><div><dt className="text-sm text-zinc-400">Income</dt><dd><Button variant="outline" onClick={openIncomeCrud}>{formatCurrencyAmount(totalIncome, activeCurrency)}</Button></dd></div><div><dt className="text-sm text-zinc-400">Spending</dt><dd><Button variant="outline" onClick={openScopedRecords}>{formatCurrencyAmount(totalSpending, activeCurrency)}</Button></dd></div><div className="border-t border-white/10 pt-3"><dt>Income minus spending</dt><dd className="break-all text-xl font-semibold">{formatCurrencyAmount(balance, activeCurrency)}</dd></div></dl>
    </QuickActionSheet>}

    {showExportModal && exportPayload && (
      <ExportModal
        payload={exportPayload}
        onClose={() => setShowExportModal(false)}
        onCopyError={(message) => toast.showToast(message, "error")}
      />
    )}
    </>
  );
}
