"use client";

import {
  CalendarClock,
} from "lucide-react";
import ActionIconButton from "@/components/ui/ActionIconButton";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Input, Select, Textarea } from "@/components/ui/Field";
import {
  cn,
  emptyStateStyles,
  fieldStyles,
  toneStyles,
} from "@/components/ui/styles";
import { confirmDelete } from "../utils/confirm";
import { getTypeColor } from "../utils/typeColors";
import { formatCurrencyAmount } from "../utils/currency";
import { mainAssetDefaultLabel } from "../utils/assetLabels";

import type { Category } from "../types/category";
import type { Currency } from "../types/currency";
import type { Asset } from "../types/asset";
import type { RecurringExpense } from "../types/recurringExpense";
import ListToolbar, { defaultListFilters } from "./ui/ListToolbar";
import useSessionState from "@/hooks/useSessionState";
import useUnsavedChanges from "@/hooks/useUnsavedChanges";
import { SheetFooter } from "./QuickActionSheet";

interface RecurringExpensePanelProps {
  recurringExpenses: RecurringExpense[];
  recurringName: string;
  setRecurringName: (value: string) => void;
  recurringAmount: string;
  setRecurringAmount: (value: string) => void;
  recurringDescription: string;
  setRecurringDescription: (value: string) => void;
  recurringCategory: string;
  setRecurringCategory: (value: string) => void;
  recurringAssetId: string;
  setRecurringAssetId: (value: string) => void;
  recurringRepeatDay: string;
  setRecurringRepeatDay: (value: string) => void;
  recurringIsActive: boolean;
  setRecurringIsActive: (value: boolean) => void;
  recurringRepeatCount: string;
  setRecurringRepeatCount: (value: string) => void;
  recurringCurrency: Currency;
  setRecurringCurrency: (value: Currency) => void;
  recurringEditingId: number | null;
  setRecurringEditingId: (id: number | null) => void;
  recurringLoading: boolean;
  recurringError: string;
  generatedRecurringCount: number;
  categories: Category[];
  assets: Asset[];
  refreshRecurringExpenses: () => Promise<boolean>;
  saveRecurringExpense: () => Promise<boolean>;
  deleteRecurringExpense: (id: number) => Promise<boolean>;
  startEditRecurringExpense: (expense: RecurringExpense) => void;
  resetRecurringExpenseForm: () => void;
}

const repeatDays = Array.from({ length: 31 }, (_, index) => index + 1);

export default function RecurringExpensePanel({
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
  categories,
  assets,
  refreshRecurringExpenses,
  saveRecurringExpense,
  deleteRecurringExpense,
  startEditRecurringExpense,
  resetRecurringExpenseForm,
}: RecurringExpensePanelProps) {
  const [filters, setFilters] = useSessionState("recurring-list:filters", defaultListFilters);
  useUnsavedChanges(!!(recurringName || recurringAmount || recurringEditingId), recurringLoading);
  const visible = recurringExpenses.filter(e => (filters.currency === "all" || (e.currency ?? "MYR") === filters.currency) && (filters.status === "all" || e.is_active === (filters.status === "active")) && `${e.name} ${e.description} ${e.categories?.name || ""}`.toLowerCase().includes(filters.query.trim().toLowerCase())).sort((a, b) => (filters.sort === "name" ? a.name.localeCompare(b.name) : a.repeat_day - b.repeat_day) * (filters.direction === "asc" ? 1 : -1));
  function cancelEdit() {
    setRecurringEditingId(null);
    resetRecurringExpenseForm();
  }

  return (
    <div className="space-y-5">
      <Card variant="item" padding="lg" className="space-y-3">
        {recurringError && (
          <div
            className={cn(
              "space-y-3 rounded-2xl border p-3 text-sm text-red-200",
              toneStyles.danger.subtleSurface
            )}
          >
            <p>{recurringError}</p>

            <Button
              type="button"
              onClick={refreshRecurringExpenses}
              size="sm"
            >
              Retry
            </Button>
          </div>
        )}

        {generatedRecurringCount > 0 && (
          <div
            className={cn(
              "rounded-2xl border p-3 text-sm text-emerald-300",
              toneStyles.success.subtleSurface
            )}
          >
            Added {generatedRecurringCount} recurring expense
            {generatedRecurringCount === 1 ? "" : "s"} for this month.
          </div>
        )}

        <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_140px_minmax(0,1fr)]">
          <Input
            type="text"
            placeholder="Expense Name"
            value={recurringName}
            onChange={(event) => setRecurringName(event.target.value)}
          />

          <Select
            value={recurringCurrency}
            onChange={(event) =>
              setRecurringCurrency(
                event.target.value === "SGD"
                  ? "SGD"
                  : "MYR"
              )
            }
            aria-label="Recurring expense currency"
          >
            <option value="MYR">RM</option>
            <option value="SGD">SGD</option>
          </Select>

          <Input
            type="number"
            placeholder={`${recurringCurrency === "SGD" ? "SGD" : "RM"} Price`}
            value={recurringAmount}
            onChange={(event) => setRecurringAmount(event.target.value)}
          />
        </div>

        <Input type="number" min="1" placeholder="Stop after how many months (blank = forever)" value={recurringRepeatCount} onChange={(event) => setRecurringRepeatCount(event.target.value)} />

        <Textarea
          placeholder="Description"
          value={recurringDescription}
          onChange={(event) => setRecurringDescription(event.target.value)}
          rows={3}
        />

        <Select
          value={recurringCategory}
          onChange={(event) => setRecurringCategory(event.target.value)}
        >
          <option value="">Select Category</option>

          {categories.map((category) => (
            <option key={category.id} value={category.id}>
              {category.name}
              {" - "}
              {category.types?.name}
            </option>
          ))}
        </Select>

        <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_auto] md:items-center">
          <Select
            value={recurringRepeatDay}
            onChange={(event) => setRecurringRepeatDay(event.target.value)}
          >
            {repeatDays.map((day) => (
              <option key={day} value={day}>
                Every month on day {day}
              </option>
            ))}
          </Select>

          <label
            className={cn(
              fieldStyles.base,
              fieldStyles.sizes.lg,
              "flex items-center gap-3 text-sm"
            )}
          >
            <input
              type="checkbox"
              checked={recurringIsActive}
              onChange={(event) => setRecurringIsActive(event.target.checked)}
              className="size-4 accent-white"
            />
            Active
          </label>
        </div>

        <label className="block text-sm font-medium">
          Asset
          <Select
            className="mt-1"
            value={recurringAssetId}
            onChange={(event) => setRecurringAssetId(event.target.value)}
          >
            <option value="">{mainAssetDefaultLabel(assets, recurringCurrency)}</option>
            {assets
              .filter((asset) => !asset.is_main && (asset.currency || "MYR") === recurringCurrency)
              .map((asset) => (
                <option key={asset.id} value={asset.id}>
                  {asset.name}
                  {asset.is_main ? " - Main" : ""}
                  {" - "}
                  {asset.currency || recurringCurrency}
                  {" "}
                  {Number(asset.current_value || 0).toFixed(2)}
                </option>
              ))}
          </Select>
        </label>

        <SheetFooter>
          <Button
            onClick={saveRecurringExpense}
            disabled={recurringLoading}
            size="lg"
            className="w-full"
          >
            {recurringLoading
              ? "Saving..."
              : recurringEditingId
                ? "Update Schedule"
                : "Add Schedule"}
          </Button>

          {recurringEditingId && (
            <ActionIconButton
              kind="close"
              onClick={cancelEdit}
              title="Cancel edit"
              aria-label="Cancel edit"
            />
          )}
        </SheetFooter>
      </Card>

      <div className="space-y-3">
        <ListToolbar value={filters} onChange={setFilters} currencies={["MYR", "SGD"]} statuses={[{ value: "active", label: "Active" }, { value: "paused", label: "Paused" }]} />
        {recurringLoading && recurringExpenses.length === 0 && (
          <div className={cn(emptyStateStyles, "text-zinc-400")}>
            Loading...
          </div>
        )}

        {!recurringLoading && !recurringError && recurringExpenses.length === 0 && (
          <div className={emptyStateStyles}>
            <h3 className="mb-2 text-xl font-bold">
              No recurring expenses yet
            </h3>

            <p className="text-sm text-zinc-400">
              Add a monthly schedule above.
            </p>
          </div>
        )}

        {!recurringLoading && !recurringError && recurringExpenses.length > 0 && !visible.length && <p className="text-sm text-zinc-400">No matching schedules.</p>}
        {visible.map((expense) => (
          <Card key={expense.id} variant="item" padding="sm">
            <div className="flex items-start justify-between gap-4">
              <div className="min-w-0">
                <p className="flex items-center gap-2 text-xs text-zinc-500">
                  <CalendarClock size={13} />
                  Day {expense.repeat_day} monthly
                </p>

                <p className="mt-2 truncate font-bold">{expense.name}</p>

                <p
                  className={`mt-1 truncate text-sm ${getTypeColor(
                    expense.categories?.types?.name
                  )}`}
                >
                  {expense.categories?.name || "Uncategorized"}
                  {" - "}
                  {expense.categories?.types?.name || "Type"}
                </p>

                {expense.description && (
                  <p className="mt-2 line-clamp-2 text-sm text-zinc-500">
                    {expense.description}
                  </p>
                )}
              </div>

              <div className="max-w-[45%] shrink-0 text-right">
                <p className="break-words text-xl font-bold">
                  {formatCurrencyAmount(Number(expense.amount), expense.currency)}
                </p>

                <p
                  className={`mt-1 text-xs ${
                    expense.is_active ? "text-emerald-400" : "text-zinc-500"
                  }`}
                >
                  {expense.is_active ? "Active" : "Paused"}
                </p>

                <div className="mt-3 flex justify-end gap-2">
                  <ActionIconButton
                    kind="edit"
                    onClick={() => startEditRecurringExpense(expense)}
                    title="Edit recurring expense"
                    aria-label="Edit recurring expense"
                  />

                  <ActionIconButton
                    kind="delete"
                    onClick={() => {
                      if (
                        confirmDelete("Delete this recurring expense rule?")
                      ) {
                        deleteRecurringExpense(expense.id);
                      }
                    }}
                    title="Delete recurring expense"
                    aria-label="Delete recurring expense"
                  />
                </div>
              </div>
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}
