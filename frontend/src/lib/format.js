// Utilidades de formato. Los montos se almacenan en USD.
import { USD_TO_DOP_RATE } from "../config/currency";

const MONEY_NUMBER = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export const formatCurrency = (value, currency = "USD") => {
  const amount = Number(value) || 0;
  if (currency === "DOP") {
    return `RD$${MONEY_NUMBER.format(amount * USD_TO_DOP_RATE)}`;
  }
  return `US$${MONEY_NUMBER.format(amount)}`;
};

// Formatea una fecha ISO (YYYY-MM-DD) a formato local corto
export const formatDate = (value) => {
  if (!value) return "—";
  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString("es-DO", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
};

// Devuelve la fecha de hoy en formato YYYY-MM-DD (para inputs date)
export const todayISO = () => new Date().toISOString().slice(0, 10);
