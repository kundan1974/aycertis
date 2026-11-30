import { useEffect, useState } from "react";
import { apiFetch } from "../lib/api";

interface PurchaseOrderReceiveModalProps {
  open: boolean;
  onClose: () => void;
  purchaseOrder: any;
  onSuccess: () => void;
}

interface BatchDraft {
  batch_number: string;
  manufacture_date: string;
  expiry_date: string;
  quantity: string;
}

export default function PurchaseOrderReceiveModal({
  open,
  onClose,
  purchaseOrder,
  onSuccess,
}: PurchaseOrderReceiveModalProps) {
  const [batchData, setBatchData] = useState<Record<number, BatchDraft[]>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open || !purchaseOrder) return;
    setError("");
    const initial: Record<number, BatchDraft[]> = {};
    for (const item of purchaseOrder.items || []) {
      initial[item.id] = [
        {
          batch_number: "",
          manufacture_date: "",
          expiry_date: "",
          quantity: String(item.quantity ?? ""),
        },
      ];
    }
    setBatchData(initial);
  }, [open, purchaseOrder]);

  if (!open || !purchaseOrder) return null;

  const items = purchaseOrder.items || [];

  function handleBatchChange(itemId: number, batchIdx: number, field: keyof BatchDraft, value: string) {
    setBatchData((prev) => {
      const itemBatches = prev[itemId] ? [...prev[itemId]] : [];
      itemBatches[batchIdx] = { ...itemBatches[batchIdx], [field]: value };
      return { ...prev, [itemId]: itemBatches };
    });
  }

  function handleAddBatch(itemId: number) {
    setBatchData((prev) => {
      const itemBatches = prev[itemId] ? [...prev[itemId]] : [];
      return {
        ...prev,
        [itemId]: [
          ...itemBatches,
          { batch_number: "", manufacture_date: "", expiry_date: "", quantity: "" },
        ],
      };
    });
  }

  function handleRemoveBatch(itemId: number, batchIdx: number) {
    setBatchData((prev) => {
      const itemBatches = prev[itemId] ? [...prev[itemId]] : [];
      itemBatches.splice(batchIdx, 1);
      return { ...prev, [itemId]: itemBatches };
    });
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");

    const itemsPayload: Array<{ purchase_order_item_id: number; batches: any[] }> = [];
    for (const item of items) {
      const batches = batchData[item.id] || [];
      if (batches.length === 0) {
        setError(`Add at least one batch for ${item.product?.name || item.product_id}.`);
        return;
      }
      const parsedBatches = [];
      for (const b of batches) {
        if (!b.batch_number.trim() || !b.manufacture_date || !b.expiry_date || !b.quantity) {
          setError(`Complete all batch fields for ${item.product?.name || item.product_id}.`);
          return;
        }
        if (b.expiry_date <= b.manufacture_date) {
          setError(`Batch ${b.batch_number}: expiry date must be after manufacture date.`);
          return;
        }
        const qty = Number(b.quantity);
        if (!Number.isInteger(qty) || qty <= 0) {
          setError(`Batch ${b.batch_number}: quantity must be a positive whole number.`);
          return;
        }
        parsedBatches.push({
          batch_number: b.batch_number.trim(),
          manufacture_date: b.manufacture_date,
          expiry_date: b.expiry_date,
          quantity: qty,
        });
      }
      itemsPayload.push({
        purchase_order_item_id: item.id,
        batches: parsedBatches,
      });
    }

    setLoading(true);
    try {
      await apiFetch(`/api/inventory/purchase-orders/${purchaseOrder.id}/receive/`, {
        method: "POST",
        body: { items: itemsPayload },
      });
      onSuccess();
      onClose();
    } catch (err: any) {
      setError(err?.message || "Could not receive purchase order");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 backdrop-blur-sm p-4">
      <div className="bg-white text-slate-900 rounded-2xl shadow-2xl border border-blue-100/50 w-full max-w-3xl p-8 relative max-h-[90vh] overflow-y-auto">
        <button
          className="absolute top-4 right-4 text-slate-400 hover:text-slate-600 text-2xl transition-colors duration-200"
          onClick={onClose}
          aria-label="Close"
          disabled={loading}
        >
          ×
        </button>
        <h2 className="text-2xl font-bold text-slate-800 mb-6">
          Receive Purchase Order #{purchaseOrder.id}
        </h2>
        {error && (
          <div className="mb-4 p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm font-medium text-center">
            {error}
          </div>
        )}
        <form onSubmit={handleSubmit}>
          <div className="space-y-8 max-h-[60vh] overflow-y-auto pr-2">
            {items.map((item: any) => {
              const itemBatches = batchData[item.id] || [];
              return (
                <div key={item.id} className="border rounded-xl p-4 bg-slate-50">
                  <div className="font-semibold text-blue-700 mb-1">
                    {item.product?.name || item.product_id}
                  </div>
                  <div className="mb-3 text-sm text-slate-600">
                    Ordered Qty: <span className="font-bold">{item.quantity}</span>
                  </div>
                  <div className="space-y-4">
                    {itemBatches.map((batch, idx) => (
                      <div key={idx} className="flex flex-wrap gap-3 items-end border-b pb-3">
                        <div className="flex-1 min-w-[140px]">
                          <label className="block text-xs font-medium text-slate-700 mb-1">
                            Batch Number <span className="text-red-500">*</span>
                          </label>
                          <input
                            type="text"
                            className="w-full border border-blue-200/50 rounded px-3 py-2 bg-white text-slate-800"
                            value={batch.batch_number}
                            onChange={(e) => handleBatchChange(item.id, idx, "batch_number", e.target.value)}
                            required
                          />
                        </div>
                        <div className="flex-1 min-w-[130px]">
                          <label className="block text-xs font-medium text-slate-700 mb-1">
                            Mfg Date <span className="text-red-500">*</span>
                          </label>
                          <input
                            type="date"
                            className="w-full border border-blue-200/50 rounded px-3 py-2 bg-white text-slate-800"
                            value={batch.manufacture_date}
                            onChange={(e) => handleBatchChange(item.id, idx, "manufacture_date", e.target.value)}
                            required
                          />
                        </div>
                        <div className="flex-1 min-w-[130px]">
                          <label className="block text-xs font-medium text-slate-700 mb-1">
                            Exp Date <span className="text-red-500">*</span>
                          </label>
                          <input
                            type="date"
                            className="w-full border border-blue-200/50 rounded px-3 py-2 bg-white text-slate-800"
                            value={batch.expiry_date}
                            onChange={(e) => handleBatchChange(item.id, idx, "expiry_date", e.target.value)}
                            required
                          />
                        </div>
                        <div className="w-28">
                          <label className="block text-xs font-medium text-slate-700 mb-1">
                            Quantity <span className="text-red-500">*</span>
                          </label>
                          <input
                            type="number"
                            className="w-full border border-blue-200/50 rounded px-3 py-2 bg-white text-slate-800"
                            value={batch.quantity}
                            onChange={(e) => handleBatchChange(item.id, idx, "quantity", e.target.value)}
                            required
                            min={1}
                            step={1}
                          />
                        </div>
                        <button
                          className="px-2.5 py-2 text-xs bg-red-100 text-red-700 rounded hover:bg-red-200 disabled:opacity-40"
                          type="button"
                          onClick={() => handleRemoveBatch(item.id, idx)}
                          disabled={loading || itemBatches.length <= 1}
                        >
                          Remove
                        </button>
                      </div>
                    ))}
                    <button
                      className="mt-2 px-3 py-1 bg-blue-100 text-blue-700 rounded hover:bg-blue-200 text-xs font-semibold"
                      type="button"
                      onClick={() => handleAddBatch(item.id)}
                      disabled={loading}
                    >
                      + Add Batch
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
          <div className="flex justify-end gap-3 mt-8">
            <button
              type="button"
              onClick={onClose}
              disabled={loading}
              className="px-5 py-2 rounded bg-slate-100 text-slate-700 font-medium hover:bg-slate-200"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-6 py-2 rounded bg-green-600 text-white font-semibold hover:bg-green-700 flex items-center gap-2 disabled:opacity-50"
              disabled={loading}
            >
              {loading && <span className="animate-spin rounded-full h-4 w-4 border-b-2 border-white"></span>}
              Receive Stock
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
