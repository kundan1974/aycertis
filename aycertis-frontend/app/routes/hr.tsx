import { useCallback, useEffect, useState } from "react";
import MainLayout from "../components/MainLayout";
import { StatusBadge } from "../components/ui";
import { useAuth } from "../context/AuthContext";
import {
  apiFetch,
  getAccessToken,
  unwrapList,
  type AttendanceRecord,
  type CompanyProfile,
  type Employee,
  type ExpenseClaim,
  type IfscLookupResult,
  type LeaveRequest,
  type Payslip,
} from "../lib/api";

type HrTab = "employees" | "attendance" | "leaves" | "expenses" | "payroll";

const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

const EMPTY_EMP = {
  employee_code: "",
  first_name: "",
  last_name: "",
  email: "",
  phone: "",
  department: "",
  designation: "",
  territory: "",
  employment_type: "full_time",
  date_of_joining: new Date().toISOString().slice(0, 10),
  status: "active",
  basic_salary: "20000",
  hra: "8000",
  da_allowance: "2000",
  conveyance_allowance: "2000",
  special_allowance: "0",
  pf_applicable: true,
  esi_applicable: false,
  professional_tax: "200",
  tds_monthly: "0",
  pan_number: "",
  uan_number: "",
  esic_number: "",
  bank_name: "",
  bank_account_number: "",
  bank_ifsc: "",
  annual_cl_quota: "12",
  annual_sl_quota: "8",
  annual_el_quota: "15",
};

export default function HRPage() {
  const { user } = useAuth();
  const isHR = user?.role === "admin" || user?.role === "hr";
  const isAdmin = user?.role === "admin";

  const [activeTab, setActiveTab] = useState<HrTab>("employees");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [banner, setBanner] = useState("");

  const [company, setCompany] = useState<CompanyProfile | null>(null);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [myProfile, setMyProfile] = useState<Employee | null>(null);
  const [attendance, setAttendance] = useState<AttendanceRecord[]>([]);
  const [leaves, setLeaves] = useState<LeaveRequest[]>([]);
  const [expenses, setExpenses] = useState<ExpenseClaim[]>([]);
  const [payslips, setPayslips] = useState<Payslip[]>([]);

  // Employee modal
  const [empModalOpen, setEmpModalOpen] = useState(false);
  const [editEmp, setEditEmp] = useState<Employee | null>(null);
  const [empForm, setEmpForm] = useState(EMPTY_EMP);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const [ifscBusy, setIfscBusy] = useState(false);
  const [ifscNotice, setIfscNotice] = useState("");

  // Attendance modal
  const [attModalOpen, setAttModalOpen] = useState(false);
  const [attForm, setAttForm] = useState({
    employee_id: "",
    date: new Date().toISOString().slice(0, 10),
    status: "present",
    check_in_time: "09:30",
    check_out_time: "18:30",
    location_note: "",
    remarks: "",
  });

  // Leave modal
  const [leaveModalOpen, setLeaveModalOpen] = useState(false);
  const [leaveForm, setLeaveForm] = useState({
    employee_id: "",
    leave_type: "CL",
    start_date: new Date().toISOString().slice(0, 10),
    end_date: new Date().toISOString().slice(0, 10),
    is_half_day: false,
    reason: "",
  });

  // Expense modal
  const [expModalOpen, setExpModalOpen] = useState(false);
  const [expForm, setExpForm] = useState({
    employee_id: "",
    claim_date: new Date().toISOString().slice(0, 10),
    category: "travel",
    amount: "",
    description: "",
    bill_reference: "",
  });

  // Payroll run modal & Pay modal & Printable Payslip modal
  const now = new Date();
  const [runPayrollOpen, setRunPayrollOpen] = useState(false);
  const [payrollYear, setPayrollYear] = useState(String(now.getFullYear()));
  const [payrollMonth, setPayrollMonth] = useState(String(now.getMonth() + 1));
  const [paySlipTarget, setPaySlipTarget] = useState<Payslip | null>(null);
  const [payRef, setPayRef] = useState("");
  const [viewPayslip, setViewPayslip] = useState<Payslip | null>(null);

  const fetchAll = useCallback(async () => {
    if (!getAccessToken() || !user) return;
    setLoading(true);
    setError("");
    try {
      const promises: Promise<any>[] = [
        apiFetch<AttendanceRecord[] | { results: AttendanceRecord[] }>("/api/hr/attendance/"),
        apiFetch<LeaveRequest[] | { results: LeaveRequest[] }>("/api/hr/leaves/"),
        apiFetch<ExpenseClaim[] | { results: ExpenseClaim[] }>("/api/hr/expenses/"),
        apiFetch<Payslip[] | { results: Payslip[] }>("/api/hr/payslips/"),
      ];
      if (isHR) {
        promises.push(apiFetch<Employee[] | { results: Employee[] }>("/api/hr/employees/"));
      } else {
        promises.push(apiFetch<Employee>("/api/hr/employees/me/").catch(() => null));
      }
      promises.push(apiFetch<CompanyProfile>("/api/billing/company-profile/").catch(() => null));

      const [attRes, lvRes, expRes, slipRes, empRes, compRes] = await Promise.all(promises);
      setAttendance(unwrapList(attRes));
      setLeaves(unwrapList(lvRes));
      setExpenses(unwrapList(expRes));
      setPayslips(unwrapList(slipRes));
      if (isHR) {
        setEmployees(unwrapList(empRes));
      } else {
        setMyProfile(empRes);
      }
      setCompany(compRes);
    } catch (err: any) {
      setError(err?.message || "Failed to load HR data");
    } finally {
      setLoading(false);
    }
  }, [user, isHR]);

  useEffect(() => {
    fetchAll();
  }, [fetchAll]);

  function openNewEmp() {
    setEditEmp(null);
    setEmpForm(EMPTY_EMP);
    setFormError("");
    setIfscNotice("");
    setEmpModalOpen(true);
  }

  function openEditEmp(e: Employee) {
    setEditEmp(e);
    setEmpForm({
      employee_code: e.employee_code,
      first_name: e.first_name,
      last_name: e.last_name || "",
      email: e.email || "",
      phone: e.phone || "",
      department: e.department || "",
      designation: e.designation || "",
      territory: e.territory || "",
      employment_type: e.employment_type || "full_time",
      date_of_joining: e.date_of_joining,
      status: e.status,
      basic_salary: e.basic_salary,
      hra: e.hra,
      da_allowance: e.da_allowance,
      conveyance_allowance: e.conveyance_allowance,
      special_allowance: e.special_allowance,
      pf_applicable: e.pf_applicable,
      esi_applicable: e.esi_applicable,
      professional_tax: e.professional_tax,
      tds_monthly: e.tds_monthly,
      pan_number: e.pan_number || "",
      uan_number: e.uan_number || "",
      esic_number: e.esic_number || "",
      bank_name: e.bank_name || "",
      bank_account_number: e.bank_account_number || "",
      bank_ifsc: e.bank_ifsc || "",
      annual_cl_quota: String(e.annual_cl_quota),
      annual_sl_quota: String(e.annual_sl_quota),
      annual_el_quota: String(e.annual_el_quota),
    });
    setFormError("");
    setIfscNotice("");
    setEmpModalOpen(true);
  }

  async function handleEmpIfscLookup() {
    const ifsc = empForm.bank_ifsc.trim().toUpperCase();
    if (!ifsc) {
      setFormError("Enter an 11-character IFSC code first.");
      return;
    }
    setIfscBusy(true);
    setFormError("");
    setIfscNotice("");
    try {
      const data = await apiFetch<IfscLookupResult>(`/api/billing/lookup/ifsc/${encodeURIComponent(ifsc)}/`);
      setEmpForm((prev) => ({
        ...prev,
        bank_ifsc: data.ifsc,
        bank_name: `${data.bank_name}${data.branch ? ` (${data.branch})` : ""}`,
      }));
      setIfscNotice(`RBI IFSC verified: ${data.bank_name}, ${data.branch}, ${data.city}`);
    } catch (err: any) {
      setFormError(err?.message || "IFSC lookup failed");
    } finally {
      setIfscBusy(false);
    }
  }

  async function saveEmployee(ev: React.FormEvent) {
    ev.preventDefault();
    setSaving(true);
    setFormError("");
    const payload = {
      ...empForm,
      basic_salary: Number(empForm.basic_salary || 0),
      hra: Number(empForm.hra || 0),
      da_allowance: Number(empForm.da_allowance || 0),
      conveyance_allowance: Number(empForm.conveyance_allowance || 0),
      special_allowance: Number(empForm.special_allowance || 0),
      professional_tax: Number(empForm.professional_tax || 0),
      tds_monthly: Number(empForm.tds_monthly || 0),
      annual_cl_quota: Number(empForm.annual_cl_quota || 12),
      annual_sl_quota: Number(empForm.annual_sl_quota || 8),
      annual_el_quota: Number(empForm.annual_el_quota || 15),
    };
    try {
      if (editEmp) {
        await apiFetch(`/api/hr/employees/${editEmp.id}/`, { method: "PATCH", body: payload });
      } else {
        await apiFetch("/api/hr/employees/", { method: "POST", body: payload });
      }
      setEmpModalOpen(false);
      fetchAll();
    } catch (err: any) {
      setFormError(err?.message || "Failed to save employee");
    } finally {
      setSaving(false);
    }
  }

  async function submitAttendance(ev: React.FormEvent) {
    ev.preventDefault();
    setSaving(true);
    setFormError("");
    const body: Record<string, unknown> = {
      date: attForm.date,
      status: attForm.status,
      check_in_time: attForm.check_in_time || null,
      check_out_time: attForm.check_out_time || null,
      location_note: attForm.location_note,
      remarks: attForm.remarks,
    };
    if (isHR && attForm.employee_id) body.employee_id = Number(attForm.employee_id);
    try {
      await apiFetch("/api/hr/attendance/", { method: "POST", body });
      setAttModalOpen(false);
      fetchAll();
    } catch (err: any) {
      setFormError(err?.message || "Failed to save attendance");
    } finally {
      setSaving(false);
    }
  }

  async function submitLeave(ev: React.FormEvent) {
    ev.preventDefault();
    setSaving(true);
    setFormError("");
    const body: Record<string, unknown> = {
      leave_type: leaveForm.leave_type,
      start_date: leaveForm.start_date,
      end_date: leaveForm.is_half_day ? leaveForm.start_date : leaveForm.end_date,
      is_half_day: leaveForm.is_half_day,
      reason: leaveForm.reason,
    };
    if (isHR && leaveForm.employee_id) body.employee_id = Number(leaveForm.employee_id);
    try {
      await apiFetch("/api/hr/leaves/", { method: "POST", body });
      setLeaveModalOpen(false);
      fetchAll();
    } catch (err: any) {
      setFormError(err?.message || "Failed to submit leave request");
    } finally {
      setSaving(false);
    }
  }

  async function handleReviewLeave(id: number, decision: "approved" | "rejected") {
    try {
      await apiFetch(`/api/hr/leaves/${id}/review/`, { method: "POST", body: { decision } });
      fetchAll();
    } catch (err: any) {
      setError(err?.message || "Failed to review leave");
    }
  }

  async function handleCancelLeave(id: number) {
    try {
      await apiFetch(`/api/hr/leaves/${id}/cancel/`, { method: "POST" });
      fetchAll();
    } catch (err: any) {
      setError(err?.message || "Failed to cancel leave");
    }
  }

  async function submitExpense(ev: React.FormEvent) {
    ev.preventDefault();
    setSaving(true);
    setFormError("");
    const body: Record<string, unknown> = {
      claim_date: expForm.claim_date,
      category: expForm.category,
      amount: Number(expForm.amount),
      description: expForm.description,
      bill_reference: expForm.bill_reference,
    };
    if (isHR && expForm.employee_id) body.employee_id = Number(expForm.employee_id);
    try {
      await apiFetch("/api/hr/expenses/", { method: "POST", body });
      setExpModalOpen(false);
      setExpForm({ ...expForm, amount: "", description: "", bill_reference: "" });
      fetchAll();
    } catch (err: any) {
      setFormError(err?.message || "Failed to submit expense claim");
    } finally {
      setSaving(false);
    }
  }

  async function handleReviewExpense(id: number, decision: "approved" | "rejected") {
    try {
      await apiFetch(`/api/hr/expenses/${id}/review/`, { method: "POST", body: { decision } });
      fetchAll();
    } catch (err: any) {
      setError(err?.message || "Failed to review expense claim");
    }
  }

  async function handleRunPayroll(ev: React.FormEvent) {
    ev.preventDefault();
    setSaving(true);
    setFormError("");
    try {
      const res = await apiFetch<{ created_count: number; skipped_employee_codes: string[] }>(
        "/api/hr/payslips/run-payroll/",
        {
          method: "POST",
          body: { year: Number(payrollYear), month: Number(payrollMonth) },
        }
      );
      setRunPayrollOpen(false);
      setBanner(
        `Payroll run complete for ${MONTH_NAMES[Number(payrollMonth) - 1]} ${payrollYear}: generated ${res.created_count} payslip(s), skipped ${res.skipped_employee_codes.length} existing.`
      );
      fetchAll();
    } catch (err: any) {
      setFormError(err?.message || "Payroll run failed");
    } finally {
      setSaving(false);
    }
  }

  async function handleMarkPaid(ev: React.FormEvent) {
    ev.preventDefault();
    if (!paySlipTarget) return;
    setSaving(true);
    setFormError("");
    try {
      await apiFetch(`/api/hr/payslips/${paySlipTarget.id}/mark-paid/`, {
        method: "POST",
        body: { payment_reference: payRef },
      });
      setPaySlipTarget(null);
      setPayRef("");
      fetchAll();
    } catch (err: any) {
      setFormError(err?.message || "Could not mark payslip paid");
    } finally {
      setSaving(false);
    }
  }

  const pendingLeavesCount = leaves.filter((l) => l.status === "pending").length;
  const pendingExpensesCount = expenses.filter((e) => e.status === "pending").length;

  return (
    <MainLayout active="hr">
      <div className="max-w-7xl mx-auto">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-8">
          <div>
            <h1 className="text-4xl font-bold bg-gradient-to-r from-slate-800 to-purple-700 bg-clip-text text-transparent">
              HR, Leaves, TA/DA & Payroll
            </h1>
            <p className="text-slate-600 mt-2">
              {isHR
                ? "Manage employees, attendance, leave approvals, field TA/DA expenses, and monthly salary slips."
                : "Self-service portal for your profile, attendance check-in, leave applications, TA/DA claims, and payslips."}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {isHR && activeTab === "employees" && (
              <button onClick={openNewEmp} className="px-5 py-2.5 bg-gradient-to-r from-blue-500 to-green-500 text-white rounded-xl shadow font-semibold text-sm">
                + Add Employee
              </button>
            )}
            {activeTab === "attendance" && (
              <button
                onClick={() => {
                  setFormError("");
                  setAttModalOpen(true);
                }}
                className="px-5 py-2.5 bg-gradient-to-r from-blue-500 to-green-500 text-white rounded-xl shadow font-semibold text-sm"
              >
                + Mark Attendance / Field Check-In
              </button>
            )}
            {activeTab === "leaves" && (
              <button
                onClick={() => {
                  setFormError("");
                  setLeaveModalOpen(true);
                }}
                className="px-5 py-2.5 bg-gradient-to-r from-blue-500 to-green-500 text-white rounded-xl shadow font-semibold text-sm"
              >
                + Apply for Leave
              </button>
            )}
            {activeTab === "expenses" && (
              <button
                onClick={() => {
                  setFormError("");
                  setExpModalOpen(true);
                }}
                className="px-5 py-2.5 bg-gradient-to-r from-blue-500 to-green-500 text-white rounded-xl shadow font-semibold text-sm"
              >
                + Submit TA/DA Claim
              </button>
            )}
            {isHR && activeTab === "payroll" && (
              <button
                onClick={() => {
                  setFormError("");
                  setRunPayrollOpen(true);
                }}
                className="px-5 py-2.5 bg-gradient-to-r from-purple-600 to-blue-600 text-white rounded-xl shadow font-semibold text-sm"
              >
                Run Monthly Payroll
              </button>
            )}
          </div>
        </div>

        {banner && (
          <div className="mb-6 p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm flex justify-between">
            <span>{banner}</span>
            <button onClick={() => setBanner("")} className="font-bold">×</button>
          </div>
        )}
        {error && (
          <div className="mb-6 p-4 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm">{error}</div>
        )}

        {/* Tabs */}
        <div className="flex flex-wrap gap-2 mb-6">
          {[
            { key: "employees" as HrTab, label: isHR ? `Employees (${employees.length})` : "My Profile & Balances" },
            { key: "attendance" as HrTab, label: `Attendance (${attendance.length})` },
            { key: "leaves" as HrTab, label: `Leaves${pendingLeavesCount ? ` (${pendingLeavesCount} pending)` : ""}` },
            { key: "expenses" as HrTab, label: `TA/DA Expenses${pendingExpensesCount ? ` (${pendingExpensesCount} pending)` : ""}` },
            { key: "payroll" as HrTab, label: `Payroll & Payslips (${payslips.length})` },
          ].map((t) => (
            <button
              key={t.key}
              onClick={() => setActiveTab(t.key)}
              className={`px-5 py-2.5 rounded-xl font-semibold text-sm transition-all ${
                activeTab === t.key
                  ? "bg-gradient-to-r from-blue-600 to-purple-600 text-white shadow"
                  : "bg-white/70 text-slate-600 hover:bg-blue-50"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* EMPLOYEES / SELF PROFILE TAB */}
        {activeTab === "employees" && (
          isHR ? (
            <div className="bg-white/70 rounded-2xl shadow-lg border border-blue-100/50 overflow-hidden">
              <div className="overflow-x-auto">
                <table className="min-w-full text-sm">
                  <thead>
                    <tr className="bg-slate-50">
                      <th className="px-4 py-3 text-left">Employee</th>
                      <th className="px-4 py-3 text-left">Dept / Role / Territory</th>
                      <th className="px-4 py-3 text-right">Monthly Gross</th>
                      <th className="px-4 py-3 text-left">Leave Remaining (CL / SL / EL)</th>
                      <th className="px-4 py-3 text-left">Status</th>
                      <th className="px-4 py-3 text-left">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {loading ? (
                      <tr><td colSpan={6} className="p-8 text-center text-slate-500">Loading...</td></tr>
                    ) : employees.length === 0 ? (
                      <tr><td colSpan={6} className="p-8 text-center text-slate-500">No employees found</td></tr>
                    ) : (
                      employees.map((e) => (
                        <tr key={e.id} className="hover:bg-blue-50/30">
                          <td className="px-4 py-3">
                            <div className="font-semibold text-slate-800">{e.full_name}</div>
                            <div className="text-xs font-mono text-slate-500">{e.employee_code} · {e.email || e.phone}</div>
                          </td>
                          <td className="px-4 py-3 text-xs">
                            <div className="font-medium text-slate-800">{e.designation} ({e.department})</div>
                            <div className="text-slate-500">{e.territory || e.employment_type.replace("_", " ")}</div>
                          </td>
                          <td className="px-4 py-3 text-right font-bold text-slate-800">
                            ₹{Number(e.monthly_gross).toLocaleString("en-IN")}
                            <div className="text-[11px] font-normal text-slate-500">
                              {e.pf_applicable ? "PF " : ""}{e.esi_applicable ? "ESI " : ""}PT ₹{e.professional_tax}
                            </div>
                          </td>
                          <td className="px-4 py-3 text-xs font-mono">
                            {e.leave_balance ? (
                              <span>
                                CL: <b>{e.leave_balance.CL.remaining}</b>/{e.leave_balance.CL.quota} · SL: <b>{e.leave_balance.SL.remaining}</b>/{e.leave_balance.SL.quota} · EL: <b>{e.leave_balance.EL.remaining}</b>/{e.leave_balance.EL.quota}
                              </span>
                            ) : "--"}
                          </td>
                          <td className="px-4 py-3">
                            <StatusBadge status={e.status} />
                          </td>
                          <td className="px-4 py-3">
                            <button
                              onClick={() => openEditEmp(e)}
                              className="px-3 py-1 bg-green-100 text-green-700 rounded-md hover:bg-green-200 text-xs font-semibold"
                            >
                              Edit
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            <div className="bg-white/80 rounded-2xl shadow-lg p-6">
              {!myProfile ? (
                <div className="text-slate-600">No employee profile linked to your login yet. Contact HR.</div>
              ) : (
                <div>
                  <div className="flex justify-between items-start mb-6">
                    <div>
                      <h2 className="text-2xl font-bold text-slate-800">{myProfile.full_name}</h2>
                      <p className="text-sm text-slate-500">
                        {myProfile.employee_code} · {myProfile.designation} ({myProfile.department})
                      </p>
                    </div>
                    <div className="text-right">
                      <div className="text-xs text-slate-500">Monthly Gross</div>
                      <div className="text-2xl font-bold text-emerald-700">₹{Number(myProfile.monthly_gross).toLocaleString("en-IN")}</div>
                    </div>
                  </div>
                  {myProfile.leave_balance && (
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                      {(["CL", "SL", "EL"] as const).map((code) => {
                        const b = myProfile.leave_balance![code];
                        return (
                          <div key={code} className="p-4 rounded-xl bg-slate-50 border">
                            <div className="text-xs font-semibold text-slate-500">{code} Balance ({myProfile.leave_balance!.year})</div>
                            <div className="text-2xl font-bold text-blue-700 mt-1">{b.remaining} <span className="text-sm font-normal text-slate-500">/ {b.quota} days</span></div>
                            <div className="text-xs text-slate-500 mt-1">Used: {b.used} · Pending: {b.pending}</div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          )
        )}

        {/* ATTENDANCE TAB */}
        {activeTab === "attendance" && (
          <div className="bg-white/70 rounded-2xl shadow-lg border border-blue-100/50 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="min-w-full text-sm">
                <thead>
                  <tr className="bg-slate-50">
                    <th className="px-4 py-3 text-left">Date</th>
                    <th className="px-4 py-3 text-left">Employee</th>
                    <th className="px-4 py-3 text-left">Status</th>
                    <th className="px-4 py-3 text-left">Check-In / Out</th>
                    <th className="px-4 py-3 text-left">Location / Field Visit Note</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {attendance.length === 0 ? (
                    <tr><td colSpan={5} className="p-8 text-center text-slate-500">No attendance records</td></tr>
                  ) : (
                    attendance.map((a) => (
                      <tr key={a.id}>
                        <td className="px-4 py-3 font-medium">{a.date}</td>
                        <td className="px-4 py-3">{a.employee_name} <span className="text-xs text-slate-400">({a.employee_code})</span></td>
                        <td className="px-4 py-3">
                          <StatusBadge status={a.status} />
                        </td>
                        <td className="px-4 py-3 font-mono text-xs text-slate-600">
                          {a.check_in_time || "--"} / {a.check_out_time || "--"}
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-600">{a.location_note || a.remarks || "--"}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* LEAVES TAB */}
        {activeTab === "leaves" && (
          <div className="bg-white/70 rounded-2xl shadow-lg border border-blue-100/50 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="min-w-full text-sm">
                <thead>
                  <tr className="bg-slate-50">
                    <th className="px-4 py-3 text-left">Employee</th>
                    <th className="px-4 py-3 text-left">Type</th>
                    <th className="px-4 py-3 text-left">Dates & Days</th>
                    <th className="px-4 py-3 text-left">Reason</th>
                    <th className="px-4 py-3 text-left">Status</th>
                    <th className="px-4 py-3 text-left">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {leaves.length === 0 ? (
                    <tr><td colSpan={6} className="p-8 text-center text-slate-500">No leave requests</td></tr>
                  ) : (
                    leaves.map((l) => (
                      <tr key={l.id}>
                        <td className="px-4 py-3 font-medium">{l.employee_name} <span className="text-xs text-slate-400">({l.employee_code})</span></td>
                        <td className="px-4 py-3 font-mono font-bold text-blue-700">{l.leave_type}</td>
                        <td className="px-4 py-3 text-xs">
                          <div>{l.start_date} → {l.end_date}</div>
                          <div className="font-semibold text-slate-700">{l.days_count} day(s)</div>
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-600">{l.reason}</td>
                        <td className="px-4 py-3">
                          <StatusBadge status={l.status} />
                        </td>
                        <td className="px-4 py-3">
                          {l.status === "pending" && (
                            <div className="flex gap-1.5">
                              {isHR && (
                                <>
                                  <button onClick={() => handleReviewLeave(l.id, "approved")} className="px-2.5 py-1 bg-emerald-100 text-emerald-700 rounded text-xs font-semibold hover:bg-emerald-200">
                                    Approve
                                  </button>
                                  <button onClick={() => handleReviewLeave(l.id, "rejected")} className="px-2.5 py-1 bg-red-100 text-red-700 rounded text-xs font-semibold hover:bg-red-200">
                                    Reject
                                  </button>
                                </>
                              )}
                              <button onClick={() => handleCancelLeave(l.id)} className="px-2.5 py-1 bg-slate-100 text-slate-700 rounded text-xs font-semibold">
                                Cancel
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TA/DA EXPENSES TAB */}
        {activeTab === "expenses" && (
          <div className="bg-white/70 rounded-2xl shadow-lg border border-blue-100/50 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="min-w-full text-sm">
                <thead>
                  <tr className="bg-slate-50">
                    <th className="px-4 py-3 text-left">Date</th>
                    <th className="px-4 py-3 text-left">Employee</th>
                    <th className="px-4 py-3 text-left">Category & Bill #</th>
                    <th className="px-4 py-3 text-left">Description</th>
                    <th className="px-4 py-3 text-right">Amount</th>
                    <th className="px-4 py-3 text-left">Status</th>
                    <th className="px-4 py-3 text-left">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {expenses.length === 0 ? (
                    <tr><td colSpan={7} className="p-8 text-center text-slate-500">No TA/DA expense claims</td></tr>
                  ) : (
                    expenses.map((ex) => (
                      <tr key={ex.id}>
                        <td className="px-4 py-3">{ex.claim_date}</td>
                        <td className="px-4 py-3 font-medium">{ex.employee_name}</td>
                        <td className="px-4 py-3 text-xs">
                          <div className="capitalize font-medium">{ex.category.replace("_", " ")}</div>
                          <div className="font-mono text-slate-500">{ex.bill_reference || "--"}</div>
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-600">{ex.description}</td>
                        <td className="px-4 py-3 text-right font-bold text-slate-800">₹{ex.amount}</td>
                        <td className="px-4 py-3">
                          <StatusBadge status={ex.status} />
                          {ex.payslip_number && (
                            <div className="text-[11px] font-mono text-slate-500 mt-0.5">{ex.payslip_number}</div>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          {isHR && ex.status === "pending" && (
                            <div className="flex gap-1.5">
                              <button onClick={() => handleReviewExpense(ex.id, "approved")} className="px-2.5 py-1 bg-emerald-100 text-emerald-700 rounded text-xs font-semibold hover:bg-emerald-200">
                                Approve
                              </button>
                              <button onClick={() => handleReviewExpense(ex.id, "rejected")} className="px-2.5 py-1 bg-red-100 text-red-700 rounded text-xs font-semibold hover:bg-red-200">
                                Reject
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* PAYROLL & PAYSLIPS TAB */}
        {activeTab === "payroll" && (
          <div className="bg-white/70 rounded-2xl shadow-lg border border-blue-100/50 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="min-w-full text-sm">
                <thead>
                  <tr className="bg-slate-50">
                    <th className="px-4 py-3 text-left">Payslip #</th>
                    <th className="px-4 py-3 text-left">Employee</th>
                    <th className="px-4 py-3 text-left">Period</th>
                    <th className="px-4 py-3 text-right">Gross Earnings</th>
                    <th className="px-4 py-3 text-right">Deductions</th>
                    <th className="px-4 py-3 text-right">Net Pay</th>
                    <th className="px-4 py-3 text-left">Status</th>
                    <th className="px-4 py-3 text-left">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {payslips.length === 0 ? (
                    <tr><td colSpan={8} className="p-8 text-center text-slate-500">No payslips generated yet</td></tr>
                  ) : (
                    payslips.map((p) => (
                      <tr key={p.id}>
                        <td className="px-4 py-3 font-mono font-semibold text-blue-700">{p.payslip_number}</td>
                        <td className="px-4 py-3 font-medium">{p.employee_name}</td>
                        <td className="px-4 py-3 text-xs">{MONTH_NAMES[p.month - 1]} {p.year}</td>
                        <td className="px-4 py-3 text-right">₹{p.gross_earnings}</td>
                        <td className="px-4 py-3 text-right text-red-600">-₹{p.total_deductions}</td>
                        <td className="px-4 py-3 text-right font-bold text-emerald-700">₹{p.net_salary}</td>
                        <td className="px-4 py-3">
                          <StatusBadge status={p.status} />
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex gap-1.5">
                            <button
                              onClick={() => setViewPayslip(p)}
                              className="px-3 py-1 bg-blue-100 text-blue-700 rounded text-xs font-semibold hover:bg-blue-200"
                            >
                              View / Print
                            </button>
                            {isHR && p.status !== "paid" && (
                              <button
                                onClick={() => {
                                  setPaySlipTarget(p);
                                  setPayRef("");
                                  setFormError("");
                                }}
                                className="px-3 py-1 bg-emerald-100 text-emerald-700 rounded text-xs font-semibold hover:bg-emerald-200"
                              >
                                Mark Paid
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* Employee Create/Edit Modal */}
      {empModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 backdrop-blur-sm p-4">
          <div className="bg-white text-slate-900 rounded-2xl shadow-2xl w-full max-w-2xl p-8 relative max-h-[90vh] overflow-y-auto">
            <button onClick={() => setEmpModalOpen(false)} className="absolute top-4 right-4 text-slate-400 text-2xl">×</button>
            <h2 className="text-2xl font-bold text-slate-800 mb-4">{editEmp ? `Edit ${editEmp.full_name}` : "Add Employee"}</h2>
            {formError && <div className="mb-3 p-2 bg-red-50 text-red-700 text-sm rounded">{formError}</div>}
            <form onSubmit={saveEmployee} className="space-y-4 text-sm">
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block font-medium mb-1">Emp Code *</label>
                  <input required value={empForm.employee_code} onChange={(e) => setEmpForm({ ...empForm, employee_code: e.target.value })} className="w-full px-3 py-2 border rounded-lg font-mono" />
                </div>
                <div>
                  <label className="block font-medium mb-1">First Name *</label>
                  <input required value={empForm.first_name} onChange={(e) => setEmpForm({ ...empForm, first_name: e.target.value })} className="w-full px-3 py-2 border rounded-lg" />
                </div>
                <div>
                  <label className="block font-medium mb-1">Last Name</label>
                  <input value={empForm.last_name} onChange={(e) => setEmpForm({ ...empForm, last_name: e.target.value })} className="w-full px-3 py-2 border rounded-lg" />
                </div>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block font-medium mb-1">Department</label>
                  <input value={empForm.department} onChange={(e) => setEmpForm({ ...empForm, department: e.target.value })} className="w-full px-3 py-2 border rounded-lg" />
                </div>
                <div>
                  <label className="block font-medium mb-1">Designation</label>
                  <input value={empForm.designation} onChange={(e) => setEmpForm({ ...empForm, designation: e.target.value })} className="w-full px-3 py-2 border rounded-lg" />
                </div>
                <div>
                  <label className="block font-medium mb-1">Joining Date *</label>
                  <input required type="date" value={empForm.date_of_joining} onChange={(e) => setEmpForm({ ...empForm, date_of_joining: e.target.value })} className="w-full px-3 py-2 border rounded-lg" />
                </div>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block font-medium mb-1">Employment Type</label>
                  <select value={empForm.employment_type} onChange={(e) => setEmpForm({ ...empForm, employment_type: e.target.value })} className="w-full px-3 py-2 border rounded-lg">
                    <option value="full_time">Full Time</option>
                    <option value="field_rep">Medical Representative (Field)</option>
                    <option value="part_time">Part Time</option>
                    <option value="contract">Contract</option>
                  </select>
                </div>
                <div>
                  <label className="block font-medium mb-1">Territory</label>
                  <input value={empForm.territory} onChange={(e) => setEmpForm({ ...empForm, territory: e.target.value })} className="w-full px-3 py-2 border rounded-lg" />
                </div>
                <div>
                  <label className="block font-medium mb-1">Status</label>
                  <select value={empForm.status} onChange={(e) => setEmpForm({ ...empForm, status: e.target.value })} className="w-full px-3 py-2 border rounded-lg">
                    <option value="active">Active</option>
                    <option value="on_leave">On Leave</option>
                    <option value="resigned">Resigned</option>
                    <option value="terminated">Terminated</option>
                  </select>
                </div>
              </div>
              <div className="border-t pt-3 font-semibold text-slate-700">Monthly Salary Structure (₹)</div>
              <div className="grid grid-cols-5 gap-2">
                <div><label className="text-xs">Basic</label><input type="number" min={0} value={empForm.basic_salary} onChange={(e) => setEmpForm({ ...empForm, basic_salary: e.target.value })} className="w-full px-2 py-1.5 border rounded" /></div>
                <div><label className="text-xs">HRA</label><input type="number" min={0} value={empForm.hra} onChange={(e) => setEmpForm({ ...empForm, hra: e.target.value })} className="w-full px-2 py-1.5 border rounded" /></div>
                <div><label className="text-xs">DA</label><input type="number" min={0} value={empForm.da_allowance} onChange={(e) => setEmpForm({ ...empForm, da_allowance: e.target.value })} className="w-full px-2 py-1.5 border rounded" /></div>
                <div><label className="text-xs">Conveyance</label><input type="number" min={0} value={empForm.conveyance_allowance} onChange={(e) => setEmpForm({ ...empForm, conveyance_allowance: e.target.value })} className="w-full px-2 py-1.5 border rounded" /></div>
                <div><label className="text-xs">Special</label><input type="number" min={0} value={empForm.special_allowance} onChange={(e) => setEmpForm({ ...empForm, special_allowance: e.target.value })} className="w-full px-2 py-1.5 border rounded" /></div>
              </div>
              <div className="grid grid-cols-4 gap-3 items-center">
                <label className="flex items-center gap-2"><input type="checkbox" checked={empForm.pf_applicable} onChange={(e) => setEmpForm({ ...empForm, pf_applicable: e.target.checked })} /> PF (12%)</label>
                <label className="flex items-center gap-2"><input type="checkbox" checked={empForm.esi_applicable} onChange={(e) => setEmpForm({ ...empForm, esi_applicable: e.target.checked })} /> ESI (0.75%)</label>
                <div><label className="text-xs">Prof Tax (₹)</label><input type="number" min={0} value={empForm.professional_tax} onChange={(e) => setEmpForm({ ...empForm, professional_tax: e.target.value })} className="w-full px-2 py-1.5 border rounded" /></div>
                <div><label className="text-xs">Monthly TDS (₹)</label><input type="number" min={0} value={empForm.tds_monthly} onChange={(e) => setEmpForm({ ...empForm, tds_monthly: e.target.value })} className="w-full px-2 py-1.5 border rounded" /></div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs">Bank IFSC (RBI Lookup)</label>
                  <div className="flex gap-1.5">
                    <input
                      value={empForm.bank_ifsc}
                      onChange={(e) => setEmpForm({ ...empForm, bank_ifsc: e.target.value.toUpperCase() })}
                      placeholder="HDFC0000142"
                      maxLength={11}
                      className="w-full px-2 py-1.5 border rounded font-mono uppercase"
                    />
                    <button
                      type="button"
                      disabled={ifscBusy}
                      onClick={handleEmpIfscLookup}
                      className="px-2.5 py-1.5 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold whitespace-nowrap"
                    >
                      {ifscBusy ? "..." : "IFSC"}
                    </button>
                  </div>
                  {ifscNotice && <div className="text-[11px] text-emerald-700 mt-1">{ifscNotice}</div>}
                </div>
                <div><label className="text-xs">Bank Name</label><input value={empForm.bank_name} onChange={(e) => setEmpForm({ ...empForm, bank_name: e.target.value })} className="w-full px-2 py-1.5 border rounded" /></div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div><label className="text-xs">Account #</label><input value={empForm.bank_account_number} onChange={(e) => setEmpForm({ ...empForm, bank_account_number: e.target.value })} className="w-full px-2 py-1.5 border rounded font-mono" /></div>
                <div><label className="text-xs">PAN / UAN</label><input value={empForm.pan_number} onChange={(e) => setEmpForm({ ...empForm, pan_number: e.target.value })} placeholder="PAN" className="w-full px-2 py-1.5 border rounded font-mono" /></div>
              </div>
              <div className="flex justify-end gap-3 pt-3">
                <button type="button" onClick={() => setEmpModalOpen(false)} className="px-4 py-2 rounded-lg bg-slate-100 text-slate-700 hover:bg-slate-200 font-medium">Cancel</button>
                <button type="submit" disabled={saving} className="px-5 py-2 rounded-lg bg-blue-600 text-white font-semibold">
                  {saving ? "Saving..." : "Save Employee"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Attendance Modal */}
      {attModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 backdrop-blur-sm p-4">
          <div className="bg-white text-slate-900 rounded-2xl shadow-2xl w-full max-w-md p-8 relative">
            <button onClick={() => setAttModalOpen(false)} className="absolute top-4 right-4 text-slate-400 text-2xl">×</button>
            <h2 className="text-xl font-bold text-slate-800 mb-4">Mark Attendance / Field Check-In</h2>
            {formError && <div className="mb-3 p-2 bg-red-50 text-red-700 text-sm rounded">{formError}</div>}
            <form onSubmit={submitAttendance} className="space-y-3 text-sm">
              {isHR && (
                <div>
                  <label className="block font-medium mb-1">Employee</label>
                  <select value={attForm.employee_id} onChange={(e) => setAttForm({ ...attForm, employee_id: e.target.value })} className="w-full px-3 py-2 border rounded-lg">
                    <option value="">Self (My Profile)</option>
                    {employees.map((e) => (
                      <option key={e.id} value={e.id}>{e.employee_code} — {e.full_name}</option>
                    ))}
                  </select>
                </div>
              )}
              <div className="grid grid-cols-2 gap-3">
                <div><label className="block font-medium mb-1">Date *</label><input required type="date" value={attForm.date} onChange={(e) => setAttForm({ ...attForm, date: e.target.value })} className="w-full px-3 py-2 border rounded-lg" /></div>
                <div>
                  <label className="block font-medium mb-1">Status *</label>
                  <select value={attForm.status} onChange={(e) => setAttForm({ ...attForm, status: e.target.value })} className="w-full px-3 py-2 border rounded-lg">
                    <option value="present">Present (Office/Depot)</option>
                    <option value="field_visit">Field Visit (MR)</option>
                    <option value="half_day">Half Day</option>
                    <option value="absent">Absent (LOP)</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div><label className="block font-medium mb-1">Check-In</label><input type="time" value={attForm.check_in_time} onChange={(e) => setAttForm({ ...attForm, check_in_time: e.target.value })} className="w-full px-3 py-2 border rounded-lg" /></div>
                <div><label className="block font-medium mb-1">Check-Out</label><input type="time" value={attForm.check_out_time} onChange={(e) => setAttForm({ ...attForm, check_out_time: e.target.value })} className="w-full px-3 py-2 border rounded-lg" /></div>
              </div>
              <div>
                <label className="block font-medium mb-1">Location / Hospital Visit Note</label>
                <input value={attForm.location_note} onChange={(e) => setAttForm({ ...attForm, location_note: e.target.value })} placeholder="e.g. Apollo Care Hospital" className="w-full px-3 py-2 border rounded-lg" />
              </div>
              <div className="flex justify-end gap-3 pt-3">
                <button type="button" onClick={() => setAttModalOpen(false)} className="px-4 py-2 rounded-lg bg-slate-100 text-slate-700 hover:bg-slate-200 font-medium">Cancel</button>
                <button type="submit" disabled={saving} className="px-5 py-2 rounded-lg bg-blue-600 text-white font-semibold">Save</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Leave Modal */}
      {leaveModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 backdrop-blur-sm p-4">
          <div className="bg-white text-slate-900 rounded-2xl shadow-2xl w-full max-w-md p-8 relative">
            <button onClick={() => setLeaveModalOpen(false)} className="absolute top-4 right-4 text-slate-400 text-2xl">×</button>
            <h2 className="text-xl font-bold text-slate-800 mb-4">Apply for Leave</h2>
            {formError && <div className="mb-3 p-2 bg-red-50 text-red-700 text-sm rounded">{formError}</div>}
            <form onSubmit={submitLeave} className="space-y-3 text-sm">
              {isHR && (
                <div>
                  <label className="block font-medium mb-1">Employee</label>
                  <select value={leaveForm.employee_id} onChange={(e) => setLeaveForm({ ...leaveForm, employee_id: e.target.value })} className="w-full px-3 py-2 border rounded-lg">
                    <option value="">Self (My Profile)</option>
                    {employees.map((e) => (
                      <option key={e.id} value={e.id}>{e.employee_code} — {e.full_name}</option>
                    ))}
                  </select>
                </div>
              )}
              <div>
                <label className="block font-medium mb-1">Leave Type *</label>
                <select value={leaveForm.leave_type} onChange={(e) => setLeaveForm({ ...leaveForm, leave_type: e.target.value })} className="w-full px-3 py-2 border rounded-lg">
                  <option value="CL">Casual Leave (CL)</option>
                  <option value="SL">Sick Leave (SL)</option>
                  <option value="EL">Earned / Privilege Leave (EL)</option>
                  <option value="LOP">Loss of Pay (LOP)</option>
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div><label className="block font-medium mb-1">Start Date *</label><input required type="date" value={leaveForm.start_date} onChange={(e) => setLeaveForm({ ...leaveForm, start_date: e.target.value })} className="w-full px-3 py-2 border rounded-lg" /></div>
                <div><label className="block font-medium mb-1">End Date *</label><input required type="date" disabled={leaveForm.is_half_day} value={leaveForm.is_half_day ? leaveForm.start_date : leaveForm.end_date} onChange={(e) => setLeaveForm({ ...leaveForm, end_date: e.target.value })} className="w-full px-3 py-2 border rounded-lg disabled:bg-slate-50" /></div>
              </div>
              <label className="flex items-center gap-2"><input type="checkbox" checked={leaveForm.is_half_day} onChange={(e) => setLeaveForm({ ...leaveForm, is_half_day: e.target.checked })} /> Half Day (0.5 day)</label>
              <div>
                <label className="block font-medium mb-1">Reason *</label>
                <textarea required rows={2} value={leaveForm.reason} onChange={(e) => setLeaveForm({ ...leaveForm, reason: e.target.value })} className="w-full px-3 py-2 border rounded-lg" />
              </div>
              <div className="flex justify-end gap-3 pt-3">
                <button type="button" onClick={() => setLeaveModalOpen(false)} className="px-4 py-2 rounded-lg bg-slate-100 text-slate-700 hover:bg-slate-200 font-medium">Cancel</button>
                <button type="submit" disabled={saving} className="px-5 py-2 rounded-lg bg-blue-600 text-white font-semibold">Submit Leave</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Expense Claim Modal */}
      {expModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 backdrop-blur-sm p-4">
          <div className="bg-white text-slate-900 rounded-2xl shadow-2xl w-full max-w-md p-8 relative">
            <button onClick={() => setExpModalOpen(false)} className="absolute top-4 right-4 text-slate-400 text-2xl">×</button>
            <h2 className="text-xl font-bold text-slate-800 mb-4">Submit TA/DA Expense Claim</h2>
            {formError && <div className="mb-3 p-2 bg-red-50 text-red-700 text-sm rounded">{formError}</div>}
            <form onSubmit={submitExpense} className="space-y-3 text-sm">
              {isHR && (
                <div>
                  <label className="block font-medium mb-1">Employee</label>
                  <select value={expForm.employee_id} onChange={(e) => setExpForm({ ...expForm, employee_id: e.target.value })} className="w-full px-3 py-2 border rounded-lg">
                    <option value="">Self (My Profile)</option>
                    {employees.map((e) => (
                      <option key={e.id} value={e.id}>{e.employee_code} — {e.full_name}</option>
                    ))}
                  </select>
                </div>
              )}
              <div className="grid grid-cols-2 gap-3">
                <div><label className="block font-medium mb-1">Claim Date *</label><input required type="date" value={expForm.claim_date} onChange={(e) => setExpForm({ ...expForm, claim_date: e.target.value })} className="w-full px-3 py-2 border rounded-lg" /></div>
                <div><label className="block font-medium mb-1">Amount (₹) *</label><input required type="number" min="1" step="0.01" value={expForm.amount} onChange={(e) => setExpForm({ ...expForm, amount: e.target.value })} className="w-full px-3 py-2 border rounded-lg" /></div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium mb-1">Category *</label>
                  <select value={expForm.category} onChange={(e) => setExpForm({ ...expForm, category: e.target.value })} className="w-full px-3 py-2 border rounded-lg">
                    <option value="travel">Travel / Fuel (TA)</option>
                    <option value="daily_allowance">Daily Allowance (DA)</option>
                    <option value="lodging">Hotel / Lodging</option>
                    <option value="client_meeting">Doctor / Hospital Meeting</option>
                    <option value="courier">Sample Courier</option>
                    <option value="other">Other</option>
                  </select>
                </div>
                <div><label className="block font-medium mb-1">Bill / Voucher #</label><input value={expForm.bill_reference} onChange={(e) => setExpForm({ ...expForm, bill_reference: e.target.value })} className="w-full px-3 py-2 border rounded-lg font-mono" /></div>
              </div>
              <div>
                <label className="block font-medium mb-1">Description *</label>
                <textarea required rows={2} value={expForm.description} onChange={(e) => setExpForm({ ...expForm, description: e.target.value })} className="w-full px-3 py-2 border rounded-lg" />
              </div>
              <div className="flex justify-end gap-3 pt-3">
                <button type="button" onClick={() => setExpModalOpen(false)} className="px-4 py-2 rounded-lg bg-slate-100 text-slate-700 hover:bg-slate-200 font-medium">Cancel</button>
                <button type="submit" disabled={saving} className="px-5 py-2 rounded-lg bg-blue-600 text-white font-semibold">Submit Claim</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Bulk Monthly Payroll Run Modal */}
      {runPayrollOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 backdrop-blur-sm p-4">
          <div className="bg-white text-slate-900 rounded-2xl shadow-2xl w-full max-w-md p-8 relative">
            <button onClick={() => setRunPayrollOpen(false)} className="absolute top-4 right-4 text-slate-400 text-2xl">×</button>
            <h2 className="text-xl font-bold text-slate-800 mb-2">Run Monthly Payroll</h2>
            <p className="text-xs text-slate-500 mb-4">
              Generates salary slips for all active employees, auto-applying PF, ESI, PT, TDS, LOP attendance deductions, and approved TA/DA reimbursements.
            </p>
            {formError && <div className="mb-3 p-2 bg-red-50 text-red-700 text-sm rounded">{formError}</div>}
            <form onSubmit={handleRunPayroll} className="space-y-4 text-sm">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium mb-1">Month</label>
                  <select value={payrollMonth} onChange={(e) => setPayrollMonth(e.target.value)} className="w-full px-3 py-2 border rounded-lg">
                    {MONTH_NAMES.map((m, idx) => (
                      <option key={m} value={String(idx + 1)}>{m}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-medium mb-1">Year</label>
                  <input type="number" min={2020} max={2100} value={payrollYear} onChange={(e) => setPayrollYear(e.target.value)} className="w-full px-3 py-2 border rounded-lg" />
                </div>
              </div>
              <div className="flex justify-end gap-3 pt-2">
                <button type="button" onClick={() => setRunPayrollOpen(false)} className="px-4 py-2 rounded-lg bg-slate-100 text-slate-700 hover:bg-slate-200 font-medium">Cancel</button>
                <button type="submit" disabled={saving} className="px-5 py-2 rounded-lg bg-purple-600 text-white font-semibold hover:bg-purple-700">
                  {saving ? "Running..." : "Generate Payslips"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Mark Paid Modal */}
      {paySlipTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 backdrop-blur-sm p-4">
          <div className="bg-white text-slate-900 rounded-2xl shadow-2xl w-full max-w-md p-8 relative">
            <button onClick={() => setPaySlipTarget(null)} className="absolute top-4 right-4 text-slate-400 text-2xl">×</button>
            <h2 className="text-xl font-bold text-slate-800 mb-2">Mark Salary Paid</h2>
            <p className="text-xs text-slate-500 mb-4">
              {paySlipTarget.payslip_number} · {paySlipTarget.employee_name} · Net Pay: <b className="text-emerald-700">₹{paySlipTarget.net_salary}</b>
            </p>
            {formError && <div className="mb-3 p-2 bg-red-50 text-red-700 text-sm rounded">{formError}</div>}
            <form onSubmit={handleMarkPaid} className="space-y-4 text-sm">
              <div>
                <label className="block font-medium mb-1">Bank Transfer / NEFT UTR Reference</label>
                <input value={payRef} onChange={(e) => setPayRef(e.target.value)} placeholder="NEFT-2026-..." className="w-full px-3 py-2 border rounded-lg font-mono" />
              </div>
              <div className="flex justify-end gap-3">
                <button type="button" onClick={() => setPaySlipTarget(null)} className="px-4 py-2 rounded-lg bg-slate-100 text-slate-700 hover:bg-slate-200 font-medium">Cancel</button>
                <button type="submit" disabled={saving} className="px-5 py-2 rounded-lg bg-emerald-600 text-white font-semibold">Confirm Paid</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Printable PDF Payslip Modal */}
      {viewPayslip && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm p-4">
          <div className="printable-document bg-white text-slate-900 rounded-2xl shadow-2xl w-full max-w-3xl p-8 relative max-h-[92vh] overflow-y-auto">
            <div className="flex justify-between items-start border-b pb-4 mb-6">
              <div>
                <div className="text-xs font-bold uppercase tracking-wider text-purple-700">Salary Slip</div>
                <h2 className="text-2xl font-bold text-slate-900 mt-1">{company?.company_name || "Aycertis Life Sciences Pvt. Ltd."}</h2>
                <div className="text-xs text-slate-600">{company?.address}</div>
              </div>
              <div className="text-right">
                <div className="font-mono font-bold text-slate-900">{viewPayslip.payslip_number}</div>
                <div className="text-sm font-semibold text-blue-700">{MONTH_NAMES[viewPayslip.month - 1]} {viewPayslip.year}</div>
                <div className="mt-2 flex gap-2 justify-end print:hidden">
                  <button onClick={() => window.print()} className="px-3 py-1.5 bg-blue-600 text-white rounded-lg text-xs font-semibold hover:bg-blue-700">
                    Print / Save PDF
                  </button>
                  <button onClick={() => setViewPayslip(null)} className="px-3 py-1.5 bg-slate-100 text-slate-700 hover:bg-slate-200 rounded-lg text-xs font-semibold">
                    Close
                  </button>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4 bg-slate-50 p-4 rounded-xl text-xs mb-6">
              <div className="space-y-1">
                <div>Employee: <b className="text-slate-900">{viewPayslip.employee_name}</b> ({viewPayslip.employee_code})</div>
                <div>Designation: {viewPayslip.designation} · {viewPayslip.department}</div>
                <div>PAN: <span className="font-mono">{viewPayslip.pan_number || "--"}</span> · UAN: <span className="font-mono">{viewPayslip.uan_number || "--"}</span></div>
              </div>
              <div className="space-y-1">
                <div>Bank: {viewPayslip.bank_name || "--"} · A/C: <span className="font-mono">{viewPayslip.bank_account_number || "--"}</span></div>
                <div>Days: Working <b>{viewPayslip.working_days}</b> · Present <b>{viewPayslip.present_days}</b> · Paid Leave <b>{viewPayslip.paid_leave_days}</b> · LOP <b>{viewPayslip.lop_days}</b></div>
                <div>Status: <b className="uppercase">{viewPayslip.status}</b> {viewPayslip.payment_reference ? `(${viewPayslip.payment_reference})` : ""}</div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-6 text-sm mb-6">
              <div className="border rounded-xl p-4">
                <div className="font-bold text-emerald-700 border-b pb-2 mb-2">Earnings</div>
                <div className="space-y-1.5 text-xs">
                  <div className="flex justify-between"><span>Basic Salary</span><span>₹{viewPayslip.basic_salary}</span></div>
                  <div className="flex justify-between"><span>HRA</span><span>₹{viewPayslip.hra}</span></div>
                  <div className="flex justify-between"><span>Dearness Allowance (DA)</span><span>₹{viewPayslip.da_allowance}</span></div>
                  <div className="flex justify-between"><span>Conveyance Allowance</span><span>₹{viewPayslip.conveyance_allowance}</span></div>
                  <div className="flex justify-between"><span>Special Allowance</span><span>₹{viewPayslip.special_allowance}</span></div>
                  {Number(viewPayslip.incentive_bonus) > 0 && (
                    <div className="flex justify-between text-blue-700"><span>Incentive / Bonus</span><span>₹{viewPayslip.incentive_bonus}</span></div>
                  )}
                  {Number(viewPayslip.expense_reimbursement) > 0 && (
                    <div className="flex justify-between text-emerald-700"><span>TA/DA Reimbursement</span><span>₹{viewPayslip.expense_reimbursement}</span></div>
                  )}
                  <div className="flex justify-between font-bold border-t pt-2 text-sm">
                    <span>Gross Earnings</span><span>₹{viewPayslip.gross_earnings}</span>
                  </div>
                </div>
              </div>

              <div className="border rounded-xl p-4">
                <div className="font-bold text-red-700 border-b pb-2 mb-2">Deductions</div>
                <div className="space-y-1.5 text-xs">
                  <div className="flex justify-between"><span>Provident Fund (PF)</span><span>₹{viewPayslip.pf_deduction}</span></div>
                  <div className="flex justify-between"><span>ESI</span><span>₹{viewPayslip.esi_deduction}</span></div>
                  <div className="flex justify-between"><span>Professional Tax (PT)</span><span>₹{viewPayslip.professional_tax}</span></div>
                  <div className="flex justify-between"><span>Income Tax (TDS)</span><span>₹{viewPayslip.tds_deduction}</span></div>
                  {Number(viewPayslip.lop_deduction) > 0 && (
                    <div className="flex justify-between text-red-600"><span>Loss of Pay ({viewPayslip.lop_days}d)</span><span>₹{viewPayslip.lop_deduction}</span></div>
                  )}
                  {Number(viewPayslip.other_deductions) > 0 && (
                    <div className="flex justify-between"><span>Other Deductions</span><span>₹{viewPayslip.other_deductions}</span></div>
                  )}
                  <div className="flex justify-between font-bold border-t pt-2 text-sm text-red-700">
                    <span>Total Deductions</span><span>₹{viewPayslip.total_deductions}</span>
                  </div>
                </div>
              </div>
            </div>

            <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4 flex justify-between items-center">
              <span className="font-bold text-emerald-900">Net Take-Home Salary</span>
              <span className="text-2xl font-bold text-emerald-700">₹{viewPayslip.net_salary}</span>
            </div>
            <div className="text-[11px] text-slate-500 mt-4 text-center">
              This is a computer-generated payslip from {company?.company_name || "Aycertis Life Sciences"} and does not require a physical signature.
            </div>
          </div>
        </div>
      )}
    </MainLayout>
  );
}
