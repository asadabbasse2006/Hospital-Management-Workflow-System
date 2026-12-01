import { createContext, useCallback, useContext, useMemo, useState } from "react";
import { Alert } from "./ui";

const ToastContext = createContext(null);

export function ToastProvider({ children }) {
  const [items, setItems] = useState([]);

  const push = useCallback((type, message) => {
    const id = Math.random().toString(36).slice(2);
    setItems((list) => [...list, { id, type, message }]);
    setTimeout(() => setItems((list) => list.filter((item) => item.id !== id)), 6000);
  }, []);

  const api = useMemo(() => ({
    success: (m) => push("success", m),
    error: (m) => push("danger", m),
    info: (m) => push("info", m),
  }), [push]);

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div className="toasts" aria-live="polite">
        {items.map((item) => (
          <Alert key={item.id} type={item.type} onClose={() => setItems((list) => list.filter((i) => i.id !== item.id))}>{item.message}</Alert>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export const useToast = () => useContext(ToastContext);
