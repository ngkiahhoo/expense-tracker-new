"use client";

import { useRef, useState } from "react";

import PaymentNameMenu from "@/components/PaymentNameMenu";
import { Button } from "@/components/ui/Button";
import { Input, Select } from "@/components/ui/Field";
import useSessionState from "@/hooks/useSessionState";
import useUnsavedChanges from "@/hooks/useUnsavedChanges";
import { changePaymentInstallment, savePaymentPlan, updatePaymentPlanDetails, updatePaymentPlanInstallments } from "@/services/paymentPlanService";
import type { Category } from "@/types/category";
import type { Currency } from "@/types/currency";
import type { Asset } from "@/types/asset";
import type { PaymentName, PaymentPlan } from "@/types/paymentPlan";
import { mainAssetDefaultLabel } from "@/utils/assetLabels";
import { groupPaymentPlans } from "@/utils/paymentPlanGroups";
import { buildPaymentDates, buildPaymentSchedule, firstDayOfNextPaymentMonth, paymentToday } from "@/utils/paymentSchedule";

import { SheetFooter } from "./QuickActionSheet";
import ListToolbar, { defaultListFilters } from "./ui/ListToolbar";
import OverlayPortal from "./ui/OverlayPortal";

interface Props {
  plans: PaymentPlan[];
  names: PaymentName[];
  categories: Category[];
  currency: Currency;
  mainBalance: number | null;
  error: string;
  loading: boolean;
  refresh: () => Promise<void>;
  mode: "later" | "installment";
  assets: Asset[];
}

interface PaymentPlanDraft {
  nameId: string;
  total: string;
  count: string;
  date: string;
  category: string;
  assetId: string;
  amountOverrides: Record<number, string>;
}

const statusTone: Record<string, string> = {
  scheduled: "paylater-status-scheduled",
  posted: "paylater-status-posted",
  reversed: "paylater-status-reversed",
  cancelled: "paylater-status-cancelled",
};

export default function PaymentPlanPanel({
  plans,
  names,
  categories,
  currency,
  mainBalance,
  error,
  loading,
  refresh,
  mode,
  assets,
}: Props) {
  const defaultDraft: PaymentPlanDraft = {
    nameId: "",
    total: "",
    count: "3",
    date: firstDayOfNextPaymentMonth(),
    category: "",
    assetId: "",
    amountOverrides: {},
  };
  const [draft, setDraft] = useSessionState<PaymentPlanDraft>(`payment-plan:draft:${currency}:${mode}`, defaultDraft);
  const { nameId, total, count, date, category, assetId, amountOverrides } = draft;
  const [nameBusy, setNameBusy] = useState(false);
  const selectedName = names.find((item) => String(item.id) === nameId);
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [message, setMessage] = useState("");
  const [showCreate, setShowCreate] = useState(false);
  const [editing, setEditing] = useState<number | null>(null);
  const [editingPlan, setEditingPlan] = useState<string | null>(null);
  const [editNameId, setEditNameId] = useState("");
  const [editCategoryId, setEditCategoryId] = useState("");
  const [editAssetId, setEditAssetId] = useState("");
  const [editCount, setEditCount] = useState("");
  const [editFirstDate, setEditFirstDate] = useState("");
  const [editSchedule, setEditSchedule] = useState<Record<number, { amount: string; date: string }>>({});
  const [filters, setFilters] = useSessionState(`payment-list:${currency}`, defaultListFilters);
  const [expanded, setExpanded] = useSessionState<string[]>(`payment-list:expanded:${currency}`, []);
  function updateDraft(next: Partial<PaymentPlanDraft>) {
    setDirty(true);
    setDraft((current) => ({ ...current, ...next }));
  }

  function freezeScheduleAmounts() {
    if (Object.keys(amountOverrides).length > 0 || baseSchedule.length > 0) {
      setDraft((current) => ({
        ...current,
        amountOverrides: Object.fromEntries(schedule.map((item, index) => [index, item.amountValue])),
      }));
    }
  }

  function updatePaymentAmount(index: number, value: string) {
    const nextAmounts = Object.fromEntries(
      schedule.map((item, itemIndex) => [itemIndex, itemIndex === index ? value : item.amountValue]),
    );
    const cents = Object.values(nextAmounts).reduce((sum, amount) => {
      if (!/^\d+(\.\d{1,2})?$/.test(amount)) return sum;
      const parsed = Number(amount);
      return parsed > 0 && parsed <= 9999999999.99 ? sum + Math.round(parsed * 100) : sum;
    }, 0);
    updateDraft({
      amountOverrides: nextAmounts,
      total: cents > 0 ? (cents / 100).toFixed(2) : "",
    });
  }

  useUnsavedChanges(dirty || editing !== null, busy);

  const request = useRef<{ key: string; id: string } | null>(null);
  const lock = useRef(false);
  const today = paymentToday();

  async function commitEdit(planId: string, itemId: number, nameId: string, amount: string, dueDate: string, categoryId: string, assetId: string) {
    if (!buildPaymentSchedule(amount, 1, dueDate).length) return;
    const selectedEditName = names.find((item) => String(item.id) === nameId);
    if (!selectedEditName) return;
    await run(async () => {
      if (!categoryId) return;
      await updatePaymentPlanDetails({ planId, nameId: selectedEditName.id, categoryId: Number(categoryId), assetId: assetId ? Number(assetId) : null });
      await changePaymentInstallment(itemId, false, Number(amount), dueDate);
      const otherItems = Object.entries(editSchedule)
        .filter(([id]) => Number(id) !== itemId)
        .map(([id, value]) => ({ id: Number(id), amount: Number(value.amount), date: value.date }));
      if (otherItems.length) await updatePaymentPlanInstallments(otherItems);
      setEditing(null);
      setEditingPlan(null);
    });
  }
  const paymentCount = mode === "later" ? 1 : Number(count);
  const paymentDates = buildPaymentDates(paymentCount, date);
  const baseSchedule = buildPaymentSchedule(total, paymentCount, date);
  const schedule = paymentDates.map((item, i) => ({
    ...item,
    amountValue: amountOverrides[i] ?? (baseSchedule[i]?.amount.toFixed(2) ?? ""),
    amount: Number(amountOverrides[i] ?? baseSchedule[i]?.amount ?? 0),
  }));
  const validAmounts = schedule.every(
    (item) =>
      /^\d+(\.\d{1,2})?$/.test(item.amountValue) &&
      item.amount > 0 &&
      item.amount <= 9999999999.99,
  );
  const scheduledCents = schedule.reduce(
    (sum, item) => sum + (/^\d+(\.\d{1,2})?$/.test(item.amountValue) && item.amount > 0 && item.amount <= 9999999999.99 ? Math.round(item.amount * 100) : 0),
    0,
  );
  const totalValid = /^\d+(\.\d{1,2})?$/.test(total) &&
    Number.isSafeInteger(Math.round(Number(total) * 100)) &&
    Number(total) > 0 &&
    Number(total) <= 9999999999.99;
  const difference = totalValid ? (Math.round(Number(total) * 100) - scheduledCents) / 100 : 0;
  const scheduleValid = schedule.length > 0 && validAmounts && totalValid && difference === 0;
  const immediate = schedule
    .filter((item) => item.due_date <= today)
    .reduce((sum, item) => sum + item.amount, 0);
  const visiblePlans = plans.filter((plan) => plan.currency === currency);
  const filteredPlans = plans.filter(
    (plan) =>
      plan.name.toLowerCase().includes(filters.query.trim().toLowerCase()) &&
      (filters.status === "all" ||
        plan.payment_installments.some((item) => item.status === filters.status)),
  );
  const groups = groupPaymentPlans(filteredPlans, currency).sort((a, b) => {
    const firstDue = (group: typeof a) =>
      group.plans
        .flatMap((plan) => plan.payment_installments)
        .map((item) => item.due_date)
        .sort()[0] || "";
    return (
      (filters.sort === "name" ? a.name.localeCompare(b.name) : firstDue(a).localeCompare(firstDue(b))) *
      (filters.direction === "asc" ? 1 : -1)
    );
  });
  const pending = visiblePlans
    .flatMap((plan) => plan.payment_installments)
    .filter((item) => item.status === "scheduled");
  const remaining = pending.reduce((sum, item) => sum + Number(item.amount), 0);
  const monthly = pending.reduce<Record<string, number>>((result, item) => {
    const month = item.due_date.slice(0, 7);
    result[month] = (result[month] || 0) + Number(item.amount);
    return result;
  }, {});
  const money = (value: number) => `${currency} ${value.toFixed(2)}`;

  async function run(action: () => Promise<void>) {
    if (lock.current || nameBusy) return;
    lock.current = true;
    setBusy(true);
    setMessage("");
    try {
      await action();
      await refresh();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Could not save payment plan");
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">

      {(error || message) && <p role="alert" className="text-sm text-red-400">{error || message}</p>}
      {mainBalance === null && (
        <p role="alert" className="text-sm text-amber-400">
          Set a {currency} Main Asset to enable automatic posting. Due payments stay scheduled until one is available.
        </p>
      )}

      <div className="grid grid-cols-2 gap-3 text-sm">
        <div className="paylater-metric paylater-metric-success">
          <span className="paylater-kicker">Remaining scheduled</span>
          <p className="mt-1 text-base font-semibold">{error || loading ? "Unavailable" : money(remaining)}</p>
        </div>
        <div className="paylater-metric paylater-metric-info">
          <span className="paylater-kicker">Due this month</span>
          <p className="mt-1 text-base font-semibold">
            {error || loading ? "Unavailable" : money(monthly[today.slice(0, 7)] || 0)}
          </p>
        </div>
      </div>

      {pending.some((item) => item.due_date <= today) && (
        <p className="text-sm text-amber-400">
          Some due payments are awaiting automatic posting. Check your Main Asset and refresh.
        </p>
      )}

      <details className="paylater-section">
        <summary className="cursor-pointer font-medium">Upcoming cash flow</summary>
        {Object.keys(monthly).length === 0 && <p className="text-sm text-zinc-400">No upcoming payments.</p>}
        {Object.entries(monthly)
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([month, amount], index, entries) => (
            <div key={month} className="flex justify-between gap-2 py-2 text-sm">
              <span>{month}</span>
              <span className="text-right">
                -{money(amount)}
                <br />
                {mainBalance !== null && (
                  <span className="text-xs text-zinc-400">
                    Balance {money(mainBalance - entries.slice(0, index + 1).reduce((sum, [, value]) => sum + value, 0))}
                  </span>
                )}
              </span>
            </div>
          ))}
      </details>

      {showCreate && <OverlayPortal><div className="fixed inset-0 z-[70] flex items-stretch justify-center bg-slate-950">
      <div role="dialog" aria-modal="true" aria-label="New payment plan" className="flex h-full w-full max-w-2xl flex-col overflow-hidden bg-slate-950 shadow-2xl ring-1 ring-white/20">
      <div className="flex shrink-0 items-center justify-between border-b border-white/10 p-4"><Button type="button" onClick={() => setShowCreate(false)}>← Back</Button><h2 className="text-lg font-semibold">New payment plan</h2><span className="w-16" /></div>
      <form
        id="payment-plan-form"
        className="paylater-form min-h-0 flex-1 space-y-4 overflow-y-auto p-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (!scheduleValid || !category || !selectedName) {
            setMessage("Enter valid payment amounts that add up to the total, a name and a category.");
            return;
          }
          void run(async () => {
            const values = {
              p_name: selectedName.name,
              p_payment_name_id: selectedName.id,
              p_category_id: Number(category),
              p_currency: currency,
              p_total: Number(total),
              p_count: schedule.length,
              p_first_date: date,
              p_amounts: schedule.map((item) => item.amount),
              p_asset_id: assetId ? Number(assetId) : null,
            };
            const key = JSON.stringify(values);
            if (request.current?.key !== key) request.current = { key, id: crypto.randomUUID() };
            await savePaymentPlan({ ...values, p_id: request.current.id });
            request.current = null;
            setDirty(false);
            setMessage("Payment plan saved.");
          });
        }}
      >
        <div>
          <p className="text-xs text-zinc-400">
            Choose a one-time pay later item or split it into monthly installments.
          </p>
        </div>

        <PaymentNameMenu
          names={names}
          value={nameId}
          onChange={(value) => updateDraft({ nameId: value })}
          refresh={refresh}
          disabled={busy || loading || !!error}
          onBusyChange={setNameBusy}
        />

        <label className="block text-sm font-medium">
          Category
          <Select className="mt-1" required value={category} onChange={(event) => updateDraft({ category: event.target.value })}>
            <option value="">Choose category</option>
            {categories.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </Select>
        </label>

        <label className="block text-sm font-medium">
          Total payable ({currency}, including any fees)
          <Input
            className="mt-1"
            required
            type="number"
            min="0.01"
            max="9999999999.99"
            step="0.01"
            value={total}
            onFocus={freezeScheduleAmounts}
            onBlur={freezeScheduleAmounts}
            onChange={(event) => updateDraft({ total: event.target.value })}
          />
        </label>

        <label className="block text-sm font-medium">
          Asset
          <Select className="mt-1" value={assetId} onChange={(event) => updateDraft({ assetId: event.target.value })}>
            <option value="">{mainAssetDefaultLabel(assets, currency)}</option>
            {assets.filter((asset) => !asset.is_main).map((asset) => (
              <option key={asset.id} value={asset.id}>
                {asset.name}
                {asset.is_main ? " - Main" : ""}
                {" - "}
                {asset.currency || currency}
                {" "}
                {Number(asset.current_value || 0).toFixed(2)}
              </option>
            ))}
          </Select>
        </label>

        {mode === "installment" && (
          <label className="block text-sm font-medium">
            Number of months
            <Input
              className="mt-1"
              required
              type="number"
              min="2"
              max="360"
              step="1"
              value={count}
              onChange={(event) => {
                updateDraft({ count: event.target.value, amountOverrides: {} });
              }}
            />
          </label>
        )}

        <label className="block text-sm font-medium">
          {mode === "later" ? "Due date" : "First payment date"}
          <Input
            className="mt-1"
            required
            type="date"
            min="1900-01-01"
            max="2200-01-01"
            value={date}
            onChange={(event) => updateDraft({ date: event.target.value })}
          />
        </label>

        {schedule.length > 0 && (
          <details open className="paylater-schedule text-sm">
            <summary className="cursor-pointer font-semibold">
              Payment schedule - {schedule.length} payment(s)
            </summary>
            <p className="my-2 text-xs paylater-help">
              Enter payment amounts here to calculate the total payable. Changing the total keeps payment amounts unchanged; use Split equally to redistribute them. Changing the number of months resets the split.
            </p>
            <div className="max-h-72 space-y-2 overflow-auto pr-1">
              {schedule.map((item, index) => (
                <label
                  key={index}
                  className="paylater-schedule-row"
                >
                  <span className="min-w-0">
                    <span className="paylater-kicker block">Payment {index + 1}</span>
                    <span className="block truncate font-medium">{item.due_date}</span>
                  </span>
                  <Input
                    aria-label={`Payment ${index + 1} amount (${currency})`}
                    fieldSize="md"
                    className="w-full min-w-0 text-right"
                    type="number"
                    required
                    min="0.01"
                    max="9999999999.99"
                    step="0.01"
                    value={item.amountValue}
                    onChange={(event) => updatePaymentAmount(index, event.target.value)}
                  />
                </label>
              ))}
            </div>

            <div className="paylater-total mt-3">
              <p className="paylater-kicker">Scheduled total</p>
              <p className="font-semibold">
                {money(scheduledCents / 100)} / {totalValid ? money(Number(total)) : "—"}
              </p>
            </div>
            {!validAmounts ? (
              <p role="alert" className="mt-2 text-amber-400">
                Each payment must be greater than zero with at most two decimal places.
              </p>
            ) : totalValid && difference !== 0 && (
              <p role="alert" className="mt-2 text-amber-400">
                {difference > 0 ? `${money(difference)} left to allocate.` : `${money(-difference)} over the total payable.`}
              </p>
            )}
            <Button
              className="mt-3"
              type="button"
              disabled={busy || !baseSchedule.length}
              onClick={() =>
                updateDraft({
                  amountOverrides: Object.fromEntries(
                    baseSchedule.map((item, index) => [index, item.amount.toFixed(2)]),
                  ),
                })
              }
            >
              Split equally
            </Button>
          </details>
        )}

        {scheduleValid && immediate > 0 && (
          <p className="text-sm text-amber-400">
            Saving will immediately record {money(immediate)} in expenses and deduct it from Main Asset. Only add payments that are not already in your expenses.
          </p>
        )}
        <div className="flex flex-wrap items-center gap-2 border-t border-white/10 p-3">
          <Button
            form="payment-plan-form"
            type="submit"
            disabled={busy || nameBusy || loading || !!error || !selectedName || mainBalance === null || !scheduleValid}
          >
            {busy ? "Saving..." : scheduleValid && immediate > 0 ? `Create & post ${money(immediate)}` : "Create plan"}
          </Button>
        </div>
      </form>
      </div></div></OverlayPortal>}

      <SheetFooter>
        <Button type="button" disabled={busy || loading || !!error} onClick={() => setShowCreate(true)}>Create plan</Button>
      </SheetFooter>

      <div className="flex items-center justify-between border-t border-white/10 pt-4">
        <h3 className="font-semibold">Payment records</h3>
        <Button type="button" disabled={busy} onClick={() => { void refresh(); }}>Refresh</Button>
      </div>

      <ListToolbar
        value={filters}
        onChange={setFilters}
        statuses={[
          { value: "scheduled", label: "Scheduled" },
          { value: "posted", label: "Posted" },
          { value: "cancelled", label: "Cancelled" },
          { value: "reversed", label: "Reversed" },
        ]}
      />
      {!loading && !error && visiblePlans.length > 0 && !groups.length && (
        <p className="text-sm text-zinc-400">No matching payment plans.</p>
      )}
      {loading ? (
        <p>Loading...</p>
      ) : !error && visiblePlans.length === 0 && (
        <p className="text-sm text-zinc-400">No {currency} payment plans yet.</p>
      )}

      {groups.map((group) => (
        <details
          key={group.key}
          open={expanded.includes(group.key)}
          onToggle={(event) => {
            const open = event.currentTarget.open;
            setExpanded((current) =>
              open ? [...new Set([...current, group.key])] : current.filter((key) => key !== group.key),
            );
          }}
          className="paylater-record-group"
        >
          <summary className="cursor-pointer">
            <span className="font-medium">{group.name}</span>
            <span className="paylater-help block text-xs">
              {group.monthly.length ? `${group.monthly.length}-month combined plan` : "Completed plan"} - {money(group.remaining)} remaining
            </span>
          </summary>
          <div className="my-3 grid grid-cols-2 gap-3 text-sm">
            <div className="paylater-submetric">
              <span className="text-xs text-zinc-400">Posted</span>
              <p className="font-medium">{money(group.posted)}</p>
            </div>
            <div className="paylater-submetric">
              <span className="text-xs text-zinc-400">Due this month</span>
              <p className="font-medium">{money(group.monthly.find((row) => row.month === today.slice(0, 7))?.amount || 0)}</p>
            </div>
          </div>
          <div className="paylater-subpanel mb-3 text-sm">
            <p className="font-medium">Combined monthly payments ({group.monthly.length} months)</p>
            {group.monthly.length ? (
              group.monthly.map((row) => (
                <div key={row.month} className="flex justify-between gap-3 py-1">
                  <span>{row.month}</span>
                  <span>{money(row.amount)}</span>
                </div>
              ))
            ) : (
              <p className="text-zinc-400">No upcoming payments.</p>
            )}
          </div>
          <div className="flex flex-wrap gap-2 border-t border-white/10 pt-3">
            <Button disabled={busy} onClick={() => {
              const targetPlan = group.plans.find((plan) => plan.payment_installments.some((entry) => entry.status === "scheduled"));
              const item = targetPlan?.payment_installments.find((entry) => entry.status === "scheduled");
              if (!targetPlan || !item) return;
              setEditingPlan(targetPlan.id); setEditing(item.id); setEditNameId(String(targetPlan.payment_name_id || names.find((name) => name.name === targetPlan.name)?.id || "")); setEditCategoryId(String(targetPlan.category_id)); setEditAssetId(targetPlan.asset_id ? String(targetPlan.asset_id) : ""); setEditCount(String(targetPlan.payment_installments.length)); setEditFirstDate(targetPlan.payment_installments.slice().sort((a, b) => a.due_date.localeCompare(b.due_date))[0]?.due_date || item.due_date); setEditSchedule(Object.fromEntries(targetPlan.payment_installments.map((row) => [row.id, { amount: String(row.amount), date: row.due_date }])));
            }}>Edit</Button>
            <Button disabled={busy} onClick={() => {
              if (!window.confirm(`Delete all scheduled ${group.name} payments?`)) return;
              void run(async () => {
                for (const item of group.plans.flatMap((plan) => plan.payment_installments).filter((entry) => entry.status === "scheduled")) {
                  await changePaymentInstallment(item.id, true, Number(item.amount), item.due_date);
                }
              });
            }}>Delete</Button>
          </div>
          {editing !== null && editingPlan !== null && group.plans.flatMap((plan) => plan.payment_installments).some((item) => item.id === editing) && (
            <div className="paylater-subpanel mt-3 space-y-2">
              <label className="block">Name<Select value={editNameId} onChange={(event) => setEditNameId(event.target.value)}><option value="">Choose name</option>{names.map((name) => <option key={name.id} value={name.id}>{name.name}</option>)}</Select></label>
              <label className="block">Category<Select value={editCategoryId} onChange={(event) => setEditCategoryId(event.target.value)}><option value="">Choose category</option>{categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</Select></label>
              <label className="block">Total payable ({currency}, including any fees)<Input type="number" min="0.01" step="0.01" value={Object.values(editSchedule).reduce((sum, item) => sum + (Number(item.amount) || 0), 0).toFixed(2)} readOnly /></label>
              <label className="block">Asset<Select value={editAssetId} onChange={(event) => setEditAssetId(event.target.value)}><option value="">{mainAssetDefaultLabel(assets, currency)}</option>{assets.filter((asset) => !asset.is_main).map((asset) => <option key={asset.id} value={asset.id}>{asset.name} - {asset.currency || currency} {Number(asset.current_value || 0).toFixed(2)}</option>)}</Select></label>
              {mode === "installment" && <label className="block">Number of months<Input type="number" min="2" max="360" step="1" value={editCount} onChange={(event) => setEditCount(event.target.value)} /></label>}
              <label className="block">First payment date<Input type="date" value={editFirstDate} onChange={(event) => setEditFirstDate(event.target.value)} /></label>
              <div className="space-y-2 border-t border-white/10 pt-3"><p className="font-medium">Payment schedule</p>{Object.entries(editSchedule).map(([id, value], index) => <div key={id} className="grid grid-cols-2 gap-2"><label className="text-xs">Payment {index + 1}<Input type="number" min="0.01" step="0.01" value={value.amount} onChange={(event) => setEditSchedule((current) => ({ ...current, [Number(id)]: { ...current[Number(id)], amount: event.target.value } }))} /></label><label className="text-xs">Due date<Input type="date" value={value.date} onChange={(event) => setEditSchedule((current) => ({ ...current, [Number(id)]: { ...current[Number(id)], date: event.target.value } }))} /></label></div>)}</div>
              <Button type="button" disabled={busy || !editNameId || !editCategoryId} onClick={() => { const current = editSchedule[editing]; if (current) void commitEdit(editingPlan, editing, editNameId, current.amount, current.date, editCategoryId, editAssetId); }}>Save changes</Button>
            </div>
          )}
        </details>
      ))}
    </div>
  );
}
