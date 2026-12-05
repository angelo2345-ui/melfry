import React, { createContext, useContext, useMemo, useState } from "react";
import { DEFAULT_CURRENCY } from "../config/currency";

const STORAGE_KEY = "melfry-admin-currency";
const CurrencyContext = createContext(null);

export const CurrencyProvider = ({ children }) => {
  const [currency, setCurrency] = useState(() => {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    return saved === "DOP" || saved === "USD" ? saved : DEFAULT_CURRENCY;
  });

  const selectCurrency = (nextCurrency) => {
    if (nextCurrency !== "USD" && nextCurrency !== "DOP") return;
    window.localStorage.setItem(STORAGE_KEY, nextCurrency);
    setCurrency(nextCurrency);
  };

  const toggleCurrency = () => {
    selectCurrency(currency === "USD" ? "DOP" : "USD");
  };

  const value = useMemo(
    () => ({ currency, setCurrency: selectCurrency, toggleCurrency }),
    [currency]
  );

  return (
    <CurrencyContext.Provider value={value}>
      {children}
    </CurrencyContext.Provider>
  );
};

export const useCurrency = () => {
  const context = useContext(CurrencyContext);
  if (!context) {
    return {
      currency: DEFAULT_CURRENCY,
      setCurrency: () => {},
      toggleCurrency: () => {},
    };
  }
  return context;
};
