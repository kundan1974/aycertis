import { useEffect, useState } from "react"

interface ProductInventoryDetailModalProps {
  open: boolean
  onClose: () => void
  productId: number | null
}

export default function ProductInventoryDetailModal({ open, onClose, productId }: ProductInventoryDetailModalProps) {
  const [data, setData] = useState<any>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState("")

  useEffect(() => {
    if (!open || !productId) return
    setLoading(true)
    setError("")
    const token = localStorage.getItem("access_token")
    fetch(`/api/inventory/products/${productId}/inventory-stats/`, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then(res => res.ok ? res.json() : Promise.reject(res))
      .then(setData)
      .catch(() => setError("Could not load product stats"))
      .finally(() => setLoading(false))
  }, [open, productId])

  if (!open || !productId) return null

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 backdrop-blur-sm">
      <div className="bg-white rounded-2xl shadow-2xl border border-blue-100/50 w-full max-w-4xl p-8 relative max-h-[90vh] overflow-y-auto">
        <button
          className="absolute top-4 right-4 text-slate-400 hover:text-slate-600 text-2xl transition-colors duration-200"
          onClick={onClose}
          aria-label="Close"
        >
          ×
        </button>
        <h2 className="text-2xl font-bold text-slate-800 mb-6">Product Inventory Details</h2>
        {loading ? (
          <div className="py-16 text-center text-slate-400">Loading...</div>
        ) : error ? (
          <div className="py-16 text-center text-red-500 font-medium">{error}</div>
        ) : !data ? null : (
          <div>
            <div className="mb-6 grid grid-cols-1 md:grid-cols-2 gap-8">
              <div>
                <div className="font-bold text-lg text-blue-700 mb-1">{data.product.name}</div>
                <div className="text-slate-600">Category: {data.product.category}</div>
                <div className="text-slate-600">HSN Code: {data.product.hsn_code}</div>
                <div className="text-slate-600">Unit: {data.product.unit}</div>
              </div>
              <div className="space-y-1">
                <div>Current Stock: <span className="font-bold text-green-700">{data.current_stock}</span></div>
                <div>Last Quantity Ordered: <span className="font-bold">{data.last_quantity_ordered}</span></div>
                <div>Last Quantity Received: <span className="font-bold">{data.last_quantity_received}</span></div>
                <div>Total Quantity Ordered: <span className="font-bold">{data.total_quantity_ordered}</span></div>
                <div>Total Quantity Received: <span className="font-bold">{data.total_quantity_received}</span></div>
                <div>Total Quantity Sold: <span className="font-bold">{data.total_quantity_sold}</span></div>
              </div>
            </div>
            <div className="mb-8">
              <div className="font-semibold text-slate-700 mb-2">Batches</div>
              <div className="overflow-x-auto">
                <table className="min-w-full text-sm bg-white">
                  <thead>
                    <tr className="bg-slate-50">
                      <th className="px-3 py-2 text-left font-semibold text-slate-800">Batch #</th>
                      <th className="px-3 py-2 text-left font-semibold text-slate-800">Mfg Date</th>
                      <th className="px-3 py-2 text-left font-semibold text-slate-800">Exp Date</th>
                      <th className="px-3 py-2 text-left font-semibold text-slate-800">Qty</th>
                      <th className="px-3 py-2 text-left font-semibold text-slate-800">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.batches.length === 0 ? (
                      <tr><td colSpan={5} className="text-center text-slate-400 py-4">No batches</td></tr>
                    ) : data.batches.map((b: any, idx: number) => (
                      <tr key={idx} className="border-b border-slate-100">
                        <td className="px-3 py-2">{b.batch_number}</td>
                        <td className="px-3 py-2">{b.manufacture_date}</td>
                        <td className="px-3 py-2">{b.expiry_date}</td>
                        <td className="px-3 py-2">{b.quantity}</td>
                        <td className="px-3 py-2">{b.status}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
            <div className="mb-8">
              <div className="font-semibold text-slate-700 mb-2">Recent Inventory Transactions</div>
              <div className="overflow-x-auto">
                <table className="min-w-full text-sm bg-white">
                  <thead>
                    <tr className="bg-slate-50">
                      <th className="px-3 py-2 text-left font-semibold text-slate-800">Type</th>
                      <th className="px-3 py-2 text-left font-semibold text-slate-800">Batch</th>
                      <th className="px-3 py-2 text-left font-semibold text-slate-800">Qty</th>
                      <th className="px-3 py-2 text-left font-semibold text-slate-800">Date</th>
                      <th className="px-3 py-2 text-left font-semibold text-slate-800">Remarks</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.recent_transactions.length === 0 ? (
                      <tr><td colSpan={5} className="text-center text-slate-400 py-4">No transactions</td></tr>
                    ) : data.recent_transactions.map((t: any, idx: number) => (
                      <tr key={idx} className="border-b border-slate-100">
                        <td className="px-3 py-2">{t.transaction_type}</td>
                        <td className="px-3 py-2">{t.batch?.batch_number}</td>
                        <td className="px-3 py-2">{t.quantity}</td>
                        <td className="px-3 py-2">{t.date && new Date(t.date).toLocaleString()}</td>
                        <td className="px-3 py-2">{t.remarks}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
            <div className="mb-8 grid grid-cols-1 md:grid-cols-2 gap-8">
              <div>
                <div className="font-semibold text-slate-700 mb-2">Recent Purchase Orders</div>
                <ul className="space-y-2">
                  {data.recent_purchase_orders.length === 0 ? (
                    <li className="text-slate-400">No recent purchase orders</li>
                  ) : data.recent_purchase_orders.map((po: any) => (
                    <li key={po.id} className="bg-blue-50 rounded p-2">
                      <div className="font-semibold">PO#{po.id} - {po.order_date}</div>
                      <div className="text-xs text-slate-600">Status: {po.status}, Amount: ₹{po.total_amount}</div>
                    </li>
                  ))}
                </ul>
              </div>
              <div>
                <div className="font-semibold text-slate-700 mb-2">Recent Sale Orders</div>
                <ul className="space-y-2">
                  {data.recent_sale_orders.length === 0 ? (
                    <li className="text-slate-400">No recent sale orders</li>
                  ) : data.recent_sale_orders.map((so: any) => (
                    <li key={so.id} className="bg-green-50 rounded p-2">
                      <div className="font-semibold">SO#{so.id} - {so.order_date}</div>
                      <div className="text-xs text-slate-600">Status: {so.status}, Amount: ₹{so.total_amount}</div>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  )
} 