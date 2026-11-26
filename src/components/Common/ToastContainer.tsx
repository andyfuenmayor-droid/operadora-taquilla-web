import React, { useEffect, useState, useRef } from 'react';
import {
  notificationService,
  type InAppToastPayload,
} from '../../utils/notificationService';
import {
  CheckCircle2,
  AlertTriangle,
  X,
  Bell,
  DollarSign,
  Landmark,
} from 'lucide-react';

interface ToastItem extends InAppToastPayload {
  progress: number;
}

const stripEmojis = (text?: string) =>
  (text || '').replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]|\uFE0F/gu, '').trim();

export const ToastContainer: React.FC = () => {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const isPausedRef = useRef<Record<string, boolean>>({});

  useEffect(() => {
    const unsubscribe = notificationService.onToast((newToast) => {
      setToasts((prev) => {
        const exists = prev.some((t) => t.id === newToast.id);
        if (exists) return prev;
        return [{ ...newToast, progress: 100 }, ...prev.slice(0, 4)];
      });
    });

    return () => {
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (toasts.length === 0) return;

    const interval = setInterval(() => {
      setToasts((prev) => {
        return prev
          .map((t) => {
            if (isPausedRef.current[t.id]) return t;
            const newProgress = t.progress - 1.5;
            return { ...t, progress: newProgress };
          })
          .filter((t) => t.progress > 0);
      });
    }, 100);

    return () => clearInterval(interval);
  }, [toasts.length]);

  const handleDismiss = (id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  };

  if (toasts.length === 0) return null;

  return (
    <aside
      aria-label="Notificaciones de Taquilla"
      className="fixed top-4 right-4 z-[99999] pointer-events-none flex flex-col gap-2.5 max-w-sm w-[calc(100vw-2rem)] sm:w-96 select-none"
    >
      {toasts.map((toast) => {
        const isPayment = toast.type === 'payment';
        const isCash = toast.type === 'cash';
        const isSuccess = toast.type === 'success';
        const isWarning = toast.type === 'warning';

        let themeStyles = {
          accentBorder: 'border-slate-200/80 dark:border-white/10',
          badgeBg: 'bg-indigo-50 dark:bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 border-indigo-200/80 dark:border-indigo-500/30',
          badgeText: 'TAQUILLA POS',
          progressBar: 'bg-indigo-600',
          iconWrap: 'bg-slate-100 dark:bg-zinc-800 text-slate-500 dark:text-zinc-400',
          icon: <Bell className="w-4 h-4" strokeWidth={1.75} />,
        };

        if (isSuccess) {
          themeStyles = {
            accentBorder: 'border-emerald-200 dark:border-emerald-500/30',
            badgeBg: 'bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-500/30',
            badgeText: 'PAGO CONFIRMADO',
            progressBar: 'bg-emerald-600',
            iconWrap: 'bg-emerald-50 dark:bg-emerald-500/15 text-emerald-600 dark:text-emerald-400',
            icon: <CheckCircle2 className="w-4 h-4" strokeWidth={1.75} />,
          };
        } else if (isPayment) {
          themeStyles = {
            accentBorder: 'border-indigo-200 dark:border-indigo-500/30',
            badgeBg: 'bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-400 border-indigo-200 dark:border-indigo-500/30',
            badgeText: 'GESTIÓN BANCARIA',
            progressBar: 'bg-indigo-600',
            iconWrap: 'bg-indigo-50 dark:bg-indigo-500/15 text-indigo-600 dark:text-indigo-400',
            icon: <Landmark className="w-4 h-4" strokeWidth={1.75} />,
          };
        } else if (isWarning) {
          themeStyles = {
            accentBorder: 'border-rose-200 dark:border-rose-500/30',
            badgeBg: 'bg-rose-50 dark:bg-rose-500/15 text-rose-700 dark:text-rose-400 border-rose-200 dark:border-rose-500/30',
            badgeText: 'PAGO RECHAZADO',
            progressBar: 'bg-rose-600',
            iconWrap: 'bg-rose-50 dark:bg-rose-500/15 text-rose-600 dark:text-rose-400',
            icon: <AlertTriangle className="w-4 h-4" strokeWidth={1.75} />,
          };
        } else if (isCash) {
          themeStyles = {
            accentBorder: 'border-slate-200/80 dark:border-white/10',
            badgeBg: 'bg-slate-100 dark:bg-zinc-800 text-slate-700 dark:text-zinc-300 border-slate-200 dark:border-white/10',
            badgeText: 'PAGO EN EFECTIVO',
            progressBar: 'bg-indigo-600',
            iconWrap: 'bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300',
            icon: <DollarSign className="w-4 h-4" strokeWidth={1.75} />,
          };
        }

        return (
          <div
            key={toast.id}
            onMouseEnter={() => {
              isPausedRef.current[toast.id] = true;
            }}
            onMouseLeave={() => {
              isPausedRef.current[toast.id] = false;
            }}
            className={`pointer-events-auto bg-white/95 dark:bg-zinc-900/95 backdrop-blur-md border rounded-2xl p-3.5 text-slate-900 dark:text-zinc-50 shadow-xl transition-all duration-200 relative overflow-hidden flex flex-col gap-2 ${themeStyles.accentBorder}`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <div className={`p-1.5 rounded-lg flex items-center justify-center ${themeStyles.iconWrap}`}>
                  {themeStyles.icon}
                </div>
                <span className={`text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-md border ${themeStyles.badgeBg}`}>
                  {themeStyles.badgeText}
                </span>
              </div>

              <div className="flex items-center gap-1">
                <span className="text-[10px] text-slate-400 dark:text-zinc-500 font-mono tabular-nums">Ahora</span>
                <button
                  type="button"
                  onClick={() => handleDismiss(toast.id)}
                  className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-zinc-800 text-slate-400 hover:text-slate-700 dark:hover:text-zinc-200 transition-colors cursor-pointer"
                  title="Cerrar"
                >
                  <X className="w-3.5 h-3.5" strokeWidth={1.75} />
                </button>
              </div>
            </div>

            <div className="pr-1">
              <h4 className="text-xs font-semibold text-slate-900 dark:text-zinc-50 leading-snug">
                {stripEmojis(toast.title)}
              </h4>
              {toast.body && (
                <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5 leading-relaxed line-clamp-2">
                  {stripEmojis(toast.body)}
                </p>
              )}
            </div>

            <div className="w-full h-1 bg-slate-100 dark:bg-zinc-800 rounded-full overflow-hidden mt-0.5">
              <div
                className={`h-full transition-all duration-100 ease-linear rounded-full ${themeStyles.progressBar}`}
                style={{ width: `${Math.max(0, Math.min(100, toast.progress))}%` }}
              />
            </div>
          </div>
        );
      })}
    </aside>
  );
};
