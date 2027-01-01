"use client";

import {
  useCallback,
  useState,
} from "react";

import {
  createRecurringExpense,
  generateRecurringExpensesForMonth,
  getRecurringExpenses,
  removeRecurringExpense,
  updateRecurringExpense,
} from "../services/recurringExpenseService";

import type {
  RecurringExpense,
} from "../types/recurringExpense";
import type { Currency } from "../types/currency";
import { DEFAULT_CURRENCY, normalizeCurrency } from "../utils/currency";
import {
  buildRecurringExpensePayload,
  getRecurringErrorMessage,
  recurringExpenseToFormValues,
} from "../utils/recurringExpenseForm";

export default function useRecurringExpenses(
  currentMonth:string,
  activeCurrency:Currency = DEFAULT_CURRENCY
) {
  const [
    recurringExpenses,
    setRecurringExpenses,
  ] = useState<RecurringExpense[]>([]);

  const [
    recurringName,
    setRecurringName,
  ] = useState("");

  const [
    recurringAmount,
    setRecurringAmount,
  ] = useState("");

  const [
    recurringDescription,
    setRecurringDescription,
  ] = useState("");

  const [
    recurringCategory,
    setRecurringCategory,
  ] = useState("");

  const [
    recurringAssetId,
    setRecurringAssetId,
  ] = useState("");

  const [
    recurringRepeatDay,
    setRecurringRepeatDay,
  ] = useState(
    String(
      new Date()
        .getDate()
    )
  );

  const [
    recurringIsActive,
    setRecurringIsActive,
  ] = useState(true);
  const [recurringRepeatCount, setRecurringRepeatCount] = useState("");

  const [
    recurringEditingId,
    setRecurringEditingId,
  ] = useState<number | null>(null);

  const [
    recurringCurrency,
    setRecurringCurrency,
  ] = useState<Currency>(activeCurrency);

  const [
    recurringLoading,
    setRecurringLoading,
  ] = useState(false);

  const [
    recurringError,
    setRecurringError,
  ] = useState("");

  const [
    generatedRecurringCount,
    setGeneratedRecurringCount,
  ] = useState(0);

  function resetRecurringExpenseForm() {
    setRecurringName("");
    setRecurringAmount("");
    setRecurringDescription("");
    setRecurringCategory("");
    setRecurringAssetId("");
    setRecurringRepeatDay(
      String(
        new Date()
          .getDate()
      )
    );
    setRecurringIsActive(true);
    setRecurringCurrency(activeCurrency);
    setRecurringRepeatCount("");
  }

  const fetchRecurringExpenses = useCallback(async () => {
    try {
      setRecurringLoading(true);

      const {
        data,
        error,
      } = await getRecurringExpenses();

      if (error) {
        setRecurringExpenses([]);
        setRecurringError(
          getRecurringErrorMessage(
            "Could not load recurring expenses",
            error
          )
        );
        return false;
      }

      setRecurringExpenses(
        data
      );
      setRecurringError("");
      return true;
    } catch {
      setRecurringError(
        "Failed to fetch recurring expenses"
      );
      return false;
    } finally {
      setRecurringLoading(false);
    }
  }, []);

  async function saveRecurringExpense() {
    try {
      setRecurringLoading(true);
      setRecurringError("");

      const {
        error: validationError,
        payload,
      } = buildRecurringExpensePayload({
        amount: recurringAmount,
        category: recurringCategory,
        currency: recurringCurrency,
        description: recurringDescription,
        isActive: recurringIsActive,
        name: recurringName,
        repeatDay: recurringRepeatDay,
        assetId: recurringAssetId,
        repeatCount: recurringRepeatCount,
      });

      if (!payload) {
        setRecurringError(validationError);
        return { success: false, error: validationError };
      }

      const saveError =
        recurringEditingId
          ? await updateRecurringExpense(
              recurringEditingId,
              payload
            )
          : await createRecurringExpense(
              payload
            );

      if (saveError) {
        const msg = getRecurringErrorMessage(
            "Could not save recurring expense",
            saveError
          );
        setRecurringError(msg);
        return { success: false, error: msg };
      }

      setRecurringEditingId(null);
      resetRecurringExpenseForm();
      await fetchRecurringExpenses();
      return { success: true, message: recurringEditingId ? "Recurring expense updated successfully" : "Recurring expense added successfully" };
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to save recurring expense";
      setRecurringError(msg);
      return { success: false, error: msg };
    } finally {
      setRecurringLoading(false);
    }
  }

  async function deleteRecurringExpense(
    id:number
  ) {
    try {
      setRecurringLoading(true);
      setRecurringError("");

      const error =
        await removeRecurringExpense(
          id
        );

      if (error) {
        const msg = "Failed to delete recurring expense";
        setRecurringError(msg);
        return { success: false, error: msg };
      }

      await fetchRecurringExpenses();
      return { success: true, message: "Recurring expense deleted successfully" };
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to delete recurring expense";
      setRecurringError(msg);
      return { success: false, error: msg };
    } finally {
      setRecurringLoading(false);
    }
  }

  function startEditRecurringExpense(
    recurringExpense:RecurringExpense
  ) {
    const formValues = recurringExpenseToFormValues(
      recurringExpense
    );

    setRecurringEditingId(
      recurringExpense.id
    );
    setRecurringName(formValues.name);
    setRecurringAmount(
      formValues.amount
    );
    setRecurringDescription(
      formValues.description
    );
    setRecurringCategory(
      formValues.category
    );
    setRecurringAssetId(
      formValues.assetId
    );
    setRecurringRepeatDay(
      formValues.repeatDay
    );
    setRecurringIsActive(
      formValues.isActive
    );
    setRecurringRepeatCount(formValues.repeatCount);
    setRecurringCurrency(
      normalizeCurrency(recurringExpense.currency)
    );
  }

  const generateDueRecurringExpenses = useCallback(async () => {
    try {
      const {
        createdCount,
        error,
      } = await generateRecurringExpensesForMonth(
        currentMonth
      );

      if (error) {
        setRecurringError(
          getRecurringErrorMessage(
            "Could not generate recurring expenses",
            error
          )
        );
        return 0;
      }

      setGeneratedRecurringCount(
        createdCount
      );

      return createdCount;
    } catch {
      setRecurringError(
        "Failed to generate recurring expenses"
      );
      return 0;
    }
  }, [currentMonth]);

  return {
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
  };
}
