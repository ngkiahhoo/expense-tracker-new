import { supabase }
from "../lib/supabase";

import type {
  RecurringExpense,
  RecurringExpensePayload,
} from "../types/recurringExpense";
import {
  createExpense,
} from "./expenseService";
import { normalizeCurrency } from "../utils/currency";

function dateInputValue(
  date:Date
) {
  const year =
    date.getFullYear();

  const month =
    String(
      date.getMonth() + 1
    ).padStart(2, "0");

  const day =
    String(
      date.getDate()
    ).padStart(2, "0");

  return `${year}-${month}-${day}`;
}

function monthNumber(
  selectedMonth:string
) {
  return Number(
    selectedMonth.slice(5, 7)
  );
}

export function getRecurringExpenseDate(
  selectedMonth:string,
  repeatDay:number
) {
  const year =
    Number(
      selectedMonth.slice(0, 4)
    );

  const month =
    monthNumber(
      selectedMonth
    );

  const lastDay =
    new Date(
      year,
      month,
      0
    ).getDate();

  const safeDay =
    Math.min(
      Math.max(
        repeatDay,
        1
      ),
      lastDay
    );

  return `${selectedMonth}-${String(
    safeDay
  ).padStart(2, "0")}`;
}

export function formatRecurringExpenseNote(
  name:string,
  description:string | null
) {
  const cleanDescription =
    description?.trim();

  if (!cleanDescription) {
    return name.trim();
  }

  return `${name.trim()} - ${cleanDescription}`;
}

export function isRecurringExpenseDue(
  recurringExpense:RecurringExpense,
  selectedMonth:string
) {
  if (!recurringExpense.is_active) {
    return false;
  }
  if (recurringExpense.repeat_count && recurringExpense.created_at) {
    const created = new Date(recurringExpense.created_at);
    const target = new Date(`${selectedMonth}-01T00:00:00`);
    const months = (target.getFullYear() - created.getFullYear()) * 12 + target.getMonth() - created.getMonth();
    if (months >= recurringExpense.repeat_count) return false;
  }

  const expenseDate =
    getRecurringExpenseDate(
      selectedMonth,
      recurringExpense.repeat_day
    );

  const today =
    dateInputValue(
      new Date()
    );

  const createdDate =
    recurringExpense.created_at?.slice(
      0,
      10
    );

  if (
    createdDate &&
    expenseDate < createdDate
  ) {
    return false;
  }

  return expenseDate <= today;
}

export async function getRecurringExpenses() {
  const { data, error } =
    await supabase
      .from("recurring_expenses")
      .select(`
        *,
        categories (
          id,
          name,
          type_id,
          types (
            id,
            name
          )
        )
      `)
      .order("repeat_day", {
        ascending:true,
      })
      .order("name", {
        ascending:true,
      });

  return {
    data:
      (data || []) as RecurringExpense[],
    error,
  };
}

export async function createRecurringExpense(
  payload:RecurringExpensePayload
) {
  const { error } =
    await supabase
      .from("recurring_expenses")
      .insert([payload]);

  return error;
}

export async function updateRecurringExpense(
  id:number,
  payload:RecurringExpensePayload
) {
  const { error } =
    await supabase
      .from("recurring_expenses")
      .update(payload)
      .eq("id", id);

  return error;
}

export async function removeRecurringExpense(
  id:number
) {
  const { error } =
    await supabase
      .from("recurring_expenses")
      .delete()
      .eq("id", id);

  return error;
}

async function generatedExpenseExists(
  payload:{
    amount:number;
    currency:string;
    note:string;
    expense_date:string;
    category_id:number;
    asset_id?: number | null;
    recurring_expense_id:number;
  }
) {
  let result = await supabase
    .from("expenses")
    .select("id")
    .eq("recurring_expense_id", payload.recurring_expense_id)
    .eq(
      "expense_date",
      payload.expense_date
    )
    .limit(1);

  if (result.error) {
    result = await supabase
      .from("expenses")
      .select("id")
      .eq(
        "amount",
        payload.amount
      )
      .eq(
        "currency",
        payload.currency
      )
      .eq(
        "note",
        payload.note
      )
      .eq(
        "expense_date",
        payload.expense_date
      )
      .eq(
        "category_id",
        payload.category_id
      )
      .limit(1);
  }

  if (result.error) {
    return {
      exists:false,
      id:null,
      error: result.error,
    };
  }

  return {
    exists:
      Boolean(
        result.data?.length
      ),
    id: result.data?.[0]?.id ?? null,
    error:null,
  };
}

export async function generateRecurringExpensesForMonth(
  selectedMonth:string
) {
  const {
    data:recurringExpenses,
    error,
  } = await getRecurringExpenses();

  if (error) {
    return {
      createdCount:0,
      error,
    };
  }

  let createdCount = 0;

  for (
    const recurringExpense
    of recurringExpenses
  ) {
    if (
      !isRecurringExpenseDue(
        recurringExpense,
        selectedMonth
      )
    ) {
      continue;
    }

    const payload = {
      amount:
        Number(
          recurringExpense.amount
        ),
      currency:
        normalizeCurrency(
          recurringExpense.currency
        ),
      note:
        formatRecurringExpenseNote(
          recurringExpense.name,
          recurringExpense.description
        ),
      expense_date:
        getRecurringExpenseDate(
          selectedMonth,
          recurringExpense.repeat_day
        ),
      category_id:
        Number(
          recurringExpense.category_id
        ),
      asset_id:
        recurringExpense.asset_id ?? null,
      recurring_expense_id:
        recurringExpense.id,
    };

    const existing =
      await generatedExpenseExists(
        payload
      );

    if (existing.error) {
      return {
        createdCount,
        error:
          existing.error,
      };
    }

    if (existing.exists) {
      continue;
    }

    const insertError =
      await createExpense(
        payload
      );

    if (insertError) {
      return {
        createdCount,
        error:
          insertError,
      };
    }

    createdCount += 1;
  }

  return {
    createdCount,
    error:null,
  };
}
