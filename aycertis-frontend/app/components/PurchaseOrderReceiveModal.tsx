import { useState } from "react"

interface PurchaseOrderReceiveModalProps {
  open: boolean
  onClose: () => void
  purchaseOrder: any
  onSuccess: () => void
}

export default function PurchaseOrderReceiveModal({ open, onClose, purchaseOrder, onSuccess }: PurchaseOrderReceiveModalProps) {
  const [batchData, setBatchData] = useState<any>({})
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState("")

  if (!open || !purchaseOrder) return null

  // Initialize batchData for each item if not present
  const items = purchaseOrder.items || []

  function handleBatchChange(itemId: number, batchIdx: number, field: string, value: string) {
    setBatchData((prev: any) => {
      const itemBatches = prev[itemId] ? [...prev[itemId]] : [{}]
      itemBatches[batchIdx] = { ...itemBatches[batchIdx], [field]: value }
      return { ...prev, [itemId]: itemBatches }
    })
  }

  function handleAddBatch(itemId: number) {
    setBatchData((prev: any) => {
      const itemBatches = prev[itemId] ? [...prev[itemId]] : []
      return { ...prev, [itemId]: [...itemBatches, {}] }
    })
  }

  function handleRemoveBatch(itemId: number, batchIdx: number) {
    setBatchData((prev: any) => {
      const itemBatches = prev[itemId] ? [...prev[itemId]] : []
      itemBatches.splice(batchIdx, 1)
      return { ...prev, [itemId]: itemBatches }
    })
  }

  async function handleSubmit() {
    setLoading(true)
    setError("")
    try {
      const itemsPayload = items.map((item: any) => ({
        purchase_order_item_id: item.id,
        batches: (batchData[item.id] || []).map((b: any) => ({
          batch_number: b.batch_number,
          manufacture_date: b.manufacture_date,
          expiry_date: b.expiry_date,
          quantity: Number(b.quantity),
        }))
      }))
      const token = localStorage.getItem("access_token")
      const res = await fetch(`/api/inventory/purchase-orders/${purchaseOrder.id}/receive/`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ items: itemsPayload }),
      })
      if (!res.ok) {
        const err = await res.json().catch(() => ({}))
        throw new Error(err.detail || err.message || "Failed to receive purchase order")
      }
      setLoading(false)
      onSuccess()
      onClose()
    } catch (err: any) {
      setError(err.message || "Could not receive purchase order")
      setLoading(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 backdrop-blur-sm">
      <div className="bg-white rounded-2xl shadow-2xl border border-blue-100/50 w-full max-w-3xl p-8 relative">
        <button
          className="absolute top-4 right-4 text-slate-400 hover:text-slate-600 text-2xl transition-colors duration-200"
          onClick={onClose}
          aria-label="Close"
          disabled={loading}
        >
          ×
        </button>
        <h2 className="text-2xl font-bold text-slate-800 mb-6">Receive Purchase Order</h2>
        {error && <div className="mb-4 text-red-600 font-medium text-center">{error}</div>}
        <div className="space-y-8 max-h-[60vh] overflow-y-auto pr-2">
          {items.map((item: any) => (
            <div key={item.id} className="border rounded-xl p-4 bg-slate-50">
              <div className="font-semibold text-blue-700 mb-2">{item.product?.name || item.product_id}</div>
              <div className="mb-2 text-slate-600">Ordered Qty: <span className="font-bold">{item.quantity}</span></div>
              <div className="space-y-4">
                {(batchData[item.id] || [{}]).map((batch: any, idx: number) => (
                  <div key={idx} className="flex gap-4 items-end border-b pb-2 mb-2">
                    <div className="flex-1">
                      <label className="block text-xs font-medium text-slate-700 mb-1">Batch Number</label>
                      <input
                        type="text"
                        className="w-full border border-blue-200/50 rounded px-3 py-2 bg-white text-slate-800"
                        value={batch.batch_number || ""}
                        onChange={e => handleBatchChange(item.id, idx, "batch_number", e.target.value)}
                        required
                      />
                    </div>
                    <div className="flex-1">
                      <label className="block text-xs font-medium text-slate-700 mb-1">Mfg Date</label>
                      <input
                        type="date"
                        className="w-full border border-blue-200/50 rounded px-3 py-2 bg-white text-slate-800"
                        value={batch.manufacture_date || ""}
                        onChange={e => handleBatchChange(item.id, idx, "manufacture_date", e.target.value)}
                        required
                      />
                    </div>
                    <div className="flex-1">
                      <label className="block text-xs font-medium text-slate-700 mb-1">Exp Date</label>
                      <input
                        type="date"
                        className="w-full border border-blue-200/50 rounded px-3 py-2 bg-white text-slate-800"
                        value={batch.expiry_date || ""}
                        onChange={e => handleBatchChange(item.id, idx, "expiry_date", e.target.value)}
                        required
                      />
                    </div>
                    <div className="flex-1">
                      <label className="block text-xs font-medium text-slate-700 mb-1">Quantity</label>
                      <input
                        type="number"
                        className="w-full border border-blue-200/50 rounded px-3 py-2 bg-white text-slate-800"
                        value={batch.quantity || ""}
                        onChange={e => handleBatchChange(item.id, idx, "quantity", e.target.value)}
                        required
                        min={1}
                        max={item.quantity}
                      />
                    </div>
                    <button
                      className="ml-2 px-2 py-1 text-xs bg-red-100 text-red-700 rounded hover:bg-red-200"
                      type="button"
                      onClick={() => handleRemoveBatch(item.id, idx)}
                      disabled={loading || (batchData[item.id]?.length || 1) <= 1}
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
          ))}
        </div>
        <div className="flex justify-end mt-8">
          <button
            className="px-6 py-2 rounded bg-green-600 text-white font-semibold hover:bg-green-700 flex items-center gap-2"
            onClick={handleSubmit}
            disabled={loading}
          >
            {loading && <span className="animate-spin rounded-full h-4 w-4 border-b-2 border-white"></span>}
            Receive
          </button>
        </div>
      </div>
    </div>
  )
} 