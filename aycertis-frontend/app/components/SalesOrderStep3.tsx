import type { FC } from "react";

interface SalesOrderStep3Props {
  form: any;
  customers: any[];
  products: any[];
  batches: any[];
  loading: boolean;
  onSubmit: () => void;
}

const SalesOrderStep3: FC<SalesOrderStep3Props> = ({
  form,
  customers,
  products,
  batches,
  loading,
  onSubmit,
}) => {
  const customer = customers.find((c: any) => String(c.id) === String(form.customer_id));
  const totalAmount = (form.items || []).reduce(
    (sum: number, item: any) => sum + Number.parseFloat(item.unit_price || "0") * Number.parseFloat(item.quantity || "0"),
    0
  );

  return (
    <div>
      <h3 className="text-lg font-semibold mb-4 text-slate-800">Review & Submit</h3>
      <div className="grid grid-cols-2 gap-3 mb-6 bg-slate-50 p-4 rounded-xl text-sm">
        <div>
          <div className="text-slate-500">Customer</div>
          <div className="font-semibold text-slate-800">{customer ? customer.name : form.customer_id}</div>
        </div>
        <div>
          <div className="text-slate-500">Order Date</div>
          <div className="font-semibold text-slate-800">{form.order_date}</div>
        </div>
        <div>
          <div className="text-slate-500">Payment Due Date</div>
          <div className="font-semibold text-slate-800">{form.payment_due_date || "--"}</div>
        </div>
        <div>
          <div className="text-slate-500">Status / Payment</div>
          <div className="font-semibold text-slate-800">
            {form.status} / {form.payment_status}
          </div>
        </div>
        <div className="col-span-2">
          <div className="text-slate-500">Remarks</div>
          <div className="font-medium text-slate-800">{form.remarks || "--"}</div>
        </div>
      </div>

      <div>
        <div className="font-medium text-slate-800 mb-2">Items:</div>
        <div className="overflow-x-auto">
          <table className="min-w-full text-sm bg-white">
            <thead>
              <tr className="bg-slate-50">
                <th className="px-3 py-2 text-left font-semibold text-slate-800">Product</th>
                <th className="px-3 py-2 text-left font-semibold text-slate-800">Batch</th>
                <th className="px-3 py-2 text-left font-semibold text-slate-800">Qty</th>
                <th className="px-3 py-2 text-left font-semibold text-slate-800">Unit Price</th>
                <th className="px-3 py-2 text-left font-semibold text-slate-800">Subtotal</th>
              </tr>
            </thead>
            <tbody>
              {(form.items || []).map((item: any, idx: number) => {
                const product = products.find((p: any) => String(p.id) === String(item.product_id));
                const batch = batches.find((b: any) => String(b.id) === String(item.batch_id));
                const subtotal = (Number.parseFloat(item.unit_price || "0") * Number.parseFloat(item.quantity || "0")).toFixed(2);
                return (
                  <tr key={idx} className="border-b border-slate-100">
                    <td className="px-3 py-2 text-slate-800">{product ? product.name : item.product_id}</td>
                    <td className="px-3 py-2 text-slate-800">{batch ? batch.batch_number : item.batch_id}</td>
                    <td className="px-3 py-2 text-slate-800">{item.quantity}</td>
                    <td className="px-3 py-2 text-slate-800">₹{item.unit_price}</td>
                    <td className="px-3 py-2 text-slate-800 font-medium">₹{subtotal}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="flex justify-end mt-4 text-lg font-bold text-slate-800">
          Total: <span className="ml-2 text-green-700">₹{totalAmount.toFixed(2)}</span>
        </div>
      </div>

      <div className="flex justify-end mt-6">
        <button
          type="button"
          className="px-6 py-2 rounded bg-green-600 text-white font-semibold hover:bg-green-700 flex items-center gap-2 disabled:opacity-50"
          onClick={onSubmit}
          disabled={loading}
        >
          {loading && <span className="animate-spin rounded-full h-4 w-4 border-b-2 border-white"></span>}
          Submit
        </button>
      </div>
    </div>
  );
};

export default SalesOrderStep3;
