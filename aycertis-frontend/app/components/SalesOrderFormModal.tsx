import { useEffect, useState } from "react";
import { apiFetch, unwrapList, type Batch, type Customer, type Product } from "../lib/api";
import SalesOrderStep1 from "./SalesOrderStep1";
import SalesOrderStep2 from "./SalesOrderStep2";
import SalesOrderStep3 from "./SalesOrderStep3";

interface SalesOrderFormModalProps {
  open: boolean;
  onClose: () => void;
  initialData?: any;
  onSubmit: (data: any) => void;
  loading?: boolean;
  error?: string;
}

const EMPTY_FORM = {
  customer_id: "",
  order_date: "",
  payment_due_date: "",
  status: "pending",
  payment_status: "pending",
  prescribing_doctor: "",
  prescription_reference: "",
  remarks: "",
  items: [] as any[],
};

const EMPTY_ITEM = { product_id: "", batch_id: "", quantity: "", unit_price: "" };

export default function SalesOrderFormModal({
  open,
  onClose,
  initialData,
  onSubmit,
  loading,
  error,
}: SalesOrderFormModalProps) {
  const [step, setStep] = useState(1);
  const [form, setForm] = useState<any>(EMPTY_FORM);
  const [products, setProducts] = useState<Product[]>([]);
  const [batches, setBatches] = useState<Batch[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [itemDraft, setItemDraft] = useState<any>(EMPTY_ITEM);
  const [itemEditIndex, setItemEditIndex] = useState<number | null>(null);
  const [itemError, setItemError] = useState("");
  const [step1Error, setStep1Error] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setStep(1);
    setStep1Error(null);
    setItemError("");
    setItemDraft(EMPTY_ITEM);
    setItemEditIndex(null);

    if (initialData) {
      setForm({
        customer_id: String(initialData.customer_id || initialData.customer?.id || ""),
        order_date: initialData.order_date || "",
        payment_due_date: initialData.payment_due_date || "",
        status: initialData.status || "pending",
        payment_status: initialData.payment_status || "pending",
        prescribing_doctor: initialData.prescribing_doctor || "",
        prescription_reference: initialData.prescription_reference || "",
        remarks: initialData.remarks || "",
        items: (initialData.items || []).map((item: any) => ({
          id: item.id,
          product_id: String(item.product_id || item.product?.id || ""),
          batch_id: String(item.batch_id || item.batch?.id || ""),
          quantity: String(item.quantity ?? ""),
          unit_price: String(item.unit_price ?? ""),
        })),
      });
    } else {
      setForm(EMPTY_FORM);
    }
  }, [open, initialData]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const batchesUrl = initialData
      ? "/api/inventory/batches/"
      : "/api/inventory/batches/?available_only=true";

    Promise.all([
      apiFetch<Product[] | { results: Product[] }>("/api/inventory/products/"),
      apiFetch<Batch[] | { results: Batch[] }>(batchesUrl),
      apiFetch<Customer[] | { results: Customer[] }>("/api/inventory/customers/"),
    ])
      .then(([prodData, batchData, custData]) => {
        if (cancelled) return;
        setProducts(unwrapList(prodData));
        setBatches(unwrapList(batchData));
        setCustomers(unwrapList(custData));
      })
      .catch(() => {
        // Keep form usable; submission errors will still surface
      });

    return () => {
      cancelled = true;
    };
  }, [open, initialData]);

  function handleItemDraftChange(e: React.ChangeEvent<any>) {
    const { name, value } = e.target;
    setItemDraft((d: any) => {
      if (name === "product_id") {
        // Reset batch selection whenever product changes so mismatched batches cannot be added
        return { ...d, product_id: value, batch_id: "" };
      }
      return { ...d, [name]: value };
    });
  }

  function handleAddItem() {
    const qty = Number(itemDraft.quantity);
    const price = Number(itemDraft.unit_price);
    if (!itemDraft.product_id || !itemDraft.batch_id || !itemDraft.quantity || itemDraft.unit_price === "") {
      setItemError("Product, batch, quantity, and unit price are required.");
      return;
    }
    if (!Number.isInteger(qty) || qty <= 0) {
      setItemError("Quantity must be a positive whole number.");
      return;
    }
    if (Number.isNaN(price) || price < 0) {
      setItemError("Unit price must be zero or greater.");
      return;
    }

    const selectedBatch = batches.find((b) => String(b.id) === String(itemDraft.batch_id));
    if (selectedBatch && !initialData && qty > selectedBatch.quantity) {
      setItemError(
        `Insufficient stock in batch ${selectedBatch.batch_number} (available: ${selectedBatch.quantity}).`
      );
      return;
    }

    setItemError("");
    if (itemEditIndex !== null) {
      setForm((f: any) => ({
        ...f,
        items: f.items.map((it: any, i: number) => (i === itemEditIndex ? { ...itemDraft } : it)),
      }));
      setItemEditIndex(null);
    } else {
      setForm((f: any) => ({ ...f, items: [...(f.items || []), { ...itemDraft }] }));
    }
    setItemDraft(EMPTY_ITEM);
  }

  function handleEditItem(idx: number) {
    setItemDraft({ ...form.items[idx] });
    setItemEditIndex(idx);
    setItemError("");
  }

  function handleDeleteItem(idx: number) {
    setForm((f: any) => ({ ...f, items: f.items.filter((_: any, i: number) => i !== idx) }));
    if (itemEditIndex === idx) {
      setItemDraft(EMPTY_ITEM);
      setItemEditIndex(null);
    }
  }

  function handleNextStep1() {
    if (!form.customer_id) {
      setStep1Error("Customer is required.");
      return;
    }
    if (!form.order_date) {
      setStep1Error("Order date is required.");
      return;
    }
    if (!form.status) {
      setStep1Error("Status is required.");
      return;
    }
    if (!form.payment_status) {
      setStep1Error("Payment status is required.");
      return;
    }
    setStep1Error(null);
    setStep(2);
  }

  function handleNextStep2() {
    if (!form.items || form.items.length === 0) {
      setItemError("Please add at least one item.");
      return;
    }
    setItemError("");
    setStep(3);
  }

  function handleFinalSubmit() {
    const payload = {
      customer_id: Number(form.customer_id),
      order_date: form.order_date,
      payment_due_date: form.payment_due_date || null,
      status: form.status,
      payment_status: form.payment_status,
      prescribing_doctor: form.prescribing_doctor || "",
      prescription_reference: form.prescription_reference || "",
      remarks: form.remarks || "",
      items: form.items.map((item: any) => ({
        product_id: Number(item.product_id),
        batch_id: Number(item.batch_id),
        quantity: Number(item.quantity),
        unit_price: Number(item.unit_price),
      })),
    };
    onSubmit(payload);
  }

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 backdrop-blur-sm p-4">
      <div className="bg-white text-slate-900 rounded-2xl shadow-2xl border border-blue-100/50 w-full max-w-2xl p-8 relative max-h-[90vh] overflow-y-auto">
        <button
          className="absolute top-4 right-4 text-slate-400 hover:text-slate-600 text-2xl transition-colors duration-200"
          onClick={onClose}
          aria-label="Close"
          disabled={loading}
        >
          ×
        </button>
        <h2 className="text-2xl font-bold text-slate-800 mb-6">
          {initialData ? `Edit Sales Order #${initialData.id}` : "Add Sales Order"}
        </h2>
        {error && (
          <div className="mb-4 p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm font-medium text-center">
            {error}
          </div>
        )}
        <div className="mb-6 flex gap-4">
          <div className={`flex-1 text-center py-2 rounded-xl ${step === 1 ? "bg-blue-100 text-blue-700 font-semibold" : "bg-slate-100 text-slate-500"}`}>
            1. Basic Info
          </div>
          <div className={`flex-1 text-center py-2 rounded-xl ${step === 2 ? "bg-blue-100 text-blue-700 font-semibold" : "bg-slate-100 text-slate-500"}`}>
            2. Items
          </div>
          <div className={`flex-1 text-center py-2 rounded-xl ${step === 3 ? "bg-blue-100 text-blue-700 font-semibold" : "bg-slate-100 text-slate-500"}`}>
            3. Review
          </div>
        </div>
        <div className="min-h-[200px]">
          {step === 1 && (
            <SalesOrderStep1
              value={form}
              onChange={(v) => setForm((f: any) => ({ ...f, ...v }))}
              disabled={loading}
              customers={customers}
              error={step1Error}
            />
          )}
          {step === 2 && (
            <SalesOrderStep2
              products={products}
              batches={batches}
              items={form.items}
              itemDraft={itemDraft}
              itemEditIndex={itemEditIndex}
              itemError={itemError}
              onItemDraftChange={handleItemDraftChange}
              onAddItem={handleAddItem}
              onEditItem={handleEditItem}
              onDeleteItem={handleDeleteItem}
              onCancelEdit={() => {
                setItemDraft(EMPTY_ITEM);
                setItemEditIndex(null);
              }}
            />
          )}
          {step === 3 && (
            <SalesOrderStep3
              form={form}
              customers={customers}
              products={products}
              batches={batches}
              loading={!!loading}
              onSubmit={handleFinalSubmit}
            />
          )}
        </div>
        <div className="flex justify-between mt-8">
          <button
            className="px-4 py-2 rounded bg-slate-100 text-slate-600 font-medium hover:bg-slate-200 disabled:opacity-50"
            onClick={() => setStep((s) => Math.max(1, s - 1))}
            disabled={step === 1 || loading}
          >
            Back
          </button>
          {step !== 3 && (
            <button
              className="px-6 py-2 rounded bg-blue-600 text-white font-semibold hover:bg-blue-700 disabled:opacity-50"
              onClick={step === 1 ? handleNextStep1 : handleNextStep2}
              disabled={loading}
            >
              Next
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
