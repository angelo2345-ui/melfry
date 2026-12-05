import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Plus, Pencil, Trash2, CreditCard, ExternalLink, Upload } from "lucide-react";
import { supabase } from "../lib/supabase";
import { formatCurrency, formatDate, todayISO } from "../lib/format";
import { useCurrency } from "../context/CurrencyContext";
import {
  Card,
  PageHeader,
  Button,
  Badge,
  Modal,
  Input,
  Select,
  Textarea,
  EmptyState,
  Spinner,
  ErrorText,
} from "./components/AdminUI";

const METHODS = ["efectivo", "transferencia", "tarjeta"];
const TYPES = ["abono", "total", "reembolso"];
const RECEIPT_BUCKET = "payment-receipts";
const MAX_RECEIPT_SIZE = 5 * 1024 * 1024;
const RECEIPT_MIME_TYPES = ["image/jpeg", "image/png", "image/webp"];

const METHOD_COLORS = {
  efectivo: "green",
  transferencia: "blue",
  tarjeta: "orange",
};

const emptyForm = {
  reservation_id: "",
  amount: "",
  method: "efectivo",
  type: "abono",
  reference: "",
  payment_date: todayISO(),
  notes: "",
};

// signo del monto según el tipo de pago
const signedAmount = (p) => (p.type === "reembolso" ? -Number(p.amount || 0) : Number(p.amount || 0));

export const PaymentsAdmin = () => {
  const { currency } = useCurrency();
  const [payments, setPayments] = useState([]);
  const [reservations, setReservations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);
  const [receiptFile, setReceiptFile] = useState(null);
  const [receiptPreview, setReceiptPreview] = useState("");
  const receiptInputRef = useRef(null);

  useEffect(
    () => () => {
      if (receiptPreview) URL.revokeObjectURL(receiptPreview);
    },
    [receiptPreview]
  );

  const load = useCallback(async () => {
    if (!supabase) {
      setError("Supabase no está configurado.");
      setLoading(false);
      return;
    }
    setLoading(true);
    setError("");
    const { data, error: err } = await supabase
      .from("payments")
      .select("*, reservations(total, status, customers(full_name), vehicles(brand, model))")
      .order("payment_date", { ascending: false });
    if (err) {
      setError(err.message);
    } else {
      const withReceiptUrls = await Promise.all(
        (data || []).map(async (payment) => {
          if (!payment.receipt_path) return payment;
          const { data: signed, error: signedError } = await supabase.storage
            .from(RECEIPT_BUCKET)
            .createSignedUrl(payment.receipt_path, 60 * 60);
          return {
            ...payment,
            receipt_url: signedError ? null : signed?.signedUrl || null,
          };
        })
      );
      setPayments(withReceiptUrls);
    }
    setLoading(false);
  }, []);

  const loadReservations = useCallback(async () => {
    if (!supabase) return;
    const { data } = await supabase
      .from("reservations")
      .select("id, total, status, customers(full_name), vehicles(brand, model)");
    setReservations(data || []);
  }, []);

  useEffect(() => {
    load();
    loadReservations();
  }, [load, loadReservations]);

  // Total pagado (neto de reembolsos) por reserva
  const paidByReservation = useMemo(() => {
    const map = {};
    payments.forEach((p) => {
      const id = p.reservation_id;
      if (!id) return;
      map[id] = (map[id] || 0) + signedAmount(p);
    });
    return map;
  }, [payments]);

  const totalCobrado = useMemo(() => payments.reduce((sum, p) => sum + signedAmount(p), 0), [payments]);

  const totalPendiente = useMemo(
    () =>
      reservations.reduce((sum, r) => {
        const paid = paidByReservation[r.id] || 0;
        return sum + Math.max(0, Number(r.total || 0) - paid);
      }, 0),
    [reservations, paidByReservation]
  );

  const reservationLabel = (r) => {
    const customer = r.customers?.full_name || "Sin cliente";
    const vehicle = r.vehicles ? `${r.vehicles.brand} ${r.vehicles.model}` : "Sin vehículo";
    return `${customer} — ${vehicle} (${formatCurrency(r.total, currency)})`;
  };

  const pendingFor = (reservationId) => {
    const r = reservations.find((x) => x.id === reservationId);
    if (!r) return 0;
    return Math.max(0, Number(r.total || 0) - (paidByReservation[reservationId] || 0));
  };

  const setField = (field) => (e) => setForm((f) => ({ ...f, [field]: e.target.value }));

  const clearReceipt = () => {
    setReceiptFile(null);
    setReceiptPreview("");
    if (receiptInputRef.current) receiptInputRef.current.value = "";
  };

  const handleMethodChange = (e) => {
    const method = e.target.value;
    setForm((current) => ({ ...current, method }));
    if (method !== "transferencia") clearReceipt();
  };

  const handleReceiptSelect = (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!RECEIPT_MIME_TYPES.includes(file.type)) {
      setError("El comprobante debe ser una imagen JPG, PNG o WebP.");
      return;
    }
    if (file.size > MAX_RECEIPT_SIZE) {
      setError("La imagen del comprobante no puede superar 5 MB.");
      return;
    }
    setError("");
    setReceiptFile(file);
    setReceiptPreview(URL.createObjectURL(file));
  };

  const handleReservationChange = (e) => {
    const id = e.target.value;
    setForm((f) => {
      const next = { ...f, reservation_id: id };
      if (!editing) {
        const pending = pendingFor(id);
        if (pending > 0) next.amount = String(pending);
      }
      return next;
    });
  };

  const openCreate = () => {
    setEditing(null);
    setForm(emptyForm);
    clearReceipt();
    setError("");
    setModalOpen(true);
  };

  const openEdit = (p) => {
    setEditing(p);
    setForm({
      reservation_id: p.reservation_id || "",
      amount: p.amount ?? "",
      method: p.method || "efectivo",
      type: p.type || "abono",
      reference: p.reference || "",
      payment_date: p.payment_date || todayISO(),
      notes: p.notes || "",
    });
    clearReceipt();
    setError("");
    setModalOpen(true);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!supabase) return;
    if (
      form.method === "transferencia" &&
      !receiptFile &&
      !editing?.receipt_path
    ) {
      setError("Adjunta la foto del comprobante para registrar una transferencia.");
      return;
    }
    setSaving(true);
    setError("");

    let uploadedReceiptPath = null;
    if (form.method === "transferencia" && receiptFile) {
      const safeName = receiptFile.name.replace(/[^\w.-]/g, "_");
      uploadedReceiptPath = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}-${safeName}`;
      const { error: uploadError } = await supabase.storage
        .from(RECEIPT_BUCKET)
        .upload(uploadedReceiptPath, receiptFile, {
          cacheControl: "3600",
          contentType: receiptFile.type,
          upsert: false,
        });
      if (uploadError) {
        setError(`No se pudo subir el comprobante: ${uploadError.message}`);
        setSaving(false);
        return;
      }
    }

    const receiptPath =
      form.method === "transferencia"
        ? uploadedReceiptPath || editing?.receipt_path || null
        : null;
    const payload = {
      reservation_id: form.reservation_id || null,
      amount: Number(form.amount) || 0,
      currency_code: "USD",
      method: form.method,
      type: form.type,
      reference: form.reference || null,
      payment_date: form.payment_date || todayISO(),
      notes: form.notes || null,
      receipt_path: receiptPath,
    };
    const query = editing
      ? supabase.from("payments").update(payload).eq("id", editing.id)
      : supabase.from("payments").insert(payload);
    const { error: err } = await query;
    if (err) {
      if (uploadedReceiptPath) {
        await supabase.storage.from(RECEIPT_BUCKET).remove([uploadedReceiptPath]);
      }
      setError(err.message);
      setSaving(false);
      return;
    }
    if (editing?.receipt_path && editing.receipt_path !== receiptPath) {
      const { error: removeError } = await supabase.storage
        .from(RECEIPT_BUCKET)
        .remove([editing.receipt_path]);
      if (removeError) setError(`El pago se guardó, pero no se pudo eliminar el comprobante anterior: ${removeError.message}`);
    }
    setSaving(false);
    setModalOpen(false);
    clearReceipt();
    load();
  };

  const handleDelete = async (p) => {
    if (!supabase) return;
    if (!window.confirm("¿Eliminar este pago?")) return;
    const { error: err } = await supabase.from("payments").delete().eq("id", p.id);
    if (err) {
      setError(err.message);
    } else {
      if (p.receipt_path) {
        const { error: removeError } = await supabase.storage
          .from(RECEIPT_BUCKET)
          .remove([p.receipt_path]);
        if (removeError) setError(`El pago se eliminó, pero no se pudo eliminar el comprobante: ${removeError.message}`);
      }
      load();
    }
  };

  return (
    <div>
      <PageHeader
        title="Pagos"
        subtitle="Registra cobros y controla los saldos de las reservas"
        actions={
          <Button onClick={openCreate}>
            <Plus size={18} className="inline mr-2" />
            Nuevo pago
          </Button>
        }
      />

      <ErrorText>{error}</ErrorText>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-6">
        <Card className="p-0">
          <div className="p-6 flex items-center justify-between">
            <div>
              <p className="text-sm text-muted-foreground">Total cobrado</p>
              <p className="text-2xl font-bold text-foreground mt-1">{formatCurrency(totalCobrado, currency)}</p>
            </div>
            <div className="p-3 rounded-xl bg-success/15 text-success">
              <CreditCard size={22} />
            </div>
          </div>
        </Card>
        <Card className="p-0">
          <div className="p-6 flex items-center justify-between">
            <div>
              <p className="text-sm text-muted-foreground">Pendiente por cobrar</p>
              <p className="text-2xl font-bold text-foreground mt-1">{formatCurrency(totalPendiente, currency)}</p>
            </div>
            <div className="p-3 rounded-xl bg-primary/15 text-primary">
              <CreditCard size={22} />
            </div>
          </div>
        </Card>
      </div>

      <Card className="p-0">
        {loading ? (
          <Spinner />
        ) : payments.length === 0 ? (
          <EmptyState
            message="No hay pagos registrados."
            action={
              <Button onClick={openCreate}>
                <Plus size={18} className="inline mr-2" />
                Nuevo pago
              </Button>
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead>
                <tr className="text-muted-foreground border-b border-border">
                  <th className="px-4 py-3 font-medium">Fecha</th>
                  <th className="px-4 py-3 font-medium">Cliente / Vehículo</th>
                  <th className="px-4 py-3 font-medium">Monto</th>
                  <th className="px-4 py-3 font-medium">Método</th>
                  <th className="px-4 py-3 font-medium">Tipo</th>
                  <th className="px-4 py-3 font-medium">Referencia</th>
                  <th className="px-4 py-3 font-medium">Comprobante</th>
                  <th className="px-4 py-3 font-medium text-right">Acciones</th>
                </tr>
              </thead>
              <tbody>
                {payments.map((p) => (
                  <tr key={p.id} className="border-b border-border hover:bg-muted/60">
                    <td className="px-4 py-3 text-foreground/80 whitespace-nowrap">{formatDate(p.payment_date)}</td>
                    <td className="px-4 py-3">
                      <div className="text-foreground">{p.reservations?.customers?.full_name || "—"}</div>
                      <div className="text-xs text-muted-foreground">
                        {p.reservations?.vehicles
                          ? `${p.reservations.vehicles.brand} ${p.reservations.vehicles.model}`
                          : ""}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-foreground font-medium">{formatCurrency(p.amount, currency)}</td>
                    <td className="px-4 py-3">
                      {p.method ? <Badge color={METHOD_COLORS[p.method] || "gray"}>{p.method}</Badge> : "—"}
                    </td>
                    <td className="px-4 py-3 text-foreground/80 capitalize">{p.type || "—"}</td>
                    <td className="px-4 py-3 text-muted-foreground">{p.reference || "—"}</td>
                    <td className="px-4 py-3">
                      {p.receipt_url ? (
                        <a
                          href={p.receipt_url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-primary hover:underline"
                        >
                          <ExternalLink size={14} />
                          Ver foto
                        </a>
                      ) : p.receipt_path ? (
                        <span className="text-xs text-muted-foreground">No disponible</span>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          onClick={() => openEdit(p)}
                          className="p-2 text-muted-foreground hover:text-primary transition-colors"
                          title="Editar"
                        >
                          <Pencil size={16} />
                        </button>
                        <button
                          onClick={() => handleDelete(p)}
                          className="p-2 text-muted-foreground hover:text-destructive transition-colors"
                          title="Eliminar"
                        >
                          <Trash2 size={16} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? "Editar pago" : "Nuevo pago"}
        size="max-w-xl"
        footer={
          <>
            <Button variant="secondary" onClick={() => setModalOpen(false)} disabled={saving}>
              Cancelar
            </Button>
            <Button type="submit" form="payment-form" disabled={saving}>
              {saving ? "Guardando..." : "Guardar"}
            </Button>
          </>
        }
      >
        <ErrorText>{error}</ErrorText>
        <form id="payment-form" onSubmit={handleSubmit} className="space-y-4">
          <Select label="Reserva" required value={form.reservation_id} onChange={handleReservationChange}>
            <option value="">Seleccionar reserva...</option>
            {reservations.map((r) => (
              <option key={r.id} value={r.id}>
                {reservationLabel(r)}
              </option>
            ))}
          </Select>

          {form.reservation_id && (
            <p className="text-xs text-muted-foreground">
              Saldo pendiente: <span className="text-primary">{formatCurrency(pendingFor(form.reservation_id), currency)}</span>
            </p>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              label="Monto (USD)"
              type="number"
              min="0"
              step="0.01"
              required
              value={form.amount}
              onChange={setField("amount")}
            />
            <Input
              label="Fecha"
              type="date"
              required
              value={form.payment_date}
              onChange={setField("payment_date")}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Select label="Método" value={form.method} onChange={handleMethodChange}>
              {METHODS.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </Select>
            <Select label="Tipo" value={form.type} onChange={setField("type")}>
              {TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </Select>
            <Input
              label="Referencia"
              value={form.reference}
              onChange={setField("reference")}
              placeholder="Ej: #1234"
            />
          </div>

          {form.method === "transferencia" && (
            <div className="space-y-2">
              <label className="block text-sm font-medium text-foreground/80">
                Foto del comprobante{" "}
                {!editing?.receipt_path && <span className="text-destructive">*</span>}
              </label>
              <input
                ref={receiptInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={handleReceiptSelect}
                aria-required={!editing?.receipt_path}
                className="block w-full rounded-xl border border-border bg-background px-3 py-2 text-sm text-foreground file:mr-3 file:rounded-lg file:border-0 file:bg-primary/10 file:px-3 file:py-2 file:text-sm file:font-medium file:text-primary hover:file:bg-primary/20"
              />
              <p className="text-xs text-muted-foreground">
                JPG, PNG o WebP. Máximo 5 MB. El comprobante solo lo puede consultar el administrador.
              </p>
              {receiptPreview ? (
                <img
                  src={receiptPreview}
                  alt="Vista previa del comprobante"
                  className="max-h-56 max-w-full rounded-xl border border-border object-contain"
                />
              ) : editing?.receipt_url ? (
                <a
                  href={editing.receipt_url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-sm text-primary hover:underline"
                >
                  <ExternalLink size={14} />
                  Ver comprobante actual
                </a>
              ) : null}
            </div>
          )}

          <Textarea label="Notas" rows="3" value={form.notes} onChange={setField("notes")} />
        </form>
      </Modal>
    </div>
  );
};
