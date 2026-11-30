import type { ReactNode } from "react";

const STATUS_STYLES: Record<string, string> = {
  active: "bg-emerald-100 text-emerald-700",
  approved: "bg-emerald-100 text-emerald-700",
  paid: "bg-emerald-100 text-emerald-700",
  present: "bg-emerald-100 text-emerald-700",
  reimbursed: "bg-emerald-100 text-emerald-700",
  received: "bg-green-100 text-green-700",
  dispatched: "bg-green-100 text-green-700",
  issued: "bg-blue-100 text-blue-700",
  field_visit: "bg-blue-100 text-blue-700",
  finalized: "bg-blue-100 text-blue-700",
  partial: "bg-blue-100 text-blue-700",
  pending: "bg-amber-100 text-amber-700",
  partially_paid: "bg-amber-100 text-amber-700",
  half_day: "bg-amber-100 text-amber-700",
  on_leave: "bg-amber-100 text-amber-700",
  quarantined: "bg-amber-100 text-amber-700",
  overdue: "bg-red-100 text-red-700",
  expired: "bg-red-100 text-red-700",
  recalled: "bg-red-100 text-red-700",
  rejected: "bg-red-100 text-red-700",
  absent: "bg-red-100 text-red-700",
  cancelled: "bg-red-100 text-red-700",
  terminated: "bg-red-100 text-red-700",
  hospital: "bg-blue-100 text-blue-700",
  clinic: "bg-teal-100 text-teal-700",
  distributor: "bg-indigo-100 text-indigo-700",
  patient: "bg-purple-100 text-purple-700",
};

export function StatusBadge({ status, label }: { status?: string | null; label?: string }) {
  const key = (status || "").toLowerCase();
  const cls = STATUS_STYLES[key] || "bg-slate-100 text-slate-700";
  const text = label ?? (status ? status.replace(/_/g, " ") : "--");
  return <span className={`px-2.5 py-0.5 rounded-full text-xs font-semibold capitalize ${cls}`}>{text}</span>;
}

const WIDTH_CLASSES = {
  md: "max-w-md",
  lg: "max-w-lg",
  xl: "max-w-xl",
  "2xl": "max-w-2xl",
  "3xl": "max-w-3xl",
  "4xl": "max-w-4xl",
};

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title?: ReactNode;
  maxWidth?: keyof typeof WIDTH_CLASSES;
  printable?: boolean;
  disabled?: boolean;
  children: ReactNode;
}

export function Modal({
  open,
  onClose,
  title,
  maxWidth = "lg",
  printable = false,
  disabled = false,
  children,
}: ModalProps) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 backdrop-blur-sm p-4">
      <div
        className={`${printable ? "printable-document " : ""}bg-white text-slate-900 rounded-2xl shadow-2xl border border-blue-100/50 w-full ${WIDTH_CLASSES[maxWidth]} p-8 relative max-h-[92vh] overflow-y-auto`}
      >
        <button
          type="button"
          onClick={onClose}
          disabled={disabled}
          aria-label="Close"
          className="absolute top-4 right-4 text-slate-400 hover:text-slate-600 text-2xl transition-colors print:hidden disabled:opacity-40"
        >
          ×
        </button>
        {title && <h2 className="text-2xl font-bold text-slate-800 mb-5">{title}</h2>}
        {children}
      </div>
    </div>
  );
}

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  message: ReactNode;
  confirmLabel?: string;
  loading?: boolean;
  error?: string;
  onCancel: () => void;
  onConfirm: () => void;
}

export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = "Delete",
  loading = false,
  error,
  onCancel,
  onConfirm,
}: ConfirmDialogProps) {
  return (
    <Modal open={open} onClose={onCancel} title={title} maxWidth="md" disabled={loading}>
      <p className="text-sm text-slate-600 mb-4">{message}</p>
      {error && <div className="mb-4 p-2.5 rounded-lg bg-red-50 text-red-700 text-sm">{error}</div>}
      <div className="flex gap-3 mt-6">
        <button
          type="button"
          onClick={onCancel}
          disabled={loading}
          className="flex-1 py-2.5 bg-slate-100 text-slate-700 rounded-xl hover:bg-slate-200 font-medium"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={onConfirm}
          disabled={loading}
          className="flex-1 py-2.5 bg-red-600 text-white rounded-xl hover:bg-red-700 font-semibold disabled:opacity-50"
        >
          {loading ? "Working..." : confirmLabel}
        </button>
      </div>
    </Modal>
  );
}
