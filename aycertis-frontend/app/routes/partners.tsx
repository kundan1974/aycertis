import { useCallback, useEffect, useState } from "react";
import MainLayout from "../components/MainLayout";
import { ConfirmDialog, StatusBadge } from "../components/ui";
import { useAuth } from "../context/AuthContext";
import {
  apiFetch,
  getAccessToken,
  unwrapList,
  type Customer,
  type GstinLookupResult,
  type Manufacturer,
  type PincodeLookupResult,
} from "../lib/api";

const CUSTOMER_TYPES = [
  { value: "hospital", label: "Hospital" },
  { value: "clinic", label: "Clinic" },
  { value: "distributor", label: "Distributor" },
  { value: "patient", label: "Direct Patient" },
  { value: "retail", label: "Retail" },
  { value: "other", label: "Other" },
];

export default function Partners() {
  const { user } = useAuth();
  const isAdmin = user?.role === "admin";
  const canManageManufacturers = user?.role === "admin" || user?.role === "inventory_manager";
  const canManageCustomers = user?.role === "admin" || user?.role === "sales";

  const [activeTab, setActiveTab] = useState<"customers" | "manufacturers">("customers");
  const [search, setSearch] = useState("");
  const [customerTypeFilter, setCustomerTypeFilter] = useState("");

  const [manufacturers, setManufacturers] = useState<Manufacturer[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // Manufacturer modal state
  const [mfgModalOpen, setMfgModalOpen] = useState(false);
  const [editMfg, setEditMfg] = useState<Manufacturer | null>(null);
  const [mfgForm, setMfgForm] = useState({
    name: "",
    contact_person: "",
    phone: "",
    email: "",
    address: "",
    city: "",
    state_name: "",
    pincode: "",
    gstin: "",
    state_code: "",
    drug_license_number: "",
    gmp_certified: true,
  });

  // Customer modal state
  const [custModalOpen, setCustModalOpen] = useState(false);
  const [editCust, setEditCust] = useState<Customer | null>(null);
  const [custForm, setCustForm] = useState({
    name: "",
    customer_type: "hospital",
    contact_person: "",
    phone: "",
    email: "",
    address: "",
    city: "",
    state_name: "",
    pincode: "",
    gstin: "",
    state_code: "",
    drug_license_number: "",
    drug_license_expiry: "",
    credit_limit: "0",
    credit_days: "30",
  });

  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const [lookupBusy, setLookupBusy] = useState<"gstin" | "pincode" | null>(null);
  const [lookupNotice, setLookupNotice] = useState<{ tone: "success" | "info" | "error"; text: string } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{ kind: "manufacturer" | "customer"; id: number; name: string } | null>(null);
  const [deleteError, setDeleteError] = useState("");

  const fetchAll = useCallback(async () => {
    if (!getAccessToken()) return;
    setLoading(true);
    setError("");
    try {
      const [mfgData, custData] = await Promise.all([
        apiFetch<Manufacturer[] | { results: Manufacturer[] }>("/api/inventory/manufacturers/"),
        apiFetch<Customer[] | { results: Customer[] }>("/api/inventory/customers/"),
      ]);
      setManufacturers(unwrapList(mfgData));
      setCustomers(unwrapList(custData));
    } catch (err: any) {
      setError(err?.message || "Could not load partners");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchAll();
  }, [fetchAll]);

  function openNewManufacturer() {
    setEditMfg(null);
    setMfgForm({
      name: "",
      contact_person: "",
      phone: "",
      email: "",
      address: "",
      city: "",
      state_name: "",
      pincode: "",
      gstin: "",
      state_code: "",
      drug_license_number: "",
      gmp_certified: true,
    });
    setFormError("");
    setLookupNotice(null);
    setMfgModalOpen(true);
  }

  function openEditManufacturer(m: Manufacturer) {
    setEditMfg(m);
    setMfgForm({
      name: m.name || "",
      contact_person: m.contact_person || "",
      phone: m.phone || "",
      email: m.email || "",
      address: m.address || "",
      city: m.city || "",
      state_name: m.state_name || "",
      pincode: m.pincode || "",
      gstin: m.gstin || "",
      state_code: m.state_code || "",
      drug_license_number: m.drug_license_number || "",
      gmp_certified: m.gmp_certified ?? true,
    });
    setFormError("");
    setLookupNotice(null);
    setMfgModalOpen(true);
  }

  async function saveManufacturer(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setFormError("");
    try {
      if (editMfg) {
        await apiFetch(`/api/inventory/manufacturers/${editMfg.id}/`, { method: "PUT", body: mfgForm });
      } else {
        await apiFetch("/api/inventory/manufacturers/", { method: "POST", body: mfgForm });
      }
      setMfgModalOpen(false);
      fetchAll();
    } catch (err: any) {
      setFormError(err?.message || "Failed to save manufacturer");
    } finally {
      setSaving(false);
    }
  }

  function openNewCustomer() {
    setEditCust(null);
    setCustForm({
      name: "",
      customer_type: "hospital",
      contact_person: "",
      phone: "",
      email: "",
      address: "",
      city: "",
      state_name: "",
      pincode: "",
      gstin: "",
      state_code: "",
      drug_license_number: "",
      drug_license_expiry: "",
      credit_limit: "0",
      credit_days: "30",
    });
    setFormError("");
    setLookupNotice(null);
    setCustModalOpen(true);
  }

  function openEditCustomer(c: Customer) {
    setEditCust(c);
    setCustForm({
      name: c.name || "",
      customer_type: c.customer_type || "hospital",
      contact_person: c.contact_person || "",
      phone: c.phone || "",
      email: c.email || "",
      address: c.address || "",
      city: c.city || "",
      state_name: c.state_name || "",
      pincode: c.pincode || "",
      gstin: c.gstin || "",
      state_code: c.state_code || "",
      drug_license_number: c.drug_license_number || "",
      drug_license_expiry: c.drug_license_expiry || "",
      credit_limit: String(c.credit_limit ?? "0"),
      credit_days: String(c.credit_days ?? "30"),
    });
    setFormError("");
    setLookupNotice(null);
    setCustModalOpen(true);
  }

  async function handleGstinLookup(target: "customer" | "manufacturer") {
    const raw = (target === "customer" ? custForm.gstin : mfgForm.gstin).trim();
    if (!raw) {
      setLookupNotice({ tone: "error", text: "Enter a 15-character GSTIN first." });
      return;
    }
    setLookupBusy("gstin");
    setLookupNotice(null);
    try {
      const data = await apiFetch<GstinLookupResult>(`/api/billing/lookup/gstin/${encodeURIComponent(raw)}/`);
      if (target === "customer") {
        setCustForm((prev) => ({
          ...prev,
          gstin: data.gstin,
          state_code: data.state_code || prev.state_code,
          state_name: data.state_name || prev.state_name,
          name: data.trade_name || data.legal_name || prev.name,
          address: data.address || prev.address,
          city: data.city || prev.city,
          pincode: data.pincode || prev.pincode,
        }));
      } else {
        setMfgForm((prev) => ({
          ...prev,
          gstin: data.gstin,
          state_code: data.state_code || prev.state_code,
          state_name: data.state_name || prev.state_name,
          name: data.trade_name || data.legal_name || prev.name,
          address: data.address || prev.address,
          city: data.city || prev.city,
          pincode: data.pincode || prev.pincode,
        }));
      }
      if (data.live_lookup_configured) {
        const statusTag = data.taxpayer_status ? ` · GSTN Status: ${data.taxpayer_status}` : "";
        setLookupNotice({
          tone: data.taxpayer_status.toLowerCase() === "cancelled" ? "error" : "success",
          text: `Autofilled from ${data.source.toUpperCase()} (${data.state_name} · PAN ${data.pan}${statusTag}).`,
        });
      } else {
        setLookupNotice({
          tone: "info",
          text: `Valid GSTIN (${data.state_name} [${data.state_code}] · ${data.entity_type} · PAN ${data.pan}). Add GSP keys in .env to autofill legal name & address.`,
        });
      }
    } catch (err: any) {
      setLookupNotice({ tone: "error", text: err?.message || "GSTIN validation failed." });
    } finally {
      setLookupBusy(null);
    }
  }

  async function handlePincodeLookup(target: "customer" | "manufacturer") {
    const raw = (target === "customer" ? custForm.pincode : mfgForm.pincode).trim();
    if (!raw) {
      setLookupNotice({ tone: "error", text: "Enter a 6-digit Indian PIN code first." });
      return;
    }
    setLookupBusy("pincode");
    setLookupNotice(null);
    try {
      const data = await apiFetch<PincodeLookupResult>(`/api/billing/lookup/pincode/${encodeURIComponent(raw)}/`);
      if (target === "customer") {
        setCustForm((prev) => ({
          ...prev,
          pincode: data.pincode,
          city: data.city || prev.city,
          state_name: data.state_name || prev.state_name,
          state_code: data.state_code || prev.state_code,
        }));
      } else {
        setMfgForm((prev) => ({
          ...prev,
          pincode: data.pincode,
          city: data.city || prev.city,
          state_name: data.state_name || prev.state_name,
          state_code: data.state_code || prev.state_code,
        }));
      }
      setLookupNotice({
        tone: "success",
        text: `India Post PIN ${data.pincode}: ${data.city}, ${data.state_name}${data.state_code ? ` (GST State ${data.state_code})` : ""}.`,
      });
    } catch (err: any) {
      setLookupNotice({ tone: "error", text: err?.message || "PIN code lookup failed." });
    } finally {
      setLookupBusy(null);
    }
  }

  async function saveCustomer(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setFormError("");
    const payload = {
      ...custForm,
      drug_license_expiry: custForm.drug_license_expiry || null,
      credit_limit: Number(custForm.credit_limit || 0),
      credit_days: Number(custForm.credit_days || 0),
    };
    try {
      if (editCust) {
        await apiFetch(`/api/inventory/customers/${editCust.id}/`, { method: "PUT", body: payload });
      } else {
        await apiFetch("/api/inventory/customers/", { method: "POST", body: payload });
      }
      setCustModalOpen(false);
      fetchAll();
    } catch (err: any) {
      setFormError(err?.message || "Failed to save customer");
    } finally {
      setSaving(false);
    }
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    setSaving(true);
    setDeleteError("");
    const endpoint =
      deleteTarget.kind === "manufacturer"
        ? `/api/inventory/manufacturers/${deleteTarget.id}/`
        : `/api/inventory/customers/${deleteTarget.id}/`;
    try {
      await apiFetch(endpoint, { method: "DELETE" });
      setDeleteTarget(null);
      fetchAll();
    } catch (err: any) {
      setDeleteError(err?.message || "Failed to delete partner");
    } finally {
      setSaving(false);
    }
  }

  const todayISO = new Date().toISOString().slice(0, 10);

  const filteredCustomers = customers.filter((c) => {
    const q = search.trim().toLowerCase();
    const matchesQ =
      !q ||
      c.name.toLowerCase().includes(q) ||
      (c.gstin || "").toLowerCase().includes(q) ||
      (c.drug_license_number || "").toLowerCase().includes(q) ||
      (c.phone || "").toLowerCase().includes(q);
    const matchesType = !customerTypeFilter || c.customer_type === customerTypeFilter;
    return matchesQ && matchesType;
  });

  const filteredManufacturers = manufacturers.filter((m) => {
    const q = search.trim().toLowerCase();
    return (
      !q ||
      m.name.toLowerCase().includes(q) ||
      (m.gstin || "").toLowerCase().includes(q) ||
      (m.drug_license_number || "").toLowerCase().includes(q)
    );
  });

  return (
    <MainLayout active="partners">
      <div className="max-w-7xl mx-auto">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-8">
          <div>
            <h1 className="text-4xl font-bold bg-gradient-to-r from-slate-800 to-blue-700 bg-clip-text text-transparent">
              Partners & Patients
            </h1>
            <p className="text-slate-600 mt-2">
              Manage hospitals, clinics, distributors, direct patients, and contract manufacturers.
            </p>
          </div>
          {activeTab === "customers" && canManageCustomers && (
            <button
              onClick={openNewCustomer}
              className="px-6 py-3 bg-gradient-to-r from-blue-500 to-green-500 text-white rounded-xl shadow-lg hover:from-blue-600 hover:to-green-600 font-semibold"
            >
              + Add Customer / Patient
            </button>
          )}
          {activeTab === "manufacturers" && canManageManufacturers && (
            <button
              onClick={openNewManufacturer}
              className="px-6 py-3 bg-gradient-to-r from-blue-500 to-green-500 text-white rounded-xl shadow-lg hover:from-blue-600 hover:to-green-600 font-semibold"
            >
              + Add Manufacturer
            </button>
          )}
        </div>

        {/* Tabs */}
        <div className="flex gap-2 mb-6">
          <button
            className={`px-6 py-3 rounded-t-xl font-semibold border-b-2 transition-all ${
              activeTab === "customers"
                ? "bg-gradient-to-r from-blue-100 to-green-100 text-blue-700 border-blue-500 shadow"
                : "bg-white/70 text-slate-600 border-transparent hover:bg-blue-50"
            }`}
            onClick={() => setActiveTab("customers")}
          >
            Customers & Patients ({customers.length})
          </button>
          <button
            className={`px-6 py-3 rounded-t-xl font-semibold border-b-2 transition-all ${
              activeTab === "manufacturers"
                ? "bg-gradient-to-r from-blue-100 to-green-100 text-blue-700 border-blue-500 shadow"
                : "bg-white/70 text-slate-600 border-transparent hover:bg-blue-50"
            }`}
            onClick={() => setActiveTab("manufacturers")}
          >
            Contract Manufacturers ({manufacturers.length})
          </button>
        </div>

        {/* Search & Filter */}
        <div className="bg-white/70 backdrop-blur-sm rounded-2xl shadow-lg border border-blue-100/50 p-6 mb-6 grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-sm font-medium text-slate-600 mb-1">Search</label>
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by name, GSTIN, Drug License #, or phone..."
              className="w-full px-4 py-2.5 border border-blue-200/50 rounded-xl bg-white text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-400"
            />
          </div>
          {activeTab === "customers" && (
            <div>
              <label className="block text-sm font-medium text-slate-600 mb-1">Customer Type</label>
              <select
                value={customerTypeFilter}
                onChange={(e) => setCustomerTypeFilter(e.target.value)}
                className="w-full px-4 py-2.5 border border-blue-200/50 rounded-xl bg-white text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-400"
              >
                <option value="">All Types</option>
                {CUSTOMER_TYPES.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {error && <div className="mb-4 p-4 bg-red-50 border border-red-200 rounded-xl text-red-700">{error}</div>}

        {/* Table */}
        <div className="bg-white/70 backdrop-blur-sm rounded-2xl shadow-lg border border-blue-100/50 overflow-hidden">
          <div className="overflow-x-auto">
            {activeTab === "customers" ? (
              <table className="min-w-full text-sm">
                <thead>
                  <tr className="bg-gradient-to-r from-slate-50/80 to-blue-50/80">
                    <th className="px-4 py-3 text-left font-semibold text-slate-600">Name</th>
                    <th className="px-4 py-3 text-left font-semibold text-slate-600">Type</th>
                    <th className="px-4 py-3 text-left font-semibold text-slate-600">Contact</th>
                    <th className="px-4 py-3 text-left font-semibold text-slate-600">GSTIN / State</th>
                    <th className="px-4 py-3 text-left font-semibold text-slate-600">Drug License</th>
                    <th className="px-4 py-3 text-left font-semibold text-slate-600">Credit Terms</th>
                    <th className="px-4 py-3 text-left font-semibold text-slate-600">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loading ? (
                    <tr><td colSpan={7} className="px-4 py-8 text-center text-slate-500">Loading...</td></tr>
                  ) : filteredCustomers.length === 0 ? (
                    <tr><td colSpan={7} className="px-4 py-8 text-center text-slate-500">No customers found</td></tr>
                  ) : (
                    filteredCustomers.map((c) => {
                      const dlExpired = c.drug_license_expiry && c.drug_license_expiry < todayISO;
                      return (
                        <tr key={c.id} className="hover:bg-blue-50/30">
                          <td className="px-4 py-3">
                            <div className="font-semibold text-slate-800">{c.name}</div>
                            <div className="text-xs text-slate-500">{c.address || "--"}</div>
                          </td>
                          <td className="px-4 py-3">
                            <StatusBadge status={c.customer_type} />
                          </td>
                          <td className="px-4 py-3">
                            <div className="text-slate-700">{c.contact_person || "--"}</div>
                            <div className="text-xs text-slate-500">{c.phone || c.email || "--"}</div>
                          </td>
                          <td className="px-4 py-3 font-mono text-xs text-slate-700">
                            <div>{c.gstin || "--"}</div>
                            {(c.state_code || c.pincode) && (
                              <div className="text-slate-500">
                                {c.state_code ? `State ${c.state_code}` : ""}
                                {c.state_code && c.pincode ? " · " : ""}
                                {c.pincode ? `PIN ${c.pincode}` : ""}
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-3 text-xs">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="font-mono text-slate-700">{c.drug_license_number || "--"}</span>
                              {c.drug_license_number && (
                                <a
                                  href="https://statedrugs.gov.in/"
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-[11px] font-sans text-blue-600 hover:underline"
                                  title="Verify Drug License on CDSCO ONDLS portal"
                                >
                                  Verify ↗
                                </a>
                              )}
                            </div>
                            {c.drug_license_expiry && (
                              <span className={`inline-block mt-0.5 px-2 py-0.5 rounded-full ${dlExpired ? "bg-red-100 text-red-700 font-semibold" : "bg-green-50 text-green-700"}`}>
                                {dlExpired ? `Expired ${c.drug_license_expiry}` : `Valid till ${c.drug_license_expiry}`}
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-xs text-slate-700">
                            <div>Limit: ₹{Number(c.credit_limit || 0).toLocaleString("en-IN")}</div>
                            <div className="text-slate-500">Net {c.credit_days ?? 30} days</div>
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex gap-1.5">
                              {canManageCustomers && (
                                <button
                                  onClick={() => openEditCustomer(c)}
                                  className="px-3 py-1 bg-green-100 text-green-700 rounded-md hover:bg-green-200 text-xs font-semibold"
                                >
                                  Edit
                                </button>
                              )}
                              {isAdmin && (
                                <button
                                  onClick={() => {
                                    setDeleteTarget({ kind: "customer", id: c.id, name: c.name });
                                    setDeleteError("");
                                  }}
                                  className="px-3 py-1 bg-red-100 text-red-700 rounded-md hover:bg-red-200 text-xs font-semibold"
                                >
                                  Delete
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            ) : (
              <table className="min-w-full text-sm">
                <thead>
                  <tr className="bg-gradient-to-r from-slate-50/80 to-blue-50/80">
                    <th className="px-4 py-3 text-left font-semibold text-slate-600">Manufacturer</th>
                    <th className="px-4 py-3 text-left font-semibold text-slate-600">Contact</th>
                    <th className="px-4 py-3 text-left font-semibold text-slate-600">GSTIN / State</th>
                    <th className="px-4 py-3 text-left font-semibold text-slate-600">Mfg Drug License</th>
                    <th className="px-4 py-3 text-left font-semibold text-slate-600">GMP</th>
                    <th className="px-4 py-3 text-left font-semibold text-slate-600">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loading ? (
                    <tr><td colSpan={6} className="px-4 py-8 text-center text-slate-500">Loading...</td></tr>
                  ) : filteredManufacturers.length === 0 ? (
                    <tr><td colSpan={6} className="px-4 py-8 text-center text-slate-500">No manufacturers found</td></tr>
                  ) : (
                    filteredManufacturers.map((m) => (
                      <tr key={m.id} className="hover:bg-blue-50/30">
                        <td className="px-4 py-3">
                          <div className="font-semibold text-slate-800">{m.name}</div>
                          <div className="text-xs text-slate-500">{m.address || "--"}</div>
                        </td>
                        <td className="px-4 py-3">
                          <div className="text-slate-700">{m.contact_person || "--"}</div>
                          <div className="text-xs text-slate-500">{m.phone || m.email || "--"}</div>
                        </td>
                        <td className="px-4 py-3 font-mono text-xs text-slate-700">
                          <div>{m.gstin || "--"}</div>
                          {(m.state_code || m.pincode) && (
                            <div className="text-slate-500">
                              {m.state_code ? `State ${m.state_code}` : ""}
                              {m.state_code && m.pincode ? " · " : ""}
                              {m.pincode ? `PIN ${m.pincode}` : ""}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 font-mono text-xs text-slate-700">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span>{m.drug_license_number || "--"}</span>
                            {m.drug_license_number && (
                              <a
                                href="https://statedrugs.gov.in/"
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-[11px] font-sans text-blue-600 hover:underline"
                                title="Verify Drug License on CDSCO ONDLS portal"
                              >
                                Verify ↗
                              </a>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <span className={`px-2.5 py-1 rounded-full text-xs font-medium ${m.gmp_certified ? "bg-green-100 text-green-700" : "bg-amber-100 text-amber-700"}`}>
                            {m.gmp_certified ? "WHO-GMP" : "Unverified"}
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex gap-1.5">
                            {canManageManufacturers && (
                              <button
                                onClick={() => openEditManufacturer(m)}
                                className="px-3 py-1 bg-green-100 text-green-700 rounded-md hover:bg-green-200 text-xs font-semibold"
                              >
                                Edit
                              </button>
                            )}
                            {isAdmin && (
                              <button
                                onClick={() => {
                                  setDeleteTarget({ kind: "manufacturer", id: m.id, name: m.name });
                                  setDeleteError("");
                                }}
                                className="px-3 py-1 bg-red-100 text-red-700 rounded-md hover:bg-red-200 text-xs font-semibold"
                              >
                                Delete
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            )}
          </div>
        </div>
      </div>

      {/* Manufacturer Create/Edit Modal */}
      {mfgModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 backdrop-blur-sm p-4">
          <div className="bg-white text-slate-900 rounded-2xl shadow-2xl w-full max-w-xl p-8 relative max-h-[90vh] overflow-y-auto">
            <button onClick={() => setMfgModalOpen(false)} className="absolute top-4 right-4 text-slate-400 text-2xl">×</button>
            <h2 className="text-2xl font-bold text-slate-800 mb-5">
              {editMfg ? "Edit Manufacturer" : "Add Contract Manufacturer"}
            </h2>
            {formError && <div className="mb-4 p-3 rounded-lg bg-red-50 text-red-700 text-sm">{formError}</div>}
            {lookupNotice && (
              <div
                className={`mb-4 p-3 rounded-lg text-xs font-medium ${
                  lookupNotice.tone === "success"
                    ? "bg-emerald-50 text-emerald-800 border border-emerald-200"
                    : lookupNotice.tone === "error"
                      ? "bg-red-50 text-red-700 border border-red-200"
                      : "bg-blue-50 text-blue-800 border border-blue-200"
                }`}
              >
                {lookupNotice.text}
              </div>
            )}
            <form onSubmit={saveManufacturer} className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">GSTIN (Verify & Autofill)</label>
                <div className="flex gap-2">
                  <input
                    value={mfgForm.gstin}
                    onChange={(e) => setMfgForm({ ...mfgForm, gstin: e.target.value.toUpperCase() })}
                    placeholder="e.g. 24AAICZ3456F1Z7"
                    maxLength={15}
                    className="flex-1 px-3 py-2 border rounded-lg font-mono uppercase"
                  />
                  <button
                    type="button"
                    disabled={lookupBusy !== null}
                    onClick={() => handleGstinLookup("manufacturer")}
                    className="px-4 py-2 rounded-lg bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap"
                  >
                    {lookupBusy === "gstin" ? "Fetching..." : "Fetch GSTIN"}
                  </button>
                </div>
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Manufacturer Name *</label>
                <input required value={mfgForm.name} onChange={(e) => setMfgForm({ ...mfgForm, name: e.target.value })} className="w-full px-3 py-2 border rounded-lg" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Contact Person</label>
                  <input value={mfgForm.contact_person} onChange={(e) => setMfgForm({ ...mfgForm, contact_person: e.target.value })} className="w-full px-3 py-2 border rounded-lg" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Phone</label>
                  <input value={mfgForm.phone} onChange={(e) => setMfgForm({ ...mfgForm, phone: e.target.value })} className="w-full px-3 py-2 border rounded-lg" />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Email</label>
                  <input type="email" value={mfgForm.email} onChange={(e) => setMfgForm({ ...mfgForm, email: e.target.value })} className="w-full px-3 py-2 border rounded-lg" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Mfg Drug License #</label>
                  <input value={mfgForm.drug_license_number} onChange={(e) => setMfgForm({ ...mfgForm, drug_license_number: e.target.value })} className="w-full px-3 py-2 border rounded-lg" />
                </div>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">PIN Code</label>
                  <div className="flex gap-1">
                    <input
                      maxLength={6}
                      placeholder="400093"
                      value={mfgForm.pincode}
                      onChange={(e) => setMfgForm({ ...mfgForm, pincode: e.target.value })}
                      className="w-full px-2.5 py-2 border rounded-lg font-mono text-sm"
                    />
                    <button
                      type="button"
                      disabled={lookupBusy !== null}
                      onClick={() => handlePincodeLookup("manufacturer")}
                      className="px-2.5 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold whitespace-nowrap"
                      title="Autofill City & State from India Post"
                    >
                      {lookupBusy === "pincode" ? "..." : "PIN"}
                    </button>
                  </div>
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">City</label>
                  <input value={mfgForm.city} onChange={(e) => setMfgForm({ ...mfgForm, city: e.target.value })} className="w-full px-3 py-2 border rounded-lg" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">State Code</label>
                  <input maxLength={2} placeholder="e.g. 27" value={mfgForm.state_code} onChange={(e) => setMfgForm({ ...mfgForm, state_code: e.target.value })} className="w-full px-3 py-2 border rounded-lg font-mono" />
                </div>
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Address</label>
                <textarea rows={2} value={mfgForm.address} onChange={(e) => setMfgForm({ ...mfgForm, address: e.target.value })} className="w-full px-3 py-2 border rounded-lg" />
              </div>
              <label className="flex items-center gap-2 text-sm text-slate-700">
                <input type="checkbox" checked={mfgForm.gmp_certified} onChange={(e) => setMfgForm({ ...mfgForm, gmp_certified: e.target.checked })} />
                WHO-GMP Certified Facility
              </label>
              <div className="flex justify-end gap-3 pt-4">
                <button type="button" onClick={() => setMfgModalOpen(false)} className="px-4 py-2 rounded-lg bg-slate-100 text-slate-700">Cancel</button>
                <button type="submit" disabled={saving} className="px-5 py-2 rounded-lg bg-blue-600 text-white font-semibold hover:bg-blue-700 disabled:opacity-50">
                  {saving ? "Saving..." : "Save"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Customer / Patient Create/Edit Modal */}
      {custModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 backdrop-blur-sm p-4">
          <div className="bg-white text-slate-900 rounded-2xl shadow-2xl w-full max-w-xl p-8 relative max-h-[90vh] overflow-y-auto">
            <button onClick={() => setCustModalOpen(false)} className="absolute top-4 right-4 text-slate-400 text-2xl">×</button>
            <h2 className="text-2xl font-bold text-slate-800 mb-5">
              {editCust ? "Edit Customer / Patient" : "Add Customer / Direct Patient"}
            </h2>
            {formError && <div className="mb-4 p-3 rounded-lg bg-red-50 text-red-700 text-sm">{formError}</div>}
            {lookupNotice && (
              <div
                className={`mb-4 p-3 rounded-lg text-xs font-medium ${
                  lookupNotice.tone === "success"
                    ? "bg-emerald-50 text-emerald-800 border border-emerald-200"
                    : lookupNotice.tone === "error"
                      ? "bg-red-50 text-red-700 border border-red-200"
                      : "bg-blue-50 text-blue-800 border border-blue-200"
                }`}
              >
                {lookupNotice.text}
              </div>
            )}
            <form onSubmit={saveCustomer} className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">GSTIN (B2B — Verify & Autofill)</label>
                <div className="flex gap-2">
                  <input
                    value={custForm.gstin}
                    onChange={(e) => setCustForm({ ...custForm, gstin: e.target.value.toUpperCase() })}
                    placeholder="e.g. 29AAACA9988H1Z1"
                    maxLength={15}
                    className="flex-1 px-3 py-2 border rounded-lg font-mono uppercase"
                  />
                  <button
                    type="button"
                    disabled={lookupBusy !== null}
                    onClick={() => handleGstinLookup("customer")}
                    className="px-4 py-2 rounded-lg bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap"
                  >
                    {lookupBusy === "gstin" ? "Fetching..." : "Fetch GSTIN"}
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Name *</label>
                  <input required value={custForm.name} onChange={(e) => setCustForm({ ...custForm, name: e.target.value })} className="w-full px-3 py-2 border rounded-lg" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Type *</label>
                  <select value={custForm.customer_type} onChange={(e) => setCustForm({ ...custForm, customer_type: e.target.value })} className="w-full px-3 py-2 border rounded-lg">
                    {CUSTOMER_TYPES.map((t) => (
                      <option key={t.value} value={t.value}>{t.label}</option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Contact Person</label>
                  <input value={custForm.contact_person} onChange={(e) => setCustForm({ ...custForm, contact_person: e.target.value })} className="w-full px-3 py-2 border rounded-lg" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Phone</label>
                  <input value={custForm.phone} onChange={(e) => setCustForm({ ...custForm, phone: e.target.value })} className="w-full px-3 py-2 border rounded-lg" />
                </div>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">PIN Code (for EWB)</label>
                  <div className="flex gap-1">
                    <input
                      maxLength={6}
                      placeholder="560001"
                      value={custForm.pincode}
                      onChange={(e) => setCustForm({ ...custForm, pincode: e.target.value })}
                      className="w-full px-2.5 py-2 border rounded-lg font-mono text-sm"
                    />
                    <button
                      type="button"
                      disabled={lookupBusy !== null}
                      onClick={() => handlePincodeLookup("customer")}
                      className="px-2.5 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold whitespace-nowrap"
                      title="Autofill City & State from India Post"
                    >
                      {lookupBusy === "pincode" ? "..." : "PIN"}
                    </button>
                  </div>
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">City</label>
                  <input value={custForm.city} onChange={(e) => setCustForm({ ...custForm, city: e.target.value })} className="w-full px-3 py-2 border rounded-lg" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">State Code</label>
                  <input maxLength={2} placeholder="27" value={custForm.state_code} onChange={(e) => setCustForm({ ...custForm, state_code: e.target.value })} className="w-full px-3 py-2 border rounded-lg font-mono" />
                </div>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Email</label>
                  <input type="email" value={custForm.email} onChange={(e) => setCustForm({ ...custForm, email: e.target.value })} className="w-full px-3 py-2 border rounded-lg" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Drug License #</label>
                  <input value={custForm.drug_license_number} onChange={(e) => setCustForm({ ...custForm, drug_license_number: e.target.value })} className="w-full px-3 py-2 border rounded-lg" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">DL Expiry</label>
                  <input type="date" value={custForm.drug_license_expiry} onChange={(e) => setCustForm({ ...custForm, drug_license_expiry: e.target.value })} className="w-full px-3 py-2 border rounded-lg" />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Credit Limit (₹)</label>
                  <input type="number" min={0} step="0.01" value={custForm.credit_limit} onChange={(e) => setCustForm({ ...custForm, credit_limit: e.target.value })} className="w-full px-3 py-2 border rounded-lg" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Credit Days</label>
                  <input type="number" min={0} value={custForm.credit_days} onChange={(e) => setCustForm({ ...custForm, credit_days: e.target.value })} className="w-full px-3 py-2 border rounded-lg" />
                </div>
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Address</label>
                <textarea rows={2} value={custForm.address} onChange={(e) => setCustForm({ ...custForm, address: e.target.value })} className="w-full px-3 py-2 border rounded-lg" />
              </div>
              <div className="flex justify-end gap-3 pt-4">
                <button type="button" onClick={() => setCustModalOpen(false)} className="px-4 py-2 rounded-lg bg-slate-100 text-slate-700">Cancel</button>
                <button type="submit" disabled={saving} className="px-5 py-2 rounded-lg bg-blue-600 text-white font-semibold hover:bg-blue-700 disabled:opacity-50">
                  {saving ? "Saving..." : "Save"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={!!deleteTarget}
        title={`Delete ${deleteTarget?.kind === "manufacturer" ? "Manufacturer" : "Customer"}`}
        message={
          <>
            Are you sure you want to delete{" "}
            <span className="font-semibold text-red-600">{deleteTarget?.name}</span>?
          </>
        }
        loading={saving}
        error={deleteError}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={confirmDelete}
      />
    </MainLayout>
  );
}
