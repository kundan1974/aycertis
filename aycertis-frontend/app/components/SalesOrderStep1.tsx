import type { ChangeEvent, FC } from "react";

const STATUS_OPTIONS = [
  { value: "pending", label: "Pending" },
  { value: "dispatched", label: "Dispatched" },
  { value: "paid", label: "Paid" },
  { value: "cancelled", label: "Cancelled" },
];
const PAYMENT_STATUS_OPTIONS = [
  { value: "pending", label: "Pending" },
  { value: "partial", label: "Partial" },
  { value: "paid", label: "Paid" },
  { value: "cancelled", label: "Cancelled" },
];

interface SalesOrderStep1Props {
  value: any;
  onChange: (v: any) => void;
  disabled?: boolean;
  customers: any[];
  error?: string | null;
}

const SalesOrderStep1: FC<SalesOrderStep1Props> = ({ value, onChange, disabled, customers, error }) => {
  function handleChange(e: ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) {
    const { name, value: v } = e.target;
    onChange({ ...value, [name]: v });
  }
  return (
    <div className="space-y-6">
      {error && <div className="text-red-500 text-center py-2">{error}</div>}
      <div>
        <label className="block font-medium text-slate-800 mb-1">Customer <span className="text-red-500">*</span></label>
        <div className="relative">
          <select
            name="customer_id"
            value={value.customer_id}
            onChange={handleChange}
            className="w-full border border-blue-200/50 rounded px-3 py-2 bg-white text-slate-800 pr-10 appearance-none focus:outline-none focus:ring-2 focus:ring-blue-400"
            required
            disabled={disabled}
          >
            <option value="">Select customer</option>
            {customers.map((c: any) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
          <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-slate-400">
            <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
            </svg>
          </span>
        </div>
      </div>
      <div className="flex gap-4">
        <div className="flex-1">
          <label className="block font-medium text-slate-800 mb-1">Order Date <span className="text-red-500">*</span></label>
          <input
            type="date"
            name="order_date"
            value={value.order_date}
            onChange={handleChange}
            className="w-full border border-blue-200/50 rounded px-3 py-2 bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-400"
            required
            disabled={disabled}
          />
        </div>
        <div className="flex-1">
          <label className="block font-medium text-slate-800 mb-1">Payment Due Date</label>
          <input
            type="date"
            name="payment_due_date"
            value={value.payment_due_date}
            onChange={handleChange}
            className="w-full border border-blue-200/50 rounded px-3 py-2 bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-400"
            disabled={disabled}
          />
        </div>
      </div>
      <div className="flex gap-4">
        <div className="flex-1">
          <label className="block font-medium text-slate-800 mb-1">Status <span className="text-red-500">*</span></label>
          <div className="relative">
            <select
              name="status"
              value={value.status}
              onChange={handleChange}
              className="w-full border border-blue-200/50 rounded px-3 py-2 bg-white text-slate-800 pr-10 appearance-none focus:outline-none focus:ring-2 focus:ring-blue-400"
              required
              disabled={disabled}
            >
              {STATUS_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>{opt.label}</option>
              ))}
            </select>
            <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-slate-400">
              <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
              </svg>
            </span>
          </div>
        </div>
        <div className="flex-1">
          <label className="block font-medium text-slate-800 mb-1">Payment Status <span className="text-red-500">*</span></label>
          <div className="relative">
            <select
              name="payment_status"
              value={value.payment_status}
              onChange={handleChange}
              className="w-full border border-blue-200/50 rounded px-3 py-2 bg-white text-slate-800 pr-10 appearance-none focus:outline-none focus:ring-2 focus:ring-blue-400"
              required
              disabled={disabled}
            >
              {PAYMENT_STATUS_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>{opt.label}</option>
              ))}
            </select>
            <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-slate-400">
              <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
              </svg>
            </span>
          </div>
        </div>
      </div>
      <div className="flex gap-4">
        <div className="flex-1">
          <label className="block font-medium text-slate-800 mb-1">Prescribing Doctor (B2C / Schedule H1)</label>
          <input
            type="text"
            name="prescribing_doctor"
            value={value.prescribing_doctor || ""}
            onChange={handleChange}
            placeholder="e.g. Dr. A. Sharma (Reg #)"
            className="w-full border border-blue-200/50 rounded px-3 py-2 bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-400"
            disabled={disabled}
          />
        </div>
        <div className="flex-1">
          <label className="block font-medium text-slate-800 mb-1">Prescription Ref #</label>
          <input
            type="text"
            name="prescription_reference"
            value={value.prescription_reference || ""}
            onChange={handleChange}
            placeholder="e.g. RX-2026-001"
            className="w-full border border-blue-200/50 rounded px-3 py-2 bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-400"
            disabled={disabled}
          />
        </div>
      </div>
      <div>
        <label className="block font-medium text-slate-800 mb-1">Remarks</label>
        <textarea
          name="remarks"
          value={value.remarks}
          onChange={handleChange}
          className="w-full border border-blue-200/50 rounded px-3 py-2 bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-400"
          rows={2}
          disabled={disabled}
        />
      </div>
    </div>
  );
};

export default SalesOrderStep1; 