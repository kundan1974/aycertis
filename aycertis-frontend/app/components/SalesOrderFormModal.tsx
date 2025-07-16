import { useState, useEffect, useRef } from "react"
import SalesOrderStep1 from "./SalesOrderStep1"
import SalesOrderStep2 from "./SalesOrderStep2"
import SalesOrderStep3 from "./SalesOrderStep3"

interface SalesOrderFormModalProps {
  open: boolean
  onClose: () => void
  initialData?: any
  onSubmit: (data: any) => void
  loading?: boolean
  error?: string
}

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

export default function SalesOrderFormModal({ open, onClose, initialData, onSubmit, loading, error }: SalesOrderFormModalProps) {
  const [step, setStep] = useState(1)
  const [form, setForm] = useState(initialData || {
    customer_id: "",
    order_date: "",
    payment_due_date: "",
    status: "pending",
    payment_status: "pending",
    remarks: "",
    items: [],
  })
  const [products, setProducts] = useState<any[]>([])
  const [batches, setBatches] = useState<any[]>([])
  const [customers, setCustomers] = useState<any[]>([])
  const [itemDraft, setItemDraft] = useState<any>({ product_id: "", batch_id: "", quantity: "", unit_price: "" })
  const [itemEditIndex, setItemEditIndex] = useState<number | null>(null)
  const [itemError, setItemError] = useState("")
  const [step1Error, setStep1Error] = useState<string | null>(null)
  const originalItemsRef = useRef<any[]>([]);

  useEffect(() => {
    if (open && initialData) {
      setForm({
        customer_id: initialData.customer_id || (initialData.customer && initialData.customer.id) || "",
        order_date: initialData.order_date || "",
        payment_due_date: initialData.payment_due_date || "",
        status: initialData.status || "pending",
        payment_status: initialData.payment_status || "pending",
        remarks: initialData.remarks || "",
        items: (initialData.items || []).map((item: any) => ({
          id: item.id,
          product_id: item.product_id || (item.product && item.product.id) || "",
          batch_id: item.batch_id || (item.batch && item.batch.id) || "",
          quantity: item.quantity,
          unit_price: item.unit_price,
        })),
      });
      originalItemsRef.current = (initialData.items || []).map((item: any) => ({
        id: item.id,
        product_id: item.product_id || (item.product && item.product.id) || "",
        batch_id: item.batch_id || (item.batch && item.batch.id) || "",
        quantity: item.quantity,
        unit_price: item.unit_price,
      }));
      setStep(1);
    } else if (open && !initialData) {
      setForm({
        customer_id: "",
        order_date: "",
        payment_due_date: "",
        status: "pending",
        payment_status: "pending",
        remarks: "",
        items: [],
      });
      originalItemsRef.current = [];
      setStep(1);
    }
  }, [open, initialData]);

  useEffect(() => {
    if (!open) return;
    // Fetch products
    fetch("/api/inventory/products/", {
      headers: { Authorization: `Bearer ${localStorage.getItem("access_token")}` },
    })
      .then((res) => res.ok ? res.json() : [])
      .then((data) => setProducts(Array.isArray(data) ? data : data.results || []));
    // Fetch batches
    fetch("/api/inventory/batches/", {
      headers: { Authorization: `Bearer ${localStorage.getItem("access_token")}` },
    })
      .then((res) => res.ok ? res.json() : [])
      .then((data) => setBatches(Array.isArray(data) ? data : data.results || []));
    // Fetch customers
    fetch("/api/inventory/customers/", {
      headers: { Authorization: `Bearer ${localStorage.getItem("access_token")}` },
    })
      .then((res) => res.ok ? res.json() : [])
      .then((data) => setCustomers(Array.isArray(data) ? data : data.results || []));
  }, [open]);

  function handleItemDraftChange(e: any) {
    const { name, value } = e.target
    setItemDraft((d: any) => ({ ...d, [name]: value }))
  }
  function handleAddItem() {
    if (!itemDraft.product_id || !itemDraft.batch_id || !itemDraft.quantity || !itemDraft.unit_price) {
      setItemError("Product, batch, quantity, and unit price are required.")
      return
    }
    setItemError("")
    if (itemEditIndex !== null) {
      setForm((f: any) => ({ ...f, items: f.items.map((it: any, i: number) => (i === itemEditIndex ? itemDraft : it)) }))
      setItemEditIndex(null)
    } else {
      setForm((f: any) => ({ ...f, items: [...(f.items || []), itemDraft] }))
    }
    setItemDraft({ product_id: "", batch_id: "", quantity: "", unit_price: "" })
  }
  function handleEditItem(idx: number) {
    setItemDraft(form.items[idx])
    setItemEditIndex(idx)
  }
  function handleDeleteItem(idx: number) {
    setForm((f: any) => ({ ...f, items: f.items.filter((_: any, i: number) => i !== idx) }))
    if (itemEditIndex === idx) {
      setItemDraft({ product_id: "", batch_id: "", quantity: "", unit_price: "" })
      setItemEditIndex(null)
    }
  }
  function handleNextStep2() {
    if (!form.items || form.items.length === 0) {
      setItemError("Please add at least one item.")
      return
    }
    setItemError("")
    setStep(3)
  }

  function validateStep1(form: any) {
    if (!form.customer_id) return "Customer is required.";
    if (!form.order_date) return "Order date is required.";
    if (!form.status) return "Status is required.";
    if (!form.payment_status) return "Payment status is required.";
    return null;
  }

  function handleNextStep1() {
    const err = validateStep1(form);
    if (err) {
      setStep1Error(err);
      return;
    }
    setStep1Error(null);
    setStep(2);
  }

  function calculateTotalAmount(items: any[]) {
    return items.reduce(
      (sum, item) => sum + (parseFloat(item.unit_price || 0) * parseFloat(item.quantity || 0)),
      0
    );
  }

  if (!open) return null

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 backdrop-blur-sm">
      <div className="bg-white rounded-2xl shadow-2xl border border-blue-100/50 w-full max-w-2xl p-8 relative">
        <button
          className="absolute top-4 right-4 text-slate-400 hover:text-slate-600 text-2xl transition-colors duration-200"
          onClick={onClose}
          aria-label="Close"
          disabled={loading}
        >
          ×
        </button>
        <h2 className="text-2xl font-bold text-slate-800 mb-6">
          {initialData ? "Edit Sales Order" : "Add Sales Order"}
        </h2>
        {error && <div className="mb-4 text-red-600 font-medium text-center">{error}</div>}
        <div className="mb-6 flex gap-4">
          <div className={`flex-1 text-center py-2 rounded-xl ${step === 1 ? "bg-blue-100 text-blue-700 font-semibold" : "bg-slate-100 text-slate-500"}`}>1. Basic Info</div>
          <div className={`flex-1 text-center py-2 rounded-xl ${step === 2 ? "bg-blue-100 text-blue-700 font-semibold" : "bg-slate-100 text-slate-500"}`}>2. Items</div>
          <div className={`flex-1 text-center py-2 rounded-xl ${step === 3 ? "bg-blue-100 text-blue-700 font-semibold" : "bg-slate-100 text-slate-500"}`}>3. Review</div>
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
                setItemDraft({ product_id: "", batch_id: "", quantity: "", unit_price: "" });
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
              onSubmit={async () => {
                const total_amount = calculateTotalAmount(form.items);
                if (initialData && initialData.id) {
                  // TODO: Implement diff logic and API calls for edit
                  // Similar to PurchaseOrderFormModal
                  onSubmit({ ...form, total_amount });
                } else {
                  const itemsPayload = form.items.map((item: any) => {
                    if (item.id !== undefined && item.id !== null) {
                      return { ...item, id: item.id };
                    }
                    const { id, ...rest } = item;
                    return rest;
                  });
                  const payload = { ...form, items: itemsPayload, total_amount };
                  onSubmit(payload);
                }
              }}
            />
          )}
        </div>
        <div className="flex justify-between mt-8">
          <button
            className="px-4 py-2 rounded bg-slate-100 text-slate-600 font-medium hover:bg-slate-200"
            onClick={() => setStep((s) => Math.max(1, s - 1))}
            disabled={step === 1 || loading}
          >
            Back
          </button>
          {step !== 3 && (
            <button
              className="px-6 py-2 rounded bg-blue-600 text-white font-semibold hover:bg-blue-700"
              onClick={step === 1 ? handleNextStep1 : handleNextStep2}
              disabled={loading}
            >
              Next
            </button>
          )}
        </div>
      </div>
    </div>
  )
} 